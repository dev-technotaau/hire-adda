import { verifyPassword } from '../utils/password';
import prisma from '../config/prisma';
import redis from '../config/redis';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { codeMatches, issueCode, type CodePurpose } from '../utils/one-time-code';
import { verifyMfaToken } from './mfa.service';
import { emailQueue } from '../jobs/email.queue';
import {
  accountDeletionReauthCode,
  mobileNumberReauthCode,
  sessionReauthCode,
} from '../templates/email/security';
import type { EmailTemplate } from '../types/notification-templates';

/**
 * Confirming it's really the account owner before ending their other
 * sessions, so someone who has taken over one session can't lock the owner
 * out (OWASP ASVS 4.0.3, 3.3.4): with the password or a two-factor code. An
 * account with neither (signed up with Google, no two-factor) gets a code by
 * email instead.
 *
 * The same proof guards adding or changing the mobile number (2 Dec 2026): a
 * verified number can reset the password by text, so whoever adds one must
 * prove they own the account, as here. And deleting the account (23 Dec 2026).
 */
export type ReauthMethod = 'password' | 'mfa' | 'email';

/**
 * What the proof is for. Each has its own emailed code, so a code sent to sign
 * out other devices can't add a mobile number (or the other way round), and
 * its own email saying what the code does.
 */
export type ReauthPurpose = 'sessions' | 'mobile-number' | 'delete-account';

const PURPOSES: Record<
  ReauthPurpose,
  { code: CodePurpose; keyPart: string; email: (otp: string) => EmailTemplate }
> = {
  // The keys and code purpose the sessions flow has always used
  sessions: { code: 'confirm-identity', keyPart: '', email: sessionReauthCode },
  'mobile-number': {
    code: 'confirm-identity-mobile',
    keyPart: 'mobile:',
    email: mobileNumberReauthCode,
  },
  'delete-account': {
    code: 'confirm-identity-deletion',
    keyPart: 'deletion:',
    email: accountDeletionReauthCode,
  },
};

export interface ReauthProof {
  password?: string;
  mfaCode?: string;
  emailCode?: string;
}

const MAX_FAILURES = 5;
const LOCK_SECONDS = 15 * 60;
const EMAIL_CODE_TTL_SECONDS = 10 * 60;
const EMAIL_CODE_COOLDOWN_SECONDS = 60;
// One count of wrong tries for every purpose: five in 15 minutes lock them all
const failuresKey = (userId: string) => `reauth:failures:${userId}`;
const emailCodeKey = (userId: string, purpose: ReauthPurpose) =>
  `reauth:email-code:${PURPOSES[purpose].keyPart}${userId}`;
const emailSentKey = (userId: string, purpose: ReauthPurpose) =>
  `reauth:email-sent:${PURPOSES[purpose].keyPart}${userId}`;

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
export async function sendReauthEmailCode(
  userId: string,
  purpose: ReauthPurpose = 'sessions'
): Promise<void> {
  const user = await accountOf(userId);
  if (!methodsOf(user).includes('email')) {
    throw new AppError(
      'Confirm with your password or a two-factor code instead.',
      400,
      'REAUTH_METHOD_UNAVAILABLE'
    );
  }
  const fresh = await redis.set(
    emailSentKey(userId, purpose),
    '1',
    'EX',
    EMAIL_CODE_COOLDOWN_SECONDS,
    'NX'
  );
  if (!fresh) {
    throw new AppError(
      'A code was just sent. Please wait a minute before asking for another.',
      429,
      'REAUTH_CODE_COOLDOWN'
    );
  }

  const { code, hash } = await issueCode(PURPOSES[purpose].code, userId);
  await redis.set(emailCodeKey(userId, purpose), hash, 'EX', EMAIL_CODE_TTL_SECONDS);
  const email = PURPOSES[purpose].email(code);
  await emailQueue.add('send-email', {
    to: user.email,
    subject: email.subject,
    html: email.html,
    text: email.text,
  });
}

/**
 * Check the proof, and throw unless it's right. Five wrong tries in 15
 * minutes lock it until that window has passed.
 */
export async function verifyReauth(
  userId: string,
  proof: ReauthProof,
  purpose: ReauthPurpose = 'sessions'
): Promise<void> {
  const failures = Number(await redis.get(failuresKey(userId)).catch(() => null)) || 0;
  if (failures >= MAX_FAILURES) {
    throw new AppError('Too many attempts. Please try again in 15 minutes.', 429, 'REAUTH_LOCKED');
  }

  const user = await accountOf(userId);
  const methods = methodsOf(user);
  let confirmed = false;
  if (proof.password && user.password && methods.includes('password')) {
    confirmed = await verifyPassword(proof.password, user.password);
  } else if (proof.mfaCode && methods.includes('mfa')) {
    confirmed = await verifyMfaToken(userId, proof.mfaCode.trim());
  } else if (proof.emailCode && methods.includes('email')) {
    const stored = await redis.get(emailCodeKey(userId, purpose)).catch(() => null);
    // Wrong tries are counted below, with the password's and two-factor code's
    confirmed = codeMatches(PURPOSES[purpose].code, userId, proof.emailCode.trim(), stored);
    if (confirmed) redis.del(emailCodeKey(userId, purpose)).catch(() => {});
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
