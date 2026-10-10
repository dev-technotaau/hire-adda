import bcrypt from 'bcryptjs';
import prisma from '../config/prisma';
import redis from '../config/redis';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { compareTokens, generateOtp, hashToken } from '../utils/crypto';
import { verifyMfaToken } from './mfa.service';
import { emailQueue } from '../jobs/email.queue';
import { sessionReauthCode } from '../templates/email/security';

/**
 * Confirming it's really the account owner before ending their other
 * sessions, so someone who has taken over one session can't lock the owner
 * out (OWASP ASVS 4.0.3, 3.3.4): with the password or a two-factor code. An
 * account with neither (signed up with Google, no two-factor) gets a code by
 * email instead.
 */

export type ReauthMethod = 'password' | 'mfa' | 'email';

export interface ReauthProof {
  password?: string;
  mfaCode?: string;
  emailCode?: string;
}

const MAX_FAILURES = 5;
const LOCK_SECONDS = 15 * 60;
const EMAIL_CODE_TTL_SECONDS = 10 * 60;
const EMAIL_CODE_COOLDOWN_SECONDS = 60;
const failuresKey = (userId: string) => `reauth:failures:${userId}`;
const emailCodeKey = (userId: string) => `reauth:email-code:${userId}`;
const emailSentKey = (userId: string) => `reauth:email-sent:${userId}`;

async function accountOf(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, password: true, mfaEnabled: true },
  });
  if (!user) throw new AppError('User not found', 404);
  return user;
}

function methodsOf(user: { password: string | null; mfaEnabled: boolean }): ReauthMethod[] {
  const methods: ReauthMethod[] = [];
  if (user.password) methods.push('password');
  if (user.mfaEnabled) methods.push('mfa');
  return methods.length > 0 ? methods : ['email'];
}

/** The ways this account can confirm it's them. */
export async function reauthMethods(userId: string): Promise<ReauthMethod[]> {
  return methodsOf(await accountOf(userId));
}

/** Email a one-time code to an account with no password and no two-factor. */
export async function sendReauthEmailCode(userId: string): Promise<void> {
  const user = await accountOf(userId);
  if (!methodsOf(user).includes('email')) {
    throw new AppError(
      'Confirm with your password or a two-factor code instead.',
      400,
      'REAUTH_METHOD_UNAVAILABLE'
    );
  }
  const fresh = await redis.set(emailSentKey(userId), '1', 'EX', EMAIL_CODE_COOLDOWN_SECONDS, 'NX');
  if (!fresh) {
    throw new AppError(
      'A code was just sent. Please wait a minute before asking for another.',
      429,
      'REAUTH_CODE_COOLDOWN'
    );
  }

  const code = generateOtp();
  await redis.set(emailCodeKey(userId), hashToken(code), 'EX', EMAIL_CODE_TTL_SECONDS);
  const email = sessionReauthCode(code);
  await emailQueue.add('send-email', {
    to: user.email,
    subject: email.subject,
    html: email.html,
    text: email.text,
  });
}

function matchesStoredCode(code: string, stored: string | null): boolean {
  if (!stored) return false;
  try {
    return compareTokens(code, stored);
  } catch {
    return false;
  }
}

/**
 * Check the proof, and throw unless it's right. Five wrong tries in 15
 * minutes lock it until that window has passed.
 */
export async function verifyReauth(userId: string, proof: ReauthProof): Promise<void> {
  const failures = Number(await redis.get(failuresKey(userId)).catch(() => null)) || 0;
  if (failures >= MAX_FAILURES) {
    throw new AppError('Too many attempts. Please try again in 15 minutes.', 429, 'REAUTH_LOCKED');
  }

  const user = await accountOf(userId);
  const methods = methodsOf(user);
  let confirmed = false;
  if (proof.password && user.password && methods.includes('password')) {
    confirmed = await bcrypt.compare(proof.password, user.password);
  } else if (proof.mfaCode && methods.includes('mfa')) {
    confirmed = await verifyMfaToken(userId, proof.mfaCode.trim());
  } else if (proof.emailCode && methods.includes('email')) {
    const stored = await redis.get(emailCodeKey(userId)).catch(() => null);
    confirmed = matchesStoredCode(proof.emailCode.trim(), stored);
    if (confirmed) redis.del(emailCodeKey(userId)).catch(() => {});
  }

  if (!confirmed) {
    await redis
      .multi()
      .incr(failuresKey(userId))
      .expire(failuresKey(userId), LOCK_SECONDS)
      .exec()
      .catch(() => {});
    logger.warn('Re-authentication failed', { userId });
    throw new AppError(
      proof.password ? 'That password is incorrect.' : 'That code is incorrect or has expired.',
      400,
      'REAUTH_FAILED'
    );
  }
  redis.del(failuresKey(userId)).catch(() => {});
}
