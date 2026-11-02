import crypto from 'node:crypto';
import type { User } from '@prisma/client';
import prisma from '../config/prisma';
import redis from '../config/redis';
import { AppError } from '../middleware/error';
import { countFailedMfaCode } from './auth.service';
import { verifyMfaToken } from './mfa.service';

/**
 * The second step of a sign-in that doesn't start with a password
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A passkey, Google, LinkedIn or Firebase can say who someone is, but on an account
 * with MFA nothing is signed in until the code checks out. The first step gets a
 * one-time token naming the account, and the second sends it back with the code.
 */

const CHALLENGE_TTL_S = 300; // 5 minutes
/** Wrong codes allowed on one token before the first step must be redone. */
const MAX_ATTEMPTS = 5;

const challengeKey = (token: string) => `mfa-challenge:${token}`;
const attemptsKey = (token: string) => `mfa-challenge:attempts:${token}`;

const expired = () =>
  new AppError('This sign-in has expired. Please sign in again.', 401, 'MFA_SESSION_EXPIRED');

/** The token for the account's second step. Nothing is signed in yet. */
export async function startMfaChallenge(userId: string): Promise<string> {
  const token = crypto.randomBytes(32).toString('base64url');
  await redis.set(challengeKey(token), userId, 'EX', CHALLENGE_TTL_S);
  return token;
}

/**
 * The account whose token this is, once its code checks out; the caller signs it in.
 *
 * `countsTowardsLock`: wrong codes count towards the account's lock, and a locked
 * account is refused, as with a password. Not for a passkey: it can't be guessed, and
 * an account locked by someone else's wrong passwords must still open with it.
 */
export async function finishMfaChallenge(
  token: string,
  code: string,
  { countsTowardsLock }: { countsTowardsLock: boolean }
): Promise<User> {
  const userId = await redis.get(challengeKey(token));
  if (!userId) throw expired();

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  if (!user.isActive || user.isSuspended) {
    throw new AppError('Account is suspended or inactive', 403, 'ACCOUNT_SUSPENDED');
  }
  if (countsTowardsLock && user.lockUntil && user.lockUntil > new Date()) {
    const minutesLeft = Math.ceil((user.lockUntil.getTime() - Date.now()) / 60000);
    throw new AppError(`Account is locked. Try again in ${minutesLeft} minutes.`, 423);
  }

  if (!(await verifyMfaToken(user.id, code))) {
    const attempts = await redis.incr(attemptsKey(token));
    if (attempts === 1) await redis.expire(attemptsKey(token), CHALLENGE_TTL_S);
    if (attempts >= MAX_ATTEMPTS) await redis.del(challengeKey(token), attemptsKey(token));
    if (countsTowardsLock) await countFailedMfaCode(user);
    throw new AppError('Invalid MFA code', 401, 'INVALID_MFA');
  }

  // One sign-in per token, even if the same code arrives twice at once.
  if ((await redis.del(challengeKey(token))) !== 1) throw expired();
  await redis.del(attemptsKey(token));
  return user;
}
