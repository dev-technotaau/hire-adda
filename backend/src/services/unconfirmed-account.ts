import type { Prisma, User } from '@prisma/client';
import prisma from '../config/prisma';
import logger from '../config/logger';

/**
 * An account nobody had confirmed, when its owner turns up (26 Dec 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Anyone can sign up with anyone's address. Until the address is confirmed the
 * account can't be used, but what was set on it waits there: a password, and a
 * mobile number whose holder can confirm it and then reset the password by
 * text. So once the address's real owner came in another way, whoever had
 * signed up with it could come in too ("account pre-hijacking").
 *
 * So nothing that was set before counts once someone proves the address is
 * theirs without the password that was set with it:
 *   - they sign in with Google, LinkedIn or Firebase, who vouch for the
 *     address (`takeOverUnconfirmed`): the password goes, the numbers have to
 *     be confirmed again, and passkeys, devices and sessions go with them;
 *   - they set a new password with a code or link sent to the address
 *     (auth.service resetPassword, super-admin.service adminResetPassword):
 *     the same, but for the password they just set, and two-factor stays on.
 * Entering the code that confirms a new sign-up changes nothing: whoever does
 * says the sign-up was theirs.
 *
 * What was typed (the name, the numbers) stays, as most of the time the same
 * person signed up; they are asked to check it. The company claim, which hands
 * a whole account over, closes the same ways in (company-claim.service.ts): a
 * new way into an account belongs in these lists.
 */

/** What a confirmed email changes on the account, wherever it was confirmed */
export const EMAIL_CONFIRMED = {
  isEmailVerified: true,
  emailVerificationToken: null,
  emailVerificationExpires: null,
  emailOtpResendCount: 0,
  emailOtpLastSentAt: null,
} satisfies Prisma.UserUpdateManyMutationInput;

/** The account's numbers, confirmed by nobody: they stay on it, but sign no one in and reset nothing */
export const NUMBERS_UNCONFIRMED = {
  isMobileVerified: false,
  mobileVerificationToken: null,
  mobileVerificationExpires: null,
  pendingMobileNumber: null,
  isWhatsappVerified: false,
  whatsappVerificationToken: null,
  whatsappVerificationExpires: null,
} satisfies Prisma.UserUpdateManyMutationInput;

/** Every way into an account but its email address: columns of the User row */
export const WAYS_IN_CLOSED = {
  ...NUMBERS_UNCONFIRMED,
  password: null,
  // A reset code asked for before must not set the next one
  passwordResetToken: null,
  passwordResetExpires: null,
  googleId: null,
  linkedinId: null,
  mfaEnabled: false,
  mfaSecret: null,
  mfaBackupCodes: [] as string[],
  mfaRecoveryToken: null,
  mfaRecoveryExpires: null,
  pendingEmail: null,
  loginAttempts: 0,
  lockUntil: null,
} satisfies Prisma.UserUpdateManyMutationInput;

/** …and the ones with rows of their own: passkeys, trusted and known devices, push. Sessions end in session.service. */
export async function forgetDevices(
  db: Prisma.TransactionClient | typeof prisma,
  userId: string
): Promise<void> {
  const where = { userId };
  await db.webAuthnCredential.deleteMany({ where });
  await db.mfaTrustedDevice.deleteMany({ where });
  await db.knownDevice.deleteMany({ where });
  await db.pushSubscription.deleteMany({ where });
  await db.deviceToken.deleteMany({ where });
}

/** A follow-up that must never undo the sign-in it follows */
async function quietly(what: string, userId: string, work: () => Promise<unknown>): Promise<void> {
  try {
    await work();
  } catch (err) {
    logger.error(`Unconfirmed account taken over: ${what} failed`, {
      userId,
      err: err instanceof Error ? err.message : err,
    });
  }
}

/**
 * Google, LinkedIn or Firebase vouch for the address of an account that never
 * confirmed it: the account is its owner's now, without anything set before.
 * `link` is what the sign-in itself saves (the provider's id, the photo).
 * Returns the account as it is afterwards. Of two sign-ins at the same moment,
 * one takes it over and the other finds it confirmed.
 */
export async function takeOverUnconfirmed(
  account: User,
  by: {
    /** As people know it: "Google". Null when it has no name to show */
    provider: string | null;
    link?: { googleId?: string; linkedinId?: string; avatar?: string };
  }
): Promise<User> {
  const { id } = account;
  const first = await prisma.$transaction(async (tx) => {
    const { count } = await tx.user.updateMany({
      where: { id, isEmailVerified: false },
      data: { ...WAYS_IN_CLOSED, ...EMAIL_CONFIRMED, ...by.link },
    });
    if (count) await forgetDevices(tx, id);
    return count > 0;
  });
  if (!first) return prisma.user.update({ where: { id }, data: { ...by.link } });
  const user = await prisma.user.findUniqueOrThrow({ where: { id } });

  // It never signed anyone in, unless staff gave it this address later
  await quietly('ending its sessions', id, async () => {
    const [{ revokeAllUserTokens }, { sessionService }] = await Promise.all([
      import('./token.service'),
      import('./session.service'),
    ]);
    await revokeAllUserTokens(id);
    const ended = await sessionService.revokeAllSessions(id);
    void sessionService.announceEnded({ sessionIds: ended }, 'revoked');
  });
  // The welcome, a team invitation's seat (awaited: the next page shows the
  // company), the company checks: as after the code
  await quietly('what follows a confirmed email', id, async () => {
    const { emailConfirmed } = await import('./auth.service');
    await emailConfirmed(user);
  });

  const removed = [
    ...(account.password ? ['password'] : []),
    ...(account.isMobileVerified ? ['confirmed mobile number'] : []),
    ...(account.isWhatsappVerified ? ['confirmed WhatsApp number'] : []),
  ];
  logger.info(`Email confirmed by ${by.provider ?? 'a provider'} for ${id}: old sign-in removed`);
  void quietly('its audit entry', id, async () => {
    const { AuditService } = await import('./audit.service');
    await AuditService.log({
      action: 'AUTH_EMAIL_VERIFY',
      entity: 'User',
      entityId: id,
      performedBy: id,
      details: { via: by.provider ?? 'provider', removed },
    });
  });
  void quietly('counting the confirmed email', id, async () => {
    const { trackServerEvent } = await import('../tracking/ingest');
    await trackServerEvent(
      id,
      { name: 'email_verified' },
      { role: user.role, dedupeKey: `email_verified:${id}` }
    );
  });
  if (removed.length) {
    void quietly('telling its owner', id, async () => {
      const { notificationService } = await import('./notification.service');
      await notificationService.notifyOldSignInRemoved(id, by.provider);
    });
  }
  return user;
}
