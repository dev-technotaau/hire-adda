import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { webauthnService } from '../services/webauthn.service';
import { generateTokens } from '../services/auth.service';
import { verifyMfaToken } from '../services/mfa.service';

import { AppError } from '../middleware/error';
import {} from '../kafka/producer';
import { publishEvent } from '../kafka/producer';
import { KafkaTopics } from '../kafka/topics';
import { trackEvent, getClientId } from '../services/analytics.service';
import { setTokenCookies } from '../utils/cookie-helpers';
import { runSignInChecks } from '../utils/sign-in-checks';
import prisma from '../config/prisma';
import redis from '../config/redis';

/**
 * Stable session ID for registration challenge matching: the signed-in user.
 * req.id is a per-request UUID and MUST NOT be used here — the challenge stored
 * during the "options" request must be retrievable during the "verify" request.
 * (Sign-in challenges are keyed by their own value; see webauthn.service.)
 */
function getSessionId(req: Request): string {
  const user = (req as any).user;
  if (user?.id) return user.id;
  return req.ip || 'unknown';
}

const MFA_PENDING_TTL = 300; // 5 minutes
/** Wrong codes allowed on one passkey sign-in before the passkey step must be redone. */
const MFA_MAX_ATTEMPTS = 5;

/**
 * Passkey sign-in on an account with MFA takes two calls. The first verifies
 * the passkey and returns a one-time token naming that user; the second sends
 * it back with the code. (Keying this by IP linked everyone together: every
 * request reaches the backend from the same internal address.)
 */
function mfaPendingKey(mfaToken: string): string {
  return `webauthn:mfa-pending:${mfaToken}`;
}

function mfaAttemptsKey(mfaToken: string): string {
  return `webauthn:mfa-attempts:${mfaToken}`;
}

/**
 * POST /api/v1/webauthn/register/options
 * Generate registration options for the authenticated user.
 */
export const getRegistrationOptions = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const user = (req as any).user;
    const options = await webauthnService.generateRegistrationOptions(
      user.id,
      user.email,
      getSessionId(req)
    );

    res.status(200).json({
      status: 'success',
      data: options,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/webauthn/register/verify
 * Verify and store a registration credential.
 */
export const verifyRegistration = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const user = (req as any).user;
    const { credential, friendlyName } = req.body;

    const result = await webauthnService.verifyRegistration(
      user.id,
      credential,
      getSessionId(req),
      friendlyName
    );

    res.status(201).json({
      status: 'success',
      message: 'Passkey registered successfully',
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/webauthn/login/options
 * Generate authentication options (public — discoverable credentials).
 */
export const getAuthenticationOptions = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    let userId: string | undefined;

    if (req.body?.email) {
      const user = await prisma.user.findUnique({
        where: { email: req.body.email },
        select: { id: true },
      });
      userId = user?.id;
    }

    const options = await webauthnService.generateAuthenticationOptions(userId);

    res.status(200).json({
      status: 'success',
      data: options,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/webauthn/login/verify
 * Verify authentication and return JWT tokens.
 *
 * Supports two flows:
 * 1. Direct login: credential + optional mfaCode → verify WebAuthn + MFA → tokens
 * 2. MFA continuation: mfaToken + mfaCode after a "requireMfa" response. The
 *    token names the user whose passkey the first call verified, so WebAuthn
 *    isn't re-verified (its challenge was already used up).
 */
export const verifyAuthentication = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { credential, mfaCode, mfaToken } = req.body;

    let user;

    // Second call in the passkey + MFA flow
    if (mfaToken) {
      const pendingUserId = await redis.get(mfaPendingKey(mfaToken));
      if (!pendingUserId) {
        throw new AppError(
          'Your passkey sign-in expired. Sign in with your passkey again.',
          401,
          'MFA_SESSION_EXPIRED'
        );
      }
      const pendingUser = await prisma.user.findUnique({ where: { id: pendingUserId } });
      if (!pendingUser) {
        throw new AppError('User not found', 404, 'USER_NOT_FOUND');
      }
      if (!pendingUser.isActive || pendingUser.isSuspended) {
        throw new AppError('Account is suspended or inactive', 403, 'ACCOUNT_SUSPENDED');
      }
      if (!(await verifyMfaToken(pendingUser.id, mfaCode))) {
        const attempts = await redis.incr(mfaAttemptsKey(mfaToken));
        if (attempts === 1) await redis.expire(mfaAttemptsKey(mfaToken), MFA_PENDING_TTL);
        if (attempts >= MFA_MAX_ATTEMPTS) {
          await redis.del(mfaPendingKey(mfaToken), mfaAttemptsKey(mfaToken));
        }
        throw new AppError('Invalid MFA code', 401, 'INVALID_MFA');
      }
      // One sign-in per token, even if the same code arrives twice at once.
      if ((await redis.del(mfaPendingKey(mfaToken))) !== 1) {
        throw new AppError(
          'Your passkey sign-in expired. Sign in with your passkey again.',
          401,
          'MFA_SESSION_EXPIRED'
        );
      }
      await redis.del(mfaAttemptsKey(mfaToken));
      user = pendingUser;
    }

    // Otherwise verify the passkey itself
    if (!user) {
      const { verified, user: webauthnUser } =
        await webauthnService.verifyAuthentication(credential);

      if (!verified || !webauthnUser) {
        throw new AppError('Authentication failed', 401, 'WEBAUTHN_AUTH_FAILED');
      }

      if (!webauthnUser.isActive || webauthnUser.isSuspended) {
        throw new AppError('Account is suspended or inactive', 403, 'ACCOUNT_SUSPENDED');
      }

      // Check if user has MFA enabled — passkeys don't bypass TOTP
      const mfaUser = await prisma.user.findUnique({
        where: { id: webauthnUser.id },
        select: { mfaEnabled: true },
      });

      if (mfaUser?.mfaEnabled) {
        if (!mfaCode) {
          // The second call sends this back with the code, skipping WebAuthn
          const pendingToken = crypto.randomBytes(32).toString('base64url');
          await redis.set(mfaPendingKey(pendingToken), webauthnUser.id, 'EX', MFA_PENDING_TTL);

          res.status(200).json({
            status: 'success',
            message: 'MFA required',
            data: {
              requireMfa: true,
              mfaToken: pendingToken,
              user: {
                id: webauthnUser.id,
                email: webauthnUser.email,
                role: webauthnUser.role,
                firstName: webauthnUser.firstName,
                lastName: webauthnUser.lastName,
              },
            },
          });
          return;
        }
        // MFA code provided on first call — verify immediately
        const isMfaValid = await verifyMfaToken(webauthnUser.id, mfaCode);
        if (!isMfaValid) {
          throw new AppError('Invalid MFA code', 401, 'INVALID_MFA');
        }
      }

      user = webauthnUser;
    }

    const userAgent = req.headers['user-agent'];
    const ipAddress = req.ip || req.socket.remoteAddress;

    // Update last login
    await prisma.user.update({
      where: { id: user.id },
      data: {
        lastLoginAt: new Date(),
        lastLoginIp: ipAddress,
        loginAttempts: 0,
        lockUntil: null,
      },
    });

    const tokens = await generateTokens(user, userAgent, ipAddress);
    runSignInChecks(user.id, req);

    // Set httpOnly cookies (session already created inside generateTokens)
    setTokenCookies(res, tokens.accessToken, tokens.refreshToken, true, tokens.sessionId);

    publishEvent(KafkaTopics.USER_LOGIN, user.id, {
      userId: user.id,
      email: user.email,
      method: 'webauthn',
    });
    trackEvent(getClientId(user.id), { name: 'login', params: { method: 'webauthn' } }).catch(
      () => {}
    );

    res.status(200).json({
      status: 'success',
      message: 'Logged in with passkey',
      data: {
        user: {
          id: user.id,
          email: user.email,
          role: user.role,
          firstName: user.firstName,
          lastName: user.lastName,
        },
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        sessionId: tokens.sessionId,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/webauthn/credentials
 * List the authenticated user's passkeys.
 */
export const listCredentials = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const user = (req as any).user;
    const credentials = await webauthnService.listCredentials(user.id);

    res.status(200).json({
      status: 'success',
      data: credentials,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/v1/webauthn/credentials/:id
 * Remove a passkey.
 */
export const deleteCredential = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const user = (req as any).user;
    const credentialId = req.params.id as string;

    await webauthnService.deleteCredential(user.id, credentialId);

    res.status(200).json({
      status: 'success',
      message: 'Passkey removed successfully',
    });
  } catch (error) {
    next(error);
  }
};
