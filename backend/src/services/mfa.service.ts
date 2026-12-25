import speakeasy from 'speakeasy';
import QRCode from 'qrcode';
import prisma from '../config/prisma';
import redis from '../config/redis';
import { env, getOtpExpiryMinutes } from '../config/env';
import { generateBackupCodes, hashToken, generateSecureToken } from '../utils/crypto';
import { encryptField, decryptField } from '../utils/encryption';
import {
  backupCodeMatches,
  checkCode,
  issueCode,
  sealBackupCode,
  sealedBackupCodes,
  type CodeResult,
} from '../utils/one-time-code';
import { AuditService } from './audit.service';
import { AppError } from '../middleware/error';
import logger from '../config/logger';
import { verifyPassword } from '../utils/password';
import type { TokenPayload } from '../utils/jwt';
import { signAccessToken } from '../utils/jwt';
import { createRefreshToken } from './token.service';
import { sessionService } from './session.service';
import { emailQueue } from '../jobs/email.queue';
import { mfaRecoveryOtp as mfaRecoveryOtpTemplate } from '../templates/email/security';
import { mayNameAccount, signInLookup, type SignInIdentifier } from './sign-in-account';
import { backupCodesRegenerated, twoFactorDisabled } from '../templates/email/security';
import { istTime } from '../utils/ist-time';

const TRUSTED_DEVICE_DAYS = 30;

// A setup that was started but not finished keeps its secret this long, so
// opening the setup screen again (after signing back in, say) shows the QR
// code the user already scanned instead of silently replacing it.
const PENDING_SETUP_SECONDS = 30 * 60;
const pendingSetupKey = (userId: string) => `mfa:setup:${userId}`;

/**
 * WhatsApp `two_factor_changed` to the account's verified number. Security
 * news, so straight to the queue like the other 2FA sends; fire-and-forget,
 * never throws. Used since 11 Nov 2026 for an email recovery that turns 2FA
 * off (the one alert that reaches the phone if the inbox was taken) and for
 * new backup codes.
 */
async function sendTwoFactorWhatsapp(userId: string, state: string, method: string): Promise<void> {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { isWhatsappVerified: true, whatsappNumber: true, mobileNumber: true },
    });
    const target = user?.isWhatsappVerified ? user.whatsappNumber || user.mobileNumber : null;
    if (!target) return;
    const { twoFactorChangedWhatsapp } = await import('../templates/whatsapp');
    const { whatsappQueue } = await import('../jobs/whatsapp.queue');
    const tmpl = twoFactorChangedWhatsapp(state, method);
    await whatsappQueue.add('send-whatsapp', {
      to: target,
      templateName: tmpl.templateName,
      components: tmpl.components,
      userId,
    });
  } catch (err) {
    logger.error('Failed to enqueue WhatsApp two_factor_changed', err);
  }
}

/**
 * The same change in the bell and pushed to the account's devices (since
 * 11 Nov 2026: email and WhatsApp went alone before, while a password change
 * went everywhere). Fire-and-forget.
 */
function tellTwoFactorChange(
  userId: string,
  title: string,
  message: string,
  type: 'INFO' | 'WARNING' = 'WARNING'
): void {
  void import('./notification.service')
    .then(({ notificationService }) =>
      notificationService.notifySecurityChange(userId, { title, message, type })
    )
    .catch(() => {});
}

/** How long MFA recovery waits after "forgot password" sets a new password. */
const RECOVERY_HOLD_HOURS = 24;

/**
 * Generate a new MFA secret for a user, or return the pending one while its
 * setup is under PENDING_SETUP_SECONDS old (`regenerate` forces a new one).
 * Guards against calling when MFA is already enabled.
 */
export const generateMfaSecret = async (
  userId: string,
  email: string,
  options: { regenerate?: boolean } = {}
): Promise<{ secret: string; qrCodeUrl: string }> => {
  // Guard: prevent re-setup when MFA is already enabled
  const existing = await prisma.user.findUnique({
    where: { id: userId },
    select: { mfaEnabled: true, mfaSecret: true },
  });
  if (existing?.mfaEnabled) {
    throw new AppError('MFA is already enabled. Disable it first to reconfigure.', 400);
  }

  const label = `${env.MFA_ISSUER}:${email}`;

  if (!options.regenerate && existing?.mfaSecret) {
    const pending = await redis.exists(pendingSetupKey(userId)).catch(() => 0);
    if (pending) {
      try {
        const pendingSecret = decryptField(existing.mfaSecret);
        // The exact otpauth URL generateSecret builds below, so the QR matches
        // the one already scanned: speakeasy 2.0.0 URL-encodes the name there
        // and ignores `issuer`.
        const otpauthUrl = speakeasy.otpauthURL({
          secret: pendingSecret,
          encoding: 'base32',
          label: encodeURIComponent(label),
        });
        return { secret: pendingSecret, qrCodeUrl: await QRCode.toDataURL(otpauthUrl) };
      } catch {
        // Unreadable pending secret: fall through and issue a new one.
      }
    }
  }

  const secret = speakeasy.generateSecret({
    name: label,
    issuer: env.MFA_ISSUER,
    length: 32,
  });

  // Encrypt the secret at rest
  await prisma.user.update({
    where: { id: userId },
    data: {
      mfaSecret: encryptField(secret.base32),
      mfaEnabled: false,
    },
  });

  await redis.set(pendingSetupKey(userId), '1', 'EX', PENDING_SETUP_SECONDS).catch(() => {});

  const qrCodeUrl = await QRCode.toDataURL(secret.otpauth_url!);

  // Audit
  AuditService.log({
    action: 'MFA_SETUP_INITIATED',
    entity: 'User',
    entityId: userId,
    performedBy: userId,
  }).catch(() => {});

  logger.debug(`MFA secret generated for user ${userId}`);

  return {
    secret: secret.base32,
    qrCodeUrl,
  };
};

/**
 * Enable MFA after user verifies with a valid TOTP token.
 */
export const enableMfa = async (
  userId: string,
  token: string,
  password?: string
): Promise<{ success: boolean; backupCodes?: string[]; error?: string }> => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { mfaSecret: true, mfaEnabled: true, password: true },
  });

  if (!user?.mfaSecret) {
    return { success: false, error: 'MFA not set up. Please generate a secret first.' };
  }

  if (user.mfaEnabled) {
    return { success: false, error: 'MFA is already enabled.' };
  }

  // Verify password before enabling MFA (skipped for privileged super-admin operations)
  if (password) {
    if (!user.password || !(await verifyPassword(password, user.password))) {
      return { success: false, error: 'Invalid password.' };
    }
  }

  // Decrypt the stored secret for verification
  const decryptedSecret = decryptField(user.mfaSecret);

  const isValid = speakeasy.totp.verify({
    secret: decryptedSecret,
    encoding: 'base32',
    token,
    window: 1,
  });

  if (!isValid) {
    return { success: false, error: 'Invalid MFA code.' };
  }

  // Generate backup codes
  const backupCodes = generateBackupCodes(10);

  await prisma.user.update({
    where: { id: userId },
    data: {
      mfaEnabled: true,
      mfaBackupCodes: backupCodes.map(sealBackupCode),
    },
  });
  await redis.del(pendingSetupKey(userId)).catch(() => {});

  logger.info(`MFA enabled for user ${userId}`);

  // Audit
  AuditService.log({
    action: 'MFA_ENABLED',
    entity: 'User',
    entityId: userId,
    performedBy: userId,
  }).catch(() => {});

  // Notify user
  const enabledUser = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      email: true,
      isEmailVerified: true,
      isWhatsappVerified: true,
      whatsappNumber: true,
      mobileNumber: true,
    },
  });
  tellTwoFactorChange(
    userId,
    'Two-factor sign-in turned on',
    "Two-factor sign-in is now on for your account. If this wasn't you, change your password.",
    'INFO'
  );
  if (enabledUser?.isEmailVerified) {
    void import('../templates/email/security')
      .then(({ twoFactorEnabled }) => {
        const tmpl = twoFactorEnabled('Authenticator App');
        return import('../jobs/email.queue').then(({ emailQueue }) => {
          return emailQueue.add('send-email', {
            to: enabledUser.email,
            subject: tmpl.subject,
            html: tmpl.html,
            text: tmpl.text,
          });
        });
      })
      .catch(() => {});
  }

  // Also notify via WhatsApp (fire-and-forget)
  try {
    const target = enabledUser?.isWhatsappVerified
      ? enabledUser.whatsappNumber || enabledUser.mobileNumber
      : null;
    if (target) {
      const { twoFactorChangedWhatsapp } = await import('../templates/whatsapp');
      const { whatsappQueue } = await import('../jobs/whatsapp.queue');
      const tmpl = twoFactorChangedWhatsapp('enabled', 'authenticator app');
      await whatsappQueue.add('send-whatsapp', {
        to: target,
        templateName: tmpl.templateName,
        components: tmpl.components,
        userId,
      });
    }
  } catch (waErr) {
    logger.error('Failed to enqueue WhatsApp two_factor_changed', waErr);
  }

  return {
    success: true,
    backupCodes,
  };
};

/**
 * Disable MFA for a user (requires password + TOTP verification).
 */
export const disableMfa = async (
  userId: string,
  password: string,
  token: string
): Promise<{ success: boolean; error?: string }> => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { password: true, mfaSecret: true, mfaEnabled: true },
  });

  if (!user) {
    return { success: false, error: 'User not found.' };
  }

  if (!user.mfaEnabled) {
    return { success: false, error: 'MFA is not enabled.' };
  }

  if (!user.password) {
    return { success: false, error: 'Account uses social login (no password set).' };
  }

  const isPasswordValid = await verifyPassword(password, user.password);
  if (!isPasswordValid) {
    return { success: false, error: 'Invalid password.' };
  }

  // Decrypt secret for TOTP verification
  const decryptedSecret = decryptField(user.mfaSecret!);

  const isTokenValid = speakeasy.totp.verify({
    secret: decryptedSecret,
    encoding: 'base32',
    token,
    window: 1,
  });

  if (!isTokenValid) {
    return { success: false, error: 'Invalid MFA code.' };
  }

  // Disable MFA and revoke trusted devices
  await prisma.$transaction([
    prisma.user.update({
      where: { id: userId },
      data: {
        mfaEnabled: false,
        mfaSecret: null,
        mfaBackupCodes: [],
      },
    }),
    prisma.mfaTrustedDevice.deleteMany({ where: { userId } }),
  ]);

  logger.info(`MFA disabled for user ${userId}`);

  // Audit
  AuditService.log({
    action: 'MFA_DISABLED',
    entity: 'User',
    entityId: userId,
    performedBy: userId,
  }).catch(() => {});

  // Notify user
  const disabledUser = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      email: true,
      isEmailVerified: true,
      isWhatsappVerified: true,
      whatsappNumber: true,
      mobileNumber: true,
    },
  });
  tellTwoFactorChange(
    userId,
    'Two-factor sign-in turned off',
    "Two-factor sign-in was turned off for your account. If this wasn't you, change your password and turn it back on."
  );
  if (disabledUser?.isEmailVerified) {
    void import('../templates/email/security')
      .then(({ twoFactorDisabled }) => {
        const tmpl = twoFactorDisabled('Authenticator App');
        return import('../jobs/email.queue').then(({ emailQueue }) => {
          return emailQueue.add('send-email', {
            to: disabledUser.email,
            subject: tmpl.subject,
            html: tmpl.html,
            text: tmpl.text,
          });
        });
      })
      .catch(() => {});
  }

  // Also notify via WhatsApp (fire-and-forget)
  try {
    const target = disabledUser?.isWhatsappVerified
      ? disabledUser.whatsappNumber || disabledUser.mobileNumber
      : null;
    if (target) {
      const { twoFactorChangedWhatsapp } = await import('../templates/whatsapp');
      const { whatsappQueue } = await import('../jobs/whatsapp.queue');
      const tmpl = twoFactorChangedWhatsapp('disabled', 'authenticator app');
      await whatsappQueue.add('send-whatsapp', {
        to: target,
        templateName: tmpl.templateName,
        components: tmpl.components,
        userId,
      });
    }
  } catch (waErr) {
    logger.error('Failed to enqueue WhatsApp two_factor_changed', waErr);
  }

  return { success: true };
};

/**
 * Encrypt any backup codes still kept as a plain hash (from before 30 Nov
 * 2026), at a sign-in. Only while they're as they were read, so a code used at
 * the same moment stays used. Best effort: the codes work either way.
 */
async function sealOldBackupCodes(userId: string, stored: string[]): Promise<void> {
  const sealed = sealedBackupCodes(stored);
  if (sealed.every((value, i) => value === stored[i])) return;
  await prisma.user
    .updateMany({
      where: { id: userId, mfaBackupCodes: { equals: stored } },
      data: { mfaBackupCodes: sealed },
    })
    .catch((err: unknown) =>
      logger.warn('Backup codes from before 30 Nov 2026 were not encrypted', {
        userId,
        err: err instanceof Error ? err.message : err,
      })
    );
}

/**
 * Verify a TOTP token or backup code for a user.
 * Uses timing-safe comparison for backup codes (utils/one-time-code).
 */
export const verifyMfaToken = async (userId: string, token: string): Promise<boolean> => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { mfaSecret: true, mfaEnabled: true, mfaBackupCodes: true },
  });

  if (!user?.mfaEnabled || !user.mfaSecret) {
    return false;
  }

  // Decrypt secret for TOTP verification
  const decryptedSecret = decryptField(user.mfaSecret);

  // Try TOTP verification first
  const isValid = speakeasy.totp.verify({
    secret: decryptedSecret,
    encoding: 'base32',
    token,
    window: 1,
  });

  if (isValid) {
    await sealOldBackupCodes(userId, user.mfaBackupCodes);
    return true;
  }

  // Try backup codes if TOTP fails (timing-safe comparison)
  const backupCodeIndex = user.mfaBackupCodes.findIndex((stored) =>
    backupCodeMatches(token, stored)
  );

  if (backupCodeIndex !== -1) {
    // Take the used code out, only while the list is as it was read: the same
    // code sent twice at once signs in once
    const updatedCodes = [...user.mfaBackupCodes];
    updatedCodes.splice(backupCodeIndex, 1);

    const taken = await prisma.user.updateMany({
      where: { id: userId, mfaBackupCodes: { equals: user.mfaBackupCodes } },
      data: { mfaBackupCodes: sealedBackupCodes(updatedCodes) },
    });

    if (taken.count === 1) {
      logger.info(`Backup code used for user ${userId}`);

      // Audit
      AuditService.log({
        action: 'MFA_BACKUP_CODE_USED',
        entity: 'User',
        entityId: userId,
        performedBy: userId,
        details: { remainingCodes: updatedCodes.length },
      }).catch(() => {});

      return true;
    }
  }

  // Audit failed verification
  AuditService.log({
    action: 'MFA_VERIFY_FAILED',
    entity: 'User',
    entityId: userId,
    performedBy: userId,
  }).catch(() => {});

  return false;
};

/**
 * Check if MFA is enabled for a user.
 */
export const isMfaEnabled = async (userId: string): Promise<boolean> => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { mfaEnabled: true },
  });

  return user?.mfaEnabled ?? false;
};

/**
 * Regenerate backup codes (requires password + TOTP verification).
 */
export const regenerateBackupCodes = async (
  userId: string,
  password: string,
  token: string
): Promise<{ success: boolean; backupCodes?: string[]; error?: string }> => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { password: true, mfaSecret: true, mfaEnabled: true },
  });

  if (!user?.mfaEnabled || !user.mfaSecret) {
    return { success: false, error: 'MFA is not enabled.' };
  }

  if (!user.password) {
    return { success: false, error: 'Account uses social login (no password set).' };
  }

  const isPasswordValid = await verifyPassword(password, user.password);
  if (!isPasswordValid) {
    return { success: false, error: 'Invalid password.' };
  }

  const decryptedSecret = decryptField(user.mfaSecret);
  const isTokenValid = speakeasy.totp.verify({
    secret: decryptedSecret,
    encoding: 'base32',
    token,
    window: 1,
  });

  if (!isTokenValid) {
    return { success: false, error: 'Invalid MFA code.' };
  }

  // Generate new backup codes
  const backupCodes = generateBackupCodes(10);

  await prisma.user.update({
    where: { id: userId },
    data: { mfaBackupCodes: backupCodes.map(sealBackupCode) },
  });

  logger.info(`Backup codes regenerated for user ${userId}`);

  // Audit
  AuditService.log({
    action: 'MFA_BACKUP_CODES_REGENERATED',
    entity: 'User',
    entityId: userId,
    performedBy: userId,
  }).catch(() => {});

  // Notify user
  const notifUser = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, isEmailVerified: true },
  });
  if (notifUser?.isEmailVerified) {
    // Its own email: it sent the "2FA enabled" one until 6 Nov 2026.
    const tmpl = backupCodesRegenerated(istTime());
    void emailQueue
      .add('send-email', {
        to: notifUser.email,
        subject: tmpl.subject,
        html: tmpl.html,
        text: tmpl.text,
      })
      .catch(() => {});
  }
  tellTwoFactorChange(
    userId,
    'New backup codes created',
    "New two-factor backup codes were created for your account, and the old ones stopped working. If this wasn't you, change your password."
  );
  // "Two-factor authentication was changed on your account (new backup codes)"
  void sendTwoFactorWhatsapp(userId, 'changed', 'new backup codes');

  return { success: true, backupCodes };
};

/**
 * Get the number of remaining backup codes for a user.
 */
export const getBackupCodeCount = async (userId: string): Promise<number> => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { mfaBackupCodes: true, mfaEnabled: true },
  });

  if (!user?.mfaEnabled) return 0;
  return user.mfaBackupCodes.length;
};

// ===============================
// Trusted Devices
// ===============================

/**
 * Create a trusted device token (skip MFA for 30 days).
 * Returns the plain token to store in a cookie on the client.
 */
export const createTrustedDevice = async (
  userId: string,
  userAgent?: string,
  ipAddress?: string
): Promise<string> => {
  const plainToken = generateSecureToken(32);
  const tokenHash = hashToken(plainToken);

  await prisma.mfaTrustedDevice.create({
    data: {
      userId,
      tokenHash,
      userAgent,
      ipAddress,
      expiresAt: new Date(Date.now() + TRUSTED_DEVICE_DAYS * 24 * 60 * 60 * 1000),
    },
  });

  return plainToken;
};

/**
 * Verify a trusted device token. Returns true if valid and not expired.
 */
export const verifyTrustedDevice = async (userId: string, token: string): Promise<boolean> => {
  if (!token) return false;

  const tokenHash = hashToken(token);
  const device = await prisma.mfaTrustedDevice.findFirst({
    where: {
      userId,
      tokenHash,
      expiresAt: { gt: new Date() },
    },
  });

  return !!device;
};

/**
 * Revoke all trusted devices for a user.
 */
export const revokeTrustedDevices = async (userId: string): Promise<void> => {
  await prisma.mfaTrustedDevice.deleteMany({ where: { userId } });
};

/**
 * Delete trusted devices past their expiry (the daily token cleanup runs it).
 * An expired one already can't skip the second factor (`verifyTrustedDevice`
 * checks `expiresAt`), but nothing ever removed the rows, so the table only
 * grew: a row per "trust this device" for every staff member, forever.
 */
export const cleanupExpiredTrustedDevices = async (): Promise<number> => {
  const { count } = await prisma.mfaTrustedDevice.deleteMany({
    where: { expiresAt: { lt: new Date() } },
  });
  return count;
};

// ===============================
// MFA Recovery — Email OTP flow
// ===============================

/**
 * Request MFA recovery via email OTP.
 * Silent return if user not found or MFA not enabled (prevent enumeration).
 */
export const requestMfaRecovery = async (who: SignInIdentifier | string): Promise<void> => {
  // The caller has checked the password: authController.mfaRecoveryRequest.
  // The account is named by its email, or by a verified mobile number (5 Dec 2026)
  const id = typeof who === 'string' ? { email: who } : who;
  const where = signInLookup(id);

  const found = where
    ? await prisma.user.findUnique({
        where,
        select: {
          id: true,
          email: true,
          role: true,
          mfaEnabled: true,
          lockUntil: true,
          passwordResetAt: true,
          isWhatsappVerified: true,
          whatsappNumber: true,
          mobileNumber: true,
          isMobileVerified: true,
        },
      })
    : null;
  const user = found && mayNameAccount(id, found) ? found : null;
  const normalizedEmail = user?.email ?? '';

  // Silent return — prevent enumeration
  if (!user || !user.mfaEnabled) return;

  // Admin MFA is managed by Super Admin only — no self-service recovery
  if (user.role === 'ADMIN') {
    throw new AppError(
      'Admin MFA recovery is not available. Contact a Super Admin.',
      403,
      'ADMIN_MFA_MANAGED'
    );
  }

  // Check account lock
  if (user.lockUntil && user.lockUntil > new Date()) {
    throw new AppError(
      'Account is temporarily locked. Please try again later.',
      423,
      'ACCOUNT_LOCKED'
    );
  }

  // Someone holding only the inbox can reset the password, then pass the password check.
  // So recovery waits after a reset, long enough for the real owner to see the alert.
  if (user.passwordResetAt) {
    const msLeft = user.passwordResetAt.getTime() + RECOVERY_HOLD_HOURS * 3_600_000 - Date.now();
    if (msLeft > 0) {
      const hoursLeft = Math.ceil(msLeft / 3_600_000);
      logger.warn(`MFA recovery refused for user ${user.id}: password reset under 24 hours ago`);
      throw new AppError(
        `For your security, account recovery isn't available for ${RECOVERY_HOLD_HOURS} hours after a password reset. Try again in ${hoursLeft} hour${hoursLeft === 1 ? '' : 's'}, or sign in with a backup code.`,
        403,
        'MFA_RECOVERY_HELD'
      );
    }
  }

  const { code: otp, hash } = await issueCode('mfa-recovery', user.id);
  const minutes = getOtpExpiryMinutes();
  const expiresAt = new Date(Date.now() + minutes * 60 * 1000);

  await prisma.user.update({
    where: { id: user.id },
    data: {
      mfaRecoveryToken: hash,
      mfaRecoveryExpires: expiresAt,
    },
  });

  // Send recovery email
  try {
    const emailContent = mfaRecoveryOtpTemplate(otp, minutes);
    await emailQueue.add('send-email', {
      to: user.email,
      subject: emailContent.subject,
      html: emailContent.html,
      text: emailContent.text,
    });
  } catch (error) {
    logger.error(`Failed to queue MFA recovery email for ${normalizedEmail}`, error);
  }

  // Also send recovery OTP via WhatsApp (fire-and-forget)
  try {
    const target = user.isWhatsappVerified ? user.whatsappNumber || user.mobileNumber : null;
    if (target) {
      const { mfaRecoveryOtpWhatsapp } = await import('../templates/whatsapp');
      const { whatsappQueue } = await import('../jobs/whatsapp.queue');
      const tmpl = mfaRecoveryOtpWhatsapp(otp);
      await whatsappQueue.add('send-whatsapp', {
        to: target,
        templateName: tmpl.templateName,
        components: tmpl.components,
        userId: user.id,
      });
    }
  } catch (waErr) {
    logger.error('Failed to enqueue WhatsApp mfa_recovery_otp', waErr);
  }

  if (env.NODE_ENV !== 'production') {
    logger.info(`DEV: MFA Recovery OTP for ${normalizedEmail}: ${otp}`);
  }

  AuditService.log({
    action: 'MFA_RECOVERY_REQUESTED',
    entity: 'User',
    entityId: user.id,
    performedBy: user.id,
  }).catch(() => {});
};

/**
 * Verify MFA recovery OTP → disable MFA → issue tokens → log user in.
 */
export const verifyMfaRecovery = async (
  who: SignInIdentifier | string,
  otp: string,
  userAgent?: string,
  ipAddress?: string
): Promise<{
  user: {
    id: string;
    email: string;
    role: string;
    firstName: string | null;
    lastName: string | null;
    isEmailVerified: boolean;
    mfaEnabled: boolean;
    createdAt: Date;
    lastLoginAt: Date | null;
    deletionRequestedAt: Date | null;
  };
  accessToken: string;
  refreshToken: string;
  sessionId: string;
}> => {
  // By its email, or by a verified mobile number: the same account the request named
  const id = typeof who === 'string' ? { email: who } : who;
  const where = signInLookup(id);
  const found = where ? await prisma.user.findUnique({ where }) : null;
  const user = found && mayNameAccount(id, found) ? found : null;
  const result: CodeResult = user
    ? await checkCode({
        purpose: 'mfa-recovery',
        subject: user.id,
        code: otp,
        stored: user.mfaRecoveryToken,
        expiresAt: user.mfaRecoveryExpires,
      })
    : 'wrong';

  if (!user || result !== 'ok') {
    // Increment login attempts on the user (if found by email or number) to prevent brute-force
    if (user) {
      const newAttempts = user.loginAttempts + 1;
      const lockData: Record<string, unknown> = { loginAttempts: newAttempts };
      if (newAttempts >= parseInt(env.MAX_LOGIN_ATTEMPTS, 10)) {
        lockData.lockUntil = new Date(
          Date.now() + parseInt(env.ACCOUNT_LOCK_DURATION_MINUTES, 10) * 60 * 1000
        );
      }
      await prisma.user.update({ where: { id: user.id }, data: lockData });
    }
    throw new AppError('Invalid or expired recovery code', 401, 'INVALID_RECOVERY_CODE');
  }

  // Admin MFA is managed by Super Admin only — no self-service recovery. After
  // the code, so a wrong one doesn't say whose email belongs to an admin
  if (user.role === 'ADMIN') {
    throw new AppError(
      'Admin MFA recovery is not available. Contact a Super Admin.',
      403,
      'ADMIN_MFA_MANAGED'
    );
  }

  // Transaction: disable MFA + clear recovery token + reset security fields
  const updatedUser = await prisma.$transaction(async (tx) => {
    const updated = await tx.user.update({
      where: { id: user.id },
      data: {
        mfaEnabled: false,
        mfaSecret: null,
        mfaBackupCodes: [],
        mfaRecoveryToken: null,
        mfaRecoveryExpires: null,
        loginAttempts: 0,
        lockUntil: null,
        lastLoginAt: new Date(),
        lastLoginIp: ipAddress,
      },
    });

    // Remove all trusted devices
    await tx.mfaTrustedDevice.deleteMany({ where: { userId: user.id } });

    return updated;
  });

  // Create session and generate tokens with sessionId
  const session = await sessionService.createSession(updatedUser.id, userAgent, ipAddress);
  const tokenPayload: TokenPayload = {
    userId: updatedUser.id,
    email: updatedUser.email,
    role: updatedUser.role,
    sessionId: session.id,
  };
  const accessToken = signAccessToken(tokenPayload);
  const refreshToken = await createRefreshToken(updatedUser.id, userAgent, ipAddress, session.id);

  // Send security notification email (fire-and-forget)
  try {
    const emailContent = twoFactorDisabled('Authenticator App');
    emailQueue
      .add('send-email', {
        to: updatedUser.email,
        subject: emailContent.subject,
        html: emailContent.html,
        text: emailContent.text,
      })
      .catch(() => {});
  } catch {
    // ignore
  }
  tellTwoFactorChange(
    updatedUser.id,
    'Two-factor sign-in turned off',
    "Two-factor sign-in was turned off with an email recovery code and the account was signed in. If this wasn't you, change your password and turn it back on."
  );
  // And on WhatsApp: if someone took the inbox, the phone still hears it
  void sendTwoFactorWhatsapp(updatedUser.id, 'disabled', 'email recovery code');

  AuditService.log({
    action: 'MFA_RECOVERY_COMPLETED',
    entity: 'User',
    entityId: updatedUser.id,
    performedBy: updatedUser.id,
    details: { method: 'email_otp' },
  }).catch(() => {});

  return {
    user: {
      id: updatedUser.id,
      email: updatedUser.email,
      role: updatedUser.role,
      firstName: updatedUser.firstName,
      lastName: updatedUser.lastName,
      isEmailVerified: updatedUser.isEmailVerified,
      mfaEnabled: false,
      createdAt: updatedUser.createdAt,
      lastLoginAt: updatedUser.lastLoginAt,
      deletionRequestedAt: updatedUser.deletionRequestedAt,
    },
    accessToken,
    refreshToken,
    sessionId: session.id,
  };
};
