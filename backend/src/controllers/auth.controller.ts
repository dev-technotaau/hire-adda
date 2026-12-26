import type { Request, Response, NextFunction } from 'express';
import passport from 'passport';
import * as authService from '../services/auth.service';
import * as mfaService from '../services/mfa.service';
import { finishMfaChallenge, startMfaChallenge } from '../services/mfa-challenge.service';
import { AppError } from '../middleware/error';
import prisma from '../config/prisma';
import { env } from '../config/env';
import logger from '../config/logger';
import { auth as firebaseAuth } from '../config/firebase';
import { publishEvent } from '../kafka/producer';
import { KafkaTopics } from '../kafka/topics';
import { setTokenCookies, clearTokenCookies, COOKIE_NAMES } from '../utils/cookie-helpers';
import { runSignInChecks } from '../utils/sign-in-checks';
import { trackServerEvent } from '../tracking/ingest';
import { issueSocketTicket } from '../utils/socket-ticket';
import { istDate } from '../utils/ist-time';

// Helper to get client info
const getClientInfo = (req: Request) => ({
  userAgent: req.headers['user-agent'],
  ipAddress: req.ip || req.socket.remoteAddress,
});

// ===============================
// Register
// ===============================
export const register = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const result = await authService.register(req.body);

    res.status(201).json({
      status: 'success',
      message: 'Registration successful. Please check your email for the verification code.',
      data: {
        user: result.user,
      },
      ...(result.breachWarning && { warning: result.breachWarning }),
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// Login
// ===============================
export const login = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { userAgent, ipAddress } = getClientInfo(req);

    const result = await authService.login(req.body, userAgent, ipAddress);

    if (result.requireMfa) {
      // The password checked out; the sign-in waits for the second factor
      res.locals.auditOutcome = 'INCOMPLETE';
      res.locals.auditReason = 'MFA_REQUIRED: waiting for the second factor';
      res.status(200).json({
        status: 'success',
        message: 'MFA required',
        data: { requireMfa: true },
      });
      return;
    }

    runSignInChecks(result.user.id, req);

    // Set httpOnly cookies (BFF reads these; body tokens kept for backward compat)
    if (result.accessToken && result.refreshToken) {
      setTokenCookies(
        res,
        result.accessToken,
        result.refreshToken,
        req.body.rememberMe ?? true,
        result.sessionId
      );
    }

    res.status(200).json({
      status: 'success',
      message: 'Login successful',
      data: {
        user: result.user,
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
        sessionId: result.sessionId,
        ...(result.trustedDeviceToken && { trustedDeviceToken: result.trustedDeviceToken }),
      },
    });
  } catch (error) {
    // The password checked out; the sign-in waits for the code it sent to the
    // number or the email (6 Dec 2026), as it waits for a second factor
    const code = (error as AppError | undefined)?.code;
    if (code === 'MOBILE_NOT_VERIFIED' || code === 'EMAIL_NOT_VERIFIED') {
      res.locals.auditOutcome = 'INCOMPLETE';
      res.locals.auditReason = `${code}: waiting for the code it sent`;
    }
    next(error);
  }
};

// ===============================
// Logout
// ===============================
export const logout = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    // Read refresh token from body (legacy) or httpOnly cookie (BFF)
    const tokenToRevoke = req.body.refreshToken || req.cookies?.[COOKIE_NAMES.REFRESH_TOKEN];

    if (tokenToRevoke) {
      // Whose session it was: the route has no `protect`, so the audit entry learns it here
      const userId = await authService.logout(tokenToRevoke);
      if (userId) res.locals.auditActorId = userId;
    }

    clearTokenCookies(res);

    res.status(200).json({
      status: 'success',
      message: 'Logged out successfully',
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// Logout Everywhere
// ===============================
export const logoutEverywhere = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    await authService.logoutEverywhere(req.user.id, req.user.sessionId);

    res.status(200).json({
      status: 'success',
      message: 'Logged out from all devices',
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// Refresh Token
// ===============================
export const refreshToken = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    // Read refresh token from body (legacy) or httpOnly cookie (BFF)
    const oldRefreshToken = req.body.refreshToken || req.cookies?.[COOKIE_NAMES.REFRESH_TOKEN];
    const { userAgent, ipAddress } = getClientInfo(req);

    if (!oldRefreshToken) {
      throw new AppError('Refresh token is required', 400);
    }

    const result = await authService.refreshTokens(oldRefreshToken, userAgent, ipAddress);

    // Set rotated httpOnly cookies
    setTokenCookies(res, result.accessToken, result.refreshToken, true, result.sessionId);

    res.status(200).json({
      status: 'success',
      data: {
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
        sessionId: result.sessionId,
      },
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// Verify Email
// ===============================
export const verifyEmail = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { token, email, account } = req.body;

    if (!token) {
      throw new AppError('Verification token is required', 400);
    }

    const { account: verified, session } = await authService.verifyEmail(
      { token, email, account },
      req.headers['user-agent'],
      req.ip
    );
    // Conversion: the sign-up's email confirmed, once (src/tracking)
    void trackServerEvent(
      verified.id,
      { name: 'email_verified' },
      { role: verified.role, dedupeKey: `email_verified:${verified.id}` }
    );

    // Confirmed, but not a new account: it signs in as usual
    if (!session) {
      // No account in the answer, so the audit entry is told which it was
      res.locals.auditEntityId = verified.id;
      res.status(200).json({
        status: 'success',
        message: 'Email verified. Please sign in.',
        data: { signedIn: false },
      });
      return;
    }

    // A new account's first device: remembered, not announced
    runSignInChecks(session.user.id, req);

    // Set httpOnly cookies (BFF will also handle this, but belt-and-suspenders)
    setTokenCookies(res, session.accessToken, session.refreshToken, true, session.sessionId);

    res.status(200).json({
      status: 'success',
      message: 'Email verified successfully',
      data: { ...session, signedIn: true },
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// Forgot Password
// ===============================
export const forgotPassword = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    await authService.forgotPassword(req.body);

    res.status(200).json({
      status: 'success',
      message: 'If an account exists, we have sent a password reset OTP.',
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// Reset Password
// ===============================
export const resetPassword = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    await authService.resetPassword(req.body);

    res.status(200).json({
      status: 'success',
      message: 'Password reset successful. Please log in with your new password.',
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// Change Password
// ===============================
// ===============================
// Change Password - Initiate
// ===============================
export const initiateChangePassword = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    await authService.initiateChangePassword(req.user.id, req.body);

    res.status(200).json({
      status: 'success',
      message: 'OTP sent to your registered email/mobile.',
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// Change Password - Confirm
// ===============================
export const confirmChangePassword = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    await authService.confirmChangePassword(req.user.id, req.body, req.user.sessionId);

    res.status(200).json({
      status: 'success',
      message: 'Password changed successfully',
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// Get Current User
// ===============================
export const getMe = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    const user = await authService.getCurrentUser(req.user.id);

    res.status(200).json({
      status: 'success',
      data: { user },
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// UI preferences (sidebar pins / section expansion / collapsed rail)
// ===============================
/** The dashboard banner's steps: a mobile number to add or verify, or WhatsApp to switch on. */
export const getContactReminders = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { contactRemindersFor } = await import('../services/contact-reminders');
    const data = await contactRemindersFor(req.user.id);
    res.status(200).json({ status: 'success', data });
  } catch (error) {
    next(error);
  }
};

export const getUiPreferences = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }
    const uiPreferences = await authService.getUiPreferences(req.user.id);
    res.status(200).json({ status: 'success', data: { uiPreferences } });
  } catch (error) {
    next(error);
  }
};

export const updateUiPreferences = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }
    const uiPreferences = await authService.updateUiPreferences(
      req.user.id,
      req.body as Record<string, unknown>
    );
    res.status(200).json({ status: 'success', data: { uiPreferences } });
  } catch (error) {
    next(error);
  }
};

// ===============================
// MFA: Setup
// ===============================
export const mfaSetup = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    const result = await mfaService.generateMfaSecret(req.user.id, req.user.email, {
      regenerate: req.body?.regenerate === true,
    });

    res.status(200).json({
      status: 'success',
      message: 'MFA setup initiated. Scan the QR code with your authenticator app.',
      data: {
        qrCodeUrl: result.qrCodeUrl,
        secret: result.secret,
      },
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// MFA: Enable
// ===============================
export const mfaEnable = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    const { token, password } = req.body;

    if (!token || !password) {
      throw new AppError('MFA code and password are required', 400);
    }

    const result = await mfaService.enableMfa(req.user.id, token, password);

    if (!result.success) {
      throw new AppError(result.error || 'Failed to enable MFA', 400);
    }

    res.status(200).json({
      status: 'success',
      message: 'MFA enabled successfully. Save your backup codes securely.',
      data: {
        backupCodes: result.backupCodes,
      },
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// MFA: Disable
// ===============================
export const mfaDisable = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    const { token, password } = req.body;

    if (!token || !password) {
      throw new AppError('MFA code and password are required', 400);
    }

    const result = await mfaService.disableMfa(req.user.id, password, token);

    if (!result.success) {
      throw new AppError(result.error || 'Failed to disable MFA', 400);
    }

    res.status(200).json({
      status: 'success',
      message: 'MFA disabled successfully',
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// MFA: Regenerate Backup Codes
// ===============================
export const mfaRegenerateBackup = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { token, password } = req.body;
    const result = await mfaService.regenerateBackupCodes(req.user.id, password, token);
    if (!result.success) {
      throw new AppError(result.error || 'Failed to regenerate backup codes', 400);
    }
    res.status(200).json({
      status: 'success',
      message: 'Backup codes regenerated. Save them securely.',
      data: { backupCodes: result.backupCodes },
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// MFA: Backup Code Count
// ===============================
export const mfaBackupCodeCount = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const count = await mfaService.getBackupCodeCount(req.user.id);
    res.status(200).json({
      status: 'success',
      data: { count },
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// MFA: Recovery Request (email OTP)
// ===============================
export const mfaRecoveryRequest = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    // Named by its email, or by a verified mobile number (5 Dec 2026). The code still
    // goes to the account's email
    const { email, mobileNumber, password } = req.body;
    // The code turns MFA off and signs in, so an inbox alone mustn't be able to ask for it.
    await authService.assertPassword({ email, mobileNumber }, password);
    await mfaService.requestMfaRecovery({ email, mobileNumber });
    res.status(200).json({
      status: 'success',
      message:
        'If MFA is enabled on this account, a recovery code has been sent to the associated email.',
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// MFA: Recovery Verify (disable MFA + login)
// ===============================
export const mfaRecoveryVerify = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { email, mobileNumber, otp } = req.body;
    const { userAgent, ipAddress } = getClientInfo(req);
    const result = await mfaService.verifyMfaRecovery(
      { email, mobileNumber },
      otp,
      userAgent,
      ipAddress
    );
    runSignInChecks(result.user.id, req);
    void trackServerEvent(
      result.user.id,
      { name: 'login', params: { method: 'mfa_recovery' } },
      { role: result.user.role }
    );

    // Set httpOnly cookies
    setTokenCookies(res, result.accessToken, result.refreshToken, true, result.sessionId);

    res.status(200).json({
      status: 'success',
      message: 'MFA has been disabled. You are now logged in.',
      data: {
        user: result.user,
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
        sessionId: result.sessionId,
      },
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// Change Email (2-step)
// ===============================
export const initiateChangeEmail = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    await authService.initiateChangeEmail(req.user.id, req.body);
    res.status(200).json({
      status: 'success',
      message: 'Verification code sent to your new email address.',
    });
  } catch (error) {
    next(error);
  }
};

export const confirmChangeEmail = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    await authService.confirmChangeEmail(req.user.id, req.body.otp);
    res.status(200).json({
      status: 'success',
      message: 'Email changed successfully.',
    });
  } catch (error) {
    next(error);
  }
};

export const resendChangeEmailOtp = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    await authService.resendChangeEmailOtp(req.user.id);
    res.status(200).json({
      status: 'success',
      message: 'Verification code resent to your new email address.',
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// Change Mobile (2-step)
// ===============================
export const initiateChangeMobile = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    await authService.initiateChangeMobile(req.user.id, req.body);
    res.status(200).json({
      status: 'success',
      message: 'Verification code sent to your new mobile number.',
    });
  } catch (error) {
    next(error);
  }
};

export const confirmChangeMobile = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    await authService.confirmChangeMobile(req.user.id, req.body.otp);
    res.status(200).json({
      status: 'success',
      message: 'Mobile number changed successfully.',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Email the code that confirms it's the owner before a mobile number is added
 * or changed (an account with no password and no two-factor).
 */
export const sendChangeMobileReauthCode = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { sendReauthEmailCode } = await import('../services/reauth.service');
    await sendReauthEmailCode(req.user.id, 'mobile-number');
    res.status(200).json({ status: 'success', message: 'Code sent' });
  } catch (error) {
    next(error);
  }
};

export const resendChangeMobileOtp = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    await authService.resendChangeMobileOtp(req.user.id);
    res.status(200).json({
      status: 'success',
      message: 'Verification code resent to your new mobile number.',
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// Social Auth Callbacks
// ===============================
/**
 * A provider's redirect back (Google, LinkedIn). When it doesn't end in a sign-in,
 * refused by config/passport.ts or cancelled at the provider, the app's callback
 * page says why, rather than a bare error on this host.
 */
export const providerCallback =
  (provider: 'google' | 'linkedin') =>
  (req: Request, res: Response, next: NextFunction): void => {
    const finished = (err: unknown, user?: Express.User | false | null, info?: unknown): void => {
      if (user && !err) {
        req.user = user;
        next();
        return;
      }
      if (err) {
        logger.warn(`${provider} sign-in failed: ${err instanceof Error ? err.message : err}`);
      }
      const reason = (info as { reason?: string } | undefined)?.reason ?? 'signin_failed';
      // A redirect, but a refused sign-in (the audit entry says so)
      res.locals.auditOutcome = 'FAILED';
      res.locals.auditReason = `${provider.toUpperCase()}_SIGN_IN_FAILED: ${reason}`;
      res.redirect(`${env.FRONTEND_URL}/auth/callback#error=${encodeURIComponent(reason)}`);
    };
    passport.authenticate(provider, { session: false }, finished)(req, res, next);
  };

export const socialCallback = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const user = req.user;

    if (!user) {
      // Should be handled by passport, but safe fallback
      res.locals.auditOutcome = 'FAILED';
      res.locals.auditReason = 'AUTH_FAILED: no account from the provider';
      res.redirect(`${env.FRONTEND_URL}/login?error=auth_failed`);
      return;
    }

    // On an account with MFA nothing is signed in until the code checks out: the
    // app's callback page asks for it, and sends it to completeMfaChallenge.
    if (user.mfaEnabled) {
      const mfaToken = await startMfaChallenge(user.id);
      res.locals.auditOutcome = 'INCOMPLETE';
      res.locals.auditReason = 'MFA_REQUIRED: waiting for the second factor';
      res.redirect(`${env.FRONTEND_URL}/auth/callback#mfa_token=${encodeURIComponent(mfaToken)}`);
      return;
    }

    // Generate tokens
    const userAgent = req.headers['user-agent'] || 'Unknown';
    const ipAddress = req.ip || req.socket.remoteAddress || 'Unknown';

    const { accessToken, refreshToken, sessionId } = await authService.generateTokens(
      user,
      userAgent,
      ipAddress
    );
    runSignInChecks(user.id, req);

    // Conversion: a Google or LinkedIn sign-up (an account made in the last
    // few minutes, counted once) or sign-in (src/tracking)
    const method = /\/linkedin\//.test(req.originalUrl) ? 'linkedin' : 'google';
    const created = (user as { createdAt?: Date }).createdAt;
    if (created && Date.now() - new Date(created).getTime() < 10 * 60 * 1000) {
      void trackServerEvent(
        user.id,
        { name: 'sign_up', params: { method, role: user.role } },
        { role: user.role, dedupeKey: `sign_up:${user.id}` }
      );
    } else {
      void trackServerEvent(user.id, { name: 'login', params: { method } }, { role: user.role });
    }

    // Set httpOnly cookies (works when backend and frontend share a domain)
    setTokenCookies(res, accessToken, refreshToken, true, sessionId);

    // Also pass tokens in URL hash fragment for cross-origin BFF setups.
    // Hash fragments are never sent to servers or logged in Referer headers.
    // The frontend callback page reads the hash and calls /api/auth/migrate
    // to set first-party httpOnly cookies, then clears the hash immediately.
    const fragment = `access_token=${encodeURIComponent(accessToken)}&refresh_token=${encodeURIComponent(refreshToken)}&session_id=${encodeURIComponent(sessionId)}`;
    res.redirect(`${env.FRONTEND_URL}/auth/callback#${fragment}`);
  } catch (error) {
    next(error);
  }
};

// ===============================
// Second step of a provider sign-in
// ===============================
export const completeMfaChallenge = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { mfaToken, mfaCode } = req.body;
    const user = await finishMfaChallenge(mfaToken, mfaCode, { countsTowardsLock: true });
    const { userAgent, ipAddress } = getClientInfo(req);

    await prisma.user.update({
      where: { id: user.id },
      data: {
        lastLoginAt: new Date(),
        lastLoginIp: ipAddress,
        loginAttempts: 0,
        lockUntil: null,
      },
    });
    const account = await authService.getCurrentUser(user.id);

    const tokens = await authService.generateTokens(user, userAgent, ipAddress);
    runSignInChecks(user.id, req);
    setTokenCookies(res, tokens.accessToken, tokens.refreshToken, true, tokens.sessionId);
    void trackServerEvent(
      user.id,
      { name: 'login', params: { method: 'provider_mfa' } },
      { role: user.role }
    );

    publishEvent(KafkaTopics.USER_LOGIN, user.id, {
      userId: user.id,
      email: user.email,
      method: 'provider-mfa',
    });

    res.status(200).json({
      status: 'success',
      message: 'Signed in',
      data: {
        user: account,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        sessionId: tokens.sessionId,
      },
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// Verify Mobile (OTP)
// ===============================
export const verifyMobile = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { mobileNumber, otp } = req.body;
    await authService.verifyMobile(req.user.id, mobileNumber, otp);

    res.status(200).json({
      status: 'success',
      message: 'Mobile number verified successfully',
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// Resend Mobile OTP
// ===============================
export const resendMobileOtp = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { mobileNumber } = req.body;
    await authService.resendMobileOtp(req.user.id, mobileNumber);

    res.status(200).json({
      status: 'success',
      message: 'OTP resent successfully',
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// Resend Email Verification
// ===============================
export const resendEmailVerification = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { email } = req.body;
    if (!email) throw new AppError('Email is required', 400);
    await authService.resendEmailVerification(email);
    // Always return success to prevent email enumeration
    res.status(200).json({
      status: 'success',
      message: 'If an account exists, a verification email has been sent.',
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// Verify WhatsApp (Send OTP)
// ===============================
export const verifyWhatsapp = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { mobileNumber, whatsappNumber } = req.body;
    await authService.verifyWhatsapp(req.user.id, mobileNumber, whatsappNumber);

    res.status(200).json({
      status: 'success',
      message: 'WhatsApp verification code sent',
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// Confirm WhatsApp OTP
// ===============================
export const confirmWhatsappOtp = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { mobileNumber, otp } = req.body;
    await authService.confirmWhatsappOtp(req.user.id, mobileNumber, otp);
    res.status(200).json({ status: 'success', message: 'WhatsApp verified successfully' });
  } catch (error) {
    next(error);
  }
};

// ===============================
// Change WhatsApp Number
// ===============================
export const changeWhatsappNumber = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    await authService.changeWhatsappNumber(req.user.id, req.body);
    res
      .status(200)
      .json({ status: 'success', message: 'Verification code sent to new WhatsApp number' });
  } catch (error) {
    next(error);
  }
};

// ===============================
// Remove Separate WhatsApp Number
// ===============================
export const removeWhatsappNumber = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    await authService.removeWhatsappNumber(req.user.id);
    res.status(200).json({
      status: 'success',
      message: 'Separate WhatsApp number removed. You can re-verify using your mobile number.',
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// Account Deletion (account-deletion/)
// ===============================
/** GET /auth/me/deletion: what deleting the account does, and where a request stands. */
export const getAccountDeletion = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { deletionOverview } = await import('../account-deletion/request');
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(200).json({ status: 'success', data: await deletionOverview(req.user.id) });
  } catch (error) {
    next(error);
  }
};

/** POST /auth/me/deletion/code: a code by email, for an account with no password or two-factor. */
export const sendAccountDeletionCode = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { sendReauthEmailCode } = await import('../services/reauth.service');
    await sendReauthEmailCode(req.user.id, 'delete-account');
    res.status(200).json({ status: 'success', message: 'Code sent' });
  } catch (error) {
    next(error);
  }
};

/** POST /auth/me/deletion: ask for the account to be deleted. */
export const requestAccountDeletion = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { requestAccountDeletion: request } = await import('../account-deletion/request');
    const { deletesAt } = await request(req.user.id, req.body, req.user.sessionId);
    res.status(200).json({
      status: 'success',
      message: `Your account will be deleted on ${istDate(deletesAt)}. Sign in before then to keep it.`,
      data: { deletesAt },
    });
  } catch (error) {
    next(error);
  }
};

/** DELETE /auth/me/deletion: "Keep my account". */
export const keepAccount = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { keepAccount: keep } = await import('../account-deletion/request');
    const data = await keep(req.user.id);
    res.status(200).json({ status: 'success', message: 'Your account stays.', data });
  } catch (error) {
    next(error);
  }
};

// ===============================
// Consent Management
// ===============================
export const getConsents = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { ConsentService } = await import('../services/consent.service');
    const consents = await ConsentService.getUserConsents(req.user.id);
    res.status(200).json({ status: 'success', data: consents });
  } catch (error) {
    next(error);
  }
};

export const giveConsent = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { type, version } = req.body;
    const { ConsentService } = await import('../services/consent.service');
    const ip = req.ip || req.socket.remoteAddress;
    const consent = await ConsentService.giveConsent(req.user.id, type, version, ip);
    res.status(201).json({ status: 'success', data: consent });
  } catch (error) {
    next(error);
  }
};

export const revokeConsent = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { type } = req.params;
    const { ConsentService } = await import('../services/consent.service');
    await ConsentService.revokeConsent(
      req.user.id,
      type as import('../services/consent.service').ConsentType
    );
    res.status(200).json({ status: 'success', message: 'Consent revoked' });
  } catch (error) {
    next(error);
  }
};

// ===============================
// "Download my data" (services/account-export)
// ===============================
/** GET /auth/me/data-export/status: whether a download is being made, or ready. */
export const getDataExport = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { accountExportState } = await import('../services/account-export/requests');
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(200).json({ status: 'success', data: await accountExportState(req.user.id) });
  } catch (error) {
    next(error);
  }
};

/** POST /auth/me/data-export: ask for one (a page from before 23 Dec 2026 asks with GET). */
export const exportMyData = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { requestAccountExport } = await import('../services/account-export/requests');
    const data = await requestAccountExport(req.user.id);
    res.status(202).json({
      status: 'success',
      message:
        data.status === 'READY'
          ? 'Your data is ready: download it from your settings.'
          : 'We’re preparing your data. We’ll email you when it’s ready to download.',
      data,
    });
  } catch (error) {
    next(error);
  }
};

/** GET /auth/me/data-export/:id/file: the ZIP, for the person whose data it is. */
export const downloadDataExport = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { accountExportFile } = await import('../services/account-export/requests');
    const file = await accountExportFile(req.user.id, String(req.params.id));
    const { sendStoredFile } = await import('../utils/send-document');
    await sendStoredFile(res, file, 'attachment');
  } catch (error) {
    next(error);
  }
};

/**
 * @desc Update user profile (firstName, lastName)
 * @route PATCH /api/v1/auth/me/profile
 * @access Private
 */
export const updateProfile = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);

    const { firstName, lastName } = req.body;
    const before = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: { firstName: true, lastName: true },
    });

    const updatedUser = await prisma.user.update({
      where: { id: req.user.id },
      data: {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
      },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        avatar: true,
        isEmailVerified: true,
        isMobileVerified: true,
        mfaEnabled: true,
        createdAt: true,
        // The website keeps this answer as the signed-in account
        deletionRequestedAt: true,
      },
    });

    // A candidate's verified ID proved the old name: a different one (case,
    // spacing and punctuation aside) withdraws it, and employers stop seeing
    // "ID verified" and the Verified badge until a new ID check is approved
    let idVerificationRemoved = false;
    if (updatedUser.role === 'CANDIDATE' && before) {
      const key = (f: string | null, l: string | null) =>
        `${f ?? ''} ${l ?? ''}`
          .toLowerCase()
          .replace(/[^\p{L}\p{N}]+/gu, ' ')
          .trim();
      if (
        key(before.firstName, before.lastName) !== key(updatedUser.firstName, updatedUser.lastName)
      ) {
        const { verificationService } = await import('../services/verification.service');
        idVerificationRemoved =
          (await verificationService
            .revokeCandidateIdentity(
              updatedUser.id,
              'The name on your account changed, and your verified ID shows the old one. Verify your ID again to show "ID verified" (and, with Candidate Premium, the Verified badge).'
            )
            .catch((err) => {
              logger.error('ID verification not withdrawn after a name change', {
                userId: updatedUser.id,
                err: err instanceof Error ? err.message : err,
              });
              return 0;
            })) > 0;
      }
    }

    res.status(200).json({
      status: 'success',
      data: { user: updatedUser, idVerificationRemoved },
      message: idVerificationRemoved
        ? 'Profile updated. Your ID verification was removed because your name changed: verify your ID again.'
        : 'Profile updated successfully',
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// Firebase Custom Token (for browser RTDB auth)
// ===============================
/**
 * GET /auth/socket-ticket — a two-minute ticket that opens a Socket.IO
 * connection and nothing else (utils/socket-ticket.ts). The BFF asks for it
 * with the access cookie, so page JavaScript never holds the access token.
 */
export const getSocketTicket = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const data = issueSocketTicket({ userId: req.user.id, sessionId: req.user.sessionId ?? null });
    // A credential: never cached
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ status: 'success', data });
  } catch (error) {
    next(error);
  }
};

export const getFirebaseToken = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    if (!firebaseAuth) {
      throw new AppError('Firebase Auth is not configured', 503, 'FIREBASE_UNAVAILABLE');
    }

    const token = await firebaseAuth.createCustomToken(req.user.id);

    res.status(200).json({
      status: 'success',
      data: { token },
    });
  } catch (error) {
    next(error);
  }
};
