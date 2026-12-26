import type { Request, Response, NextFunction } from 'express';
import { auth } from '../config/firebase';
import prisma from '../config/prisma';
import { AppError } from '../middleware/error';
import { generateTokens, getCurrentUser } from '../services/auth.service';
import { startMfaChallenge } from '../services/mfa-challenge.service';
import { takeOverUnconfirmed } from '../services/unconfirmed-account';

import {} from '../kafka/producer';
import { publishEvent } from '../kafka/producer';
import { KafkaTopics } from '../kafka/topics';
import { trackServerEvent } from '../tracking/ingest';
import { setTokenCookies } from '../utils/cookie-helpers';
import { runSignInChecks } from '../utils/sign-in-checks';
import { providerName } from '../utils/person-name';
import logger from '../config/logger';
import { Role } from '@prisma/client';

const getClientInfo = (req: Request) => ({
  userAgent: req.headers['user-agent'],
  ipAddress: req.ip || req.socket.remoteAddress,
});

/** A Firebase sign-in's provider, as people know it */
const PROVIDERS: Record<string, string> = {
  'google.com': 'Google',
  'linkedin.com': 'LinkedIn',
  'apple.com': 'Apple',
  'microsoft.com': 'Microsoft',
  'facebook.com': 'Facebook',
};

/**
 * POST /api/v1/auth/firebase-login
 * Accepts a Firebase ID token, verifies it, finds or creates the user, and returns JWT tokens.
 * An account with MFA gets `requireMfa` and a token for POST /auth/mfa/challenge instead.
 */
export const firebaseLogin = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { idToken, role } = req.body;

    if (!idToken) {
      throw new AppError('Firebase ID token is required', 400);
    }

    if (!auth) {
      throw new AppError('Firebase Auth is not configured', 503);
    }

    // Verify the Firebase ID token
    let decodedToken;
    try {
      decodedToken = await auth.verifyIdToken(idToken);
    } catch {
      throw new AppError('Invalid or expired sign-in token', 401, 'INVALID_FIREBASE_TOKEN');
    }

    if (!decodedToken.email) {
      throw new AppError('Firebase account must have an email address', 400);
    }

    // Anyone can put any address on a Firebase account they create, so an address
    // Firebase hasn't verified says nothing about who this is.
    if (!decodedToken.email_verified) {
      throw new AppError(
        'Verify your email address with your sign-in provider first.',
        403,
        'PROVIDER_EMAIL_NOT_VERIFIED'
      );
    }

    const email = decodedToken.email.toLowerCase();
    const { userAgent, ipAddress } = getClientInfo(req);

    // Find existing user or create a new one
    let user = await prisma.user.findUnique({ where: { email } });

    let isNewUser = false;

    if (!user) {
      // Create new user from Firebase profile
      const userRole = role === 'EMPLOYER' ? Role.EMPLOYER : Role.CANDIDATE;
      const [firstName, ...others] = (decodedToken.name ?? '').trim().split(/\s+/);

      user = await prisma.user.create({
        data: {
          email,
          firstName: providerName(firstName),
          lastName: providerName(others.join(' ')),
          avatar: decodedToken.picture || null,
          role: userRole,
          isEmailVerified: true,
          googleId: decodedToken.uid,
        },
      });

      isNewUser = true;
      logger.info(`New user created via Firebase Auth: ${user.email}`);

      publishEvent(KafkaTopics.USER_REGISTERED, user.id, {
        userId: user.id,
        email: user.email,
        role: user.role,
        method: 'firebase',
      });
      void trackServerEvent(
        user.id,
        { name: 'sign_up', params: { method: 'firebase', role: user.role } },
        { role: user.role, dedupeKey: `sign_up:${user.id}` }
      );
    } else {
      if (!user.isActive || user.isSuspended) {
        throw new AppError('Account is suspended or inactive', 403, 'ACCOUNT_SUSPENDED');
      }

      // On an account with MFA nothing is signed in, or changed, until the code checks out.
      if (user.mfaEnabled) {
        const mfaToken = await startMfaChallenge(user.id);
        res.locals.auditOutcome = 'INCOMPLETE';
        res.locals.auditReason = 'MFA_REQUIRED: waiting for the second factor';
        res.status(200).json({
          status: 'success',
          message: 'MFA required',
          data: {
            requireMfa: true,
            mfaToken,
            user: {
              id: user.id,
              email: user.email,
              role: user.role,
              firstName: user.firstName,
              lastName: user.lastName,
            },
          },
        });
        return;
      }

      // Firebase vouched for the address, so an account that never confirmed it
      // is its owner's now, without the password it was made with
      if (!user.isEmailVerified) {
        user = await takeOverUnconfirmed(user, {
          provider: PROVIDERS[decodedToken.firebase?.sign_in_provider ?? ''] ?? null,
        });
      }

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

      publishEvent(KafkaTopics.USER_LOGIN, user.id, {
        userId: user.id,
        email: user.email,
        method: 'firebase',
      });
      void trackServerEvent(
        user.id,
        { name: 'login', params: { method: 'firebase' } },
        { role: user.role }
      );
    }

    // The same details as GET /auth/me: the app keeps this as the signed-in user.
    const account = await getCurrentUser(user.id);

    // Generate JWT tokens (session created inside generateTokens)
    const tokens = await generateTokens(user, userAgent, ipAddress);
    // A new account's first device is remembered, not announced
    runSignInChecks(user.id, req);

    // Set httpOnly cookies
    setTokenCookies(res, tokens.accessToken, tokens.refreshToken, true, tokens.sessionId);

    res.status(200).json({
      status: 'success',
      message: isNewUser ? 'Account created and logged in via Firebase' : 'Logged in via Firebase',
      data: {
        user: account,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        sessionId: tokens.sessionId,
        isNewUser,
      },
    });
  } catch (error) {
    next(error);
  }
};
