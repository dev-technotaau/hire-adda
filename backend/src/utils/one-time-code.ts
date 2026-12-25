import crypto from 'crypto';
import { env, getOtpLength } from '../config/env';
import logger from '../config/logger';
import { redis } from '../config/redis';
import { AppError } from '../middleware/error';
import { generateOtp, hashToken } from './crypto';
import { decryptField, encryptField, isEncrypted } from './encryption';

/**
 * One-time codes (30 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every short code the site sends (confirm an email, a phone or WhatsApp
 * number, reset or change a password, recover two-factor sign-in, claim a
 * company…) is made and checked here, and so are two-factor backup codes.
 *
 * Before this, a code was stored as its plain SHA-256. A code is 4–8 digits,
 * so that hash gave the code away at once to anyone who saw it. A code also
 * worked for any account, and for any purpose that shares its column: the
 * code sent to a new email address, in the button of that email, signed
 * whoever opened it in to the account. And wrong guesses weren't counted.
 *
 * Now a code:
 *  - is stored as an HMAC under a key derived from JWT_SECRET, so a stored
 *    value is no use without the server's secret;
 *  - works for one purpose and one subject (the account, with the address it
 *    was sent to when the code proves that address): both are in the HMAC;
 *  - stops working after CODE_TRIES wrong tries, until a new one is sent.
 *    The try is counted before the code is compared, so guesses sent all at
 *    once are counted too.
 *
 * Look the account up first, then check its code: never find an account by a
 * short code. A link's token is long and random, so its plain hash is safe to
 * look up (`isLinkToken`).
 *
 * A code that proves a phone number usually comes from Twilio Verify, which
 * makes, sends and checks it (services/phone-code.service.ts, 5 Dec 2026).
 * Then what's stored is a mark that Verify holds it, and checking it asks
 * Verify, about the number saved on the account (`sentTo`).
 */

export type CodePurpose =
  /** A new account's email. Subject: that email */
  | 'verify-email'
  /** An account's new email. Subject: the account and the new email */
  | 'change-email'
  /** An account's own number. Subject: the account and the number */
  | 'verify-mobile'
  /** An account's new number. Subject: the account and the new number */
  | 'change-mobile'
  /** Subject: the account and the number it was sent to */
  | 'verify-whatsapp'
  | 'reset-password'
  | 'change-password'
  /** Staff set a new password for someone, who tells them the code */
  | 'staff-reset-password'
  /** A super admin changes an admin's password, who tells them the code */
  | 'admin-password'
  | 'mfa-recovery'
  /** Confirming it's them before ending other sessions (reauth.service.ts) */
  | 'confirm-identity'
  /** Confirming it's them before adding or changing the mobile number (reauth.service.ts) */
  | 'confirm-identity-mobile'
  /** Confirming it's them before the account is deleted (reauth.service.ts) */
  | 'confirm-identity-deletion'
  /** Subject: the claim and the email it was sent to */
  | 'company-claim';

/** Wrong tries a code allows; then it's refused, right or not, until a new one is sent */
export const CODE_TRIES = 5;

/** The count outlives any code (a reset code can last hours); a new code clears it */
const TRIES_TTL_SECONDS = 24 * 60 * 60;

/** Marks this form of hash; a plain SHA-256, from before, has no prefix */
const PREFIX = 'c1:';
const PLAIN_HASH = /^[0-9a-f]{64}$/;

/** A key of its own, so nothing else signed with JWT_SECRET can pass for a code. */
function codeKey(): Buffer {
  return crypto.createHmac('sha256', env.JWT_SECRET).update('one-time-code:v1').digest();
}

/** The same text, compared in a time that doesn't depend on where they differ. */
function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Several parts as one subject: an account and the address its code was sent to. */
export const subjectOf = (...parts: string[]): string => JSON.stringify(parts);

/** What's stored for a code. As JSON, so no part can run into the next. */
export function hashCode(purpose: CodePurpose, subject: string, code: string): string {
  return (
    PREFIX +
    crypto
      .createHmac('sha256', codeKey())
      .update(JSON.stringify([purpose, subject, code]))
      .digest('hex')
  );
}

/** Whether this is the code behind a stored hash. Use checkCode, unless something else counts the tries. */
export function codeMatches(
  purpose: CodePurpose,
  subject: string,
  code: string,
  stored: string | null | undefined
): boolean {
  if (!stored || !code) return false;
  if (stored.startsWith(PREFIX)) return same(hashCode(purpose, subject, code), stored);
  // Sent by the release before this one: a plain hash. It still works until it
  // expires (an hour at most), so a deploy never breaks a code in an inbox.
  // None is made any more.
  return PLAIN_HASH.test(stored) && same(hashToken(code), stored);
}

/** The account or address isn't readable in the key: it can be an email or a number. */
const triesKey = (purpose: CodePurpose, subject: string) =>
  `code:tries:${purpose}:${hashToken(subject)}`;

/** A new code starts with all its tries */
async function forgetTries(purpose: CodePurpose, subject: string): Promise<void> {
  await redis.del(triesKey(purpose, subject)).catch((err: unknown) => {
    logger.error('One-time code: the tries of the last one were not cleared', {
      purpose,
      err: err instanceof Error ? err.message : err,
    });
  });
}

/** A new code for this purpose and subject, and what to store. It starts with all its tries. */
export async function issueCode(
  purpose: CodePurpose,
  subject: string
): Promise<{ code: string; hash: string }> {
  const code = generateOtp(getOtpLength());
  await forgetTries(purpose, subject);
  return { code, hash: hashCode(purpose, subject, code) };
}

// ── Codes Twilio Verify holds (5 Dec 2026) ────────────────────────────

/**
 * A code Twilio Verify made and sent (services/phone-code.service.ts). The app
 * never sees it, so only Verify can check it: what's stored is this mark,
 * bound to the purpose and the subject as a code's hash is, so it stands for
 * nothing else.
 */
const HELD_PREFIX = 'tv1:';

const heldMark = (purpose: CodePurpose, subject: string): string =>
  HELD_PREFIX +
  crypto
    .createHmac('sha256', codeKey())
    .update(JSON.stringify([purpose, subject, 'twilio-verify']))
    .digest('hex');

/** Whether what's stored stands for a code Twilio Verify holds */
export const isHeldCode = (stored: string | null | undefined): boolean =>
  !!stored?.startsWith(HELD_PREFIX);

/** What to store for a code Twilio Verify has just sent. Like a new code, it starts with all its tries. */
export async function issueHeldCode(purpose: CodePurpose, subject: string): Promise<string> {
  await forgetTries(purpose, subject);
  return heldMark(purpose, subject);
}

/** Count a try. False once they're used up. Like the send limits, it doesn't hold without Redis. */
async function takeTry(purpose: CodePurpose, subject: string): Promise<boolean> {
  const key = triesKey(purpose, subject);
  try {
    const tries = await redis.incr(key);
    if (tries === 1) await redis.expire(key, TRIES_TTL_SECONDS);
    return tries <= CODE_TRIES;
  } catch (err) {
    logger.error('One-time code: a try was not counted', {
      purpose,
      err: err instanceof Error ? err.message : err,
    });
    return true;
  }
}

/** Give a try back: the code couldn't be checked, so it wasn't a guess */
async function giveTryBack(purpose: CodePurpose, subject: string): Promise<void> {
  await redis.decr(triesKey(purpose, subject)).catch(() => undefined);
}

export interface CodeCheck {
  purpose: CodePurpose;
  subject: string;
  code: string;
  /** The stored hash (or the mark of a code Twilio Verify holds), and when it runs out */
  stored: string | null | undefined;
  expiresAt: Date | null | undefined;
  /**
   * For a code Twilio Verify holds: the number it went to, which Verify checks
   * it against. Always the one saved on the account (or its pending change),
   * never one typed in the request.
   */
  sentTo?: string | null;
}

export type CodeResult =
  | 'ok'
  /** Not the code, or none was sent */
  | 'wrong'
  | 'expired'
  /** Too many wrong tries: only a new code will do, even if this one is right */
  | 'spent'
  /** Twilio Verify couldn't be asked about the code it holds. The try isn't counted */
  | 'unavailable';

/**
 * Check a code, counting the try. Where anyone can ask (no sign-in), answer
 * every failure the same way, so nobody learns which accounts exist or have a
 * code waiting. For someone signed in, `requireCode` says which it was.
 */
export async function checkCode(check: CodeCheck): Promise<CodeResult> {
  const { purpose, subject, code, stored, expiresAt } = check;
  if (!stored || !expiresAt) return 'wrong';
  if (expiresAt.getTime() <= Date.now()) return 'expired';
  if (isHeldCode(stored)) return checkHeldCode(check);
  if (!(await takeTry(purpose, subject))) return 'spent';
  if (!codeMatches(purpose, subject, code, stored)) return 'wrong';
  // Right: the count goes with the code
  await redis.del(triesKey(purpose, subject)).catch(() => undefined);
  return 'ok';
}

/**
 * A code Twilio Verify holds. Its tries are counted here, as any code's are
 * (Verify counts its own too), and Verify says whether it's right.
 */
async function checkHeldCode({
  purpose,
  subject,
  code,
  stored,
  sentTo,
}: CodeCheck): Promise<CodeResult> {
  // Held for another purpose or subject, or no number to ask about: it isn't this code
  if (!stored || !sentTo || !same(heldMark(purpose, subject), stored)) return 'wrong';
  if (!(await takeTry(purpose, subject))) return 'spent';
  const { checkVerification } = await import('../services/twilio-verify.service');
  const result = await checkVerification(sentTo, code);
  if (result === 'unavailable') {
    await giveTryBack(purpose, subject);
    return 'unavailable';
  }
  if (result !== 'approved') return result;
  await redis.del(triesKey(purpose, subject)).catch(() => undefined);
  return 'ok';
}

/** Refuse anything but the right code, saying why. Only for someone signed in. */
export async function requireCode(check: CodeCheck): Promise<void> {
  const result = await checkCode(check);
  if (result === 'ok') return;
  if (result === 'unavailable') {
    // 400, not 503: the website reads a 503 as the site being down for maintenance
    throw new AppError(
      'We couldn’t check the code just now. Try again in a minute.',
      400,
      'CODE_CHECK_UNAVAILABLE'
    );
  }
  if (result === 'spent') {
    throw new AppError(
      'Too many wrong codes, so this one no longer works. Send a new one.',
      400,
      'CODE_TRIES_USED'
    );
  }
  if (result === 'expired') {
    throw new AppError('This code has expired. Send a new one.', 400, 'CODE_EXPIRED');
  }
  throw new AppError('That code isn’t right. Check it and try again.', 400, 'CODE_WRONG');
}

/** A link's token (generateSecureToken), not a short code: safe to look up by its plain hash. */
export const isLinkToken = (value: string): boolean => /^[0-9a-f]{64}$/i.test(value);

// ── Two-factor backup codes ───────────────────────────────────────────

/** "abcd-1234", "ABCD 1234" and "ABCD1234" are the same code. */
const plainBackupCode = (code: string) => code.replace(/[^0-9a-z]/gi, '').toUpperCase();

/**
 * What's stored for a backup code: its hash, encrypted with the field key. It
 * has only 32 random bits, so its hash alone could be cracked. The field key
 * (not JWT_SECRET) because these last for years, and that key can be replaced
 * without losing what it encrypted (npm run reencrypt).
 */
export const sealBackupCode = (code: string): string =>
  encryptField(hashToken(plainBackupCode(code)));

/**
 * Whether this is the backup code behind a stored value. Codes saved before
 * 30 Nov 2026 were hashed with their dash but checked without it, so none of
 * them ever worked: both ways count now, so they do.
 */
export function backupCodeMatches(input: string, stored: string): boolean {
  const code = plainBackupCode(input);
  if (code.length !== 8) return false;
  let hash: string;
  try {
    hash = decryptField(stored);
  } catch {
    return false;
  }
  const dashed = `${code.slice(0, 4)}-${code.slice(4)}`;
  // Both are compared either way, so the time doesn't say which one it was
  const matchesPlain = same(hashToken(code), hash);
  const matchesDashed = same(hashToken(dashed), hash);
  return matchesPlain || matchesDashed;
}

/** The same codes, with any plain hash from before 30 Nov 2026 encrypted. */
export const sealedBackupCodes = (stored: string[]): string[] =>
  stored.map((value) => (isEncrypted(value) ? value : encryptField(value)));
