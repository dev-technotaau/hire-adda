import type { Request, Response, NextFunction } from 'express';
import type { DecodedToken } from '../utils/jwt';
import { verifyAccessToken } from '../utils/jwt';
import { AppError } from './error';
import prisma from '../config/prisma';
import logger from '../config/logger';
import redis from '../config/redis';
import { COOKIE_NAMES } from '../utils/cookie-helpers';
import { sessionService } from '../services/session.service';
import { extendOnlineTTL } from '../utils/online-users';

/**
 * Extract access token from Authorization header or httpOnly cookie.
 * Header takes precedence for backward compatibility.
 */
export function extractAccessToken(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.split(' ')[1];
  }
  return req.cookies?.[COOKIE_NAMES.ACCESS_TOKEN];
}

// Express type extension moved to src/types/express/index.d.ts

/**
 * Protect routes - require valid JWT access token
 */
export const protect = async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
  try {
    // Get token from header or httpOnly cookie
    const token = extractAccessToken(req);

    if (!token) {
      throw new AppError('Not authorized. Please log in.', 401);
    }

    // Verify token
    let decoded: DecodedToken;
    try {
      decoded = verifyAccessToken(token);
    } catch {
      throw new AppError('Invalid or expired token. Please log in again.', 401);
    }

    // Validate session is still active (skip for old tokens without sessionId)
    if (decoded.sessionId) {
      const sessionActive = await sessionService.isSessionActive(decoded.sessionId);
      if (!sessionActive) {
        throw new AppError(
          'Session has been revoked. Please log in again.',
          401,
          'SESSION_REVOKED'
        );
      }
    }

    // Check if user still exists
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      select: {
        id: true,
        email: true,
        role: true,
        // Who wrote a ticket reply, note or enquiry email is named from these
        // (controllers fall back to the email without them: until 11 Nov 2026
        // every reply was signed with the sender's email)
        firstName: true,
        lastName: true,
        isEmailVerified: true,
        isActive: true,
        isSuspended: true,
        mfaEnabled: true,
      },
    });

    if (!user) {
      throw new AppError('User no longer exists.', 401, 'USER_NOT_FOUND');
    }

    // Check if account is active and not suspended
    if (!user.isActive) {
      throw new AppError(
        'Your account has been deactivated. Please contact support.',
        403,
        'ACCOUNT_DEACTIVATED'
      );
    }

    if (user.isSuspended) {
      throw new AppError(
        'Your account has been suspended. Please contact support.',
        403,
        'ACCOUNT_SUSPENDED'
      );
    }

    // Session time limits (in all, and unused) are enforced per session when
    // the access token is refreshed: see authService.refreshTokens. (An
    // account-wide check here never fired: a refresh resets lastActiveAt
    // before any request reaches it.)

    // Attach user to request
    req.user = {
      id: user.id,
      email: user.email,
      role: user.role,
      firstName: user.firstName,
      lastName: user.lastName,
      isEmailVerified: user.isEmailVerified,
      mfaEnabled: user.mfaEnabled,
      sessionId: decoded.sessionId,
    };

    // Debounced lastActiveAt update (every 5 min via Redis)
    try {
      const cacheKey = `last_active:${user.id}`;
      let shouldUpdate = true;
      if (redis) {
        const cached = await redis.get(cacheKey);
        if (cached) shouldUpdate = false;
        else await redis.set(cacheKey, '1', 'EX', 300);
      }
      if (shouldUpdate) {
        prisma.user
          .update({
            where: { id: user.id },
            data: { lastActiveAt: new Date() },
          })
          .catch(() => {});
      }
      // Extend online presence TTL (reuse debounce — only on fresh updates)
      extendOnlineTTL(user.id).catch(() => {});

      // The session's own last use, which its unused-time limit is measured
      // from: debounced the same way, per session.
      if (decoded.sessionId) {
        const seen = await redis.set(`last_seen:${decoded.sessionId}`, '1', 'EX', 300, 'NX');
        if (seen) void sessionService.updateLastSeen(decoded.sessionId);
      }
    } catch (error) {
      logger.debug('Last-active update failed:', (error as Error).message);
    }

    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Optional authentication - attach user if token present, continue otherwise
 */
export const optionalAuth = async (
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const token = extractAccessToken(req);

    if (!token) {
      return next();
    }

    try {
      const decoded = verifyAccessToken(token);

      // A session that has ended (signed out, revoked, expired) is signed out here too.
      if (decoded.sessionId && !(await sessionService.isSessionActive(decoded.sessionId))) {
        return next();
      }

      const user = await prisma.user.findUnique({
        where: { id: decoded.userId },
        select: {
          id: true,
          email: true,
          role: true,
          firstName: true,
          lastName: true,
          isEmailVerified: true,
        },
      });

      if (user) {
        req.user = {
          id: user.id,
          email: user.email,
          role: user.role,
          firstName: user.firstName,
          lastName: user.lastName,
          isEmailVerified: user.isEmailVerified,
        };
      }
    } catch {
      // Token invalid, continue without user
      logger.debug('Optional auth: invalid token, continuing without user');
    }

    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Require email verification - must be used after protect middleware
 */
export const requireEmailVerified = (req: Request, _res: Response, next: NextFunction): void => {
  if (!req.user) {
    return next(new AppError('Not authorized. Please log in.', 401));
  }

  if (!req.user.isEmailVerified) {
    return next(new AppError('Please verify your email address to access this resource.', 403));
  }

  next();
};

// restrictTo has been consolidated into middleware/rbac.ts (uses Prisma Role enum for type safety)
