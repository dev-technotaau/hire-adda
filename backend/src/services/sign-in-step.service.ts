import crypto from 'crypto';
import { env } from '../config/env';
import { AppError } from '../middleware/error';

/**
 * A sign-in waiting for a code (6 Dec 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * When the password is right but the account's email isn't confirmed yet, or
 * the mobile number it signs in with isn't verified yet, the sign-in sends a
 * code and waits for it (services/auth.service.ts, `login`). The next request
 * brings the code, with the password again.
 *
 * Turnstile was solved for this sign-in already, and a Turnstile token works
 * only once, so the answer that asks for the code carries this token instead:
 * the account's id and a time 15 minutes on, signed with a key of its own
 * derived from JWT_SECRET. A request that brings it skips Turnstile (the
 * login route), and `login` refuses it unless it's good and names the very
 * account the request names, before the password is even looked at. So it
 * stands in for the CAPTCHA of one sign-in, never for its password.
 */

/** How long a sign-in may wait for its code (a code itself lasts 10 minutes) */
export const SIGN_IN_STEP_TTL_MS = 15 * 60 * 1000;

/** Longer than any token this makes: anything longer isn't one */
const MAX_TOKEN_LENGTH = 512;

/** A key of its own, so nothing else signed with JWT_SECRET passes for a token */
function stepKey(): Buffer {
  return crypto.createHmac('sha256', env.JWT_SECRET).update('sign-in-step:v1').digest();
}

const sign = (body: string): string =>
  crypto.createHmac('sha256', stepKey()).update(body).digest('base64url');

/** The same text, compared in a time that doesn't depend on where they differ */
function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** The token for an account's sign-in that now waits for a code */
export function signInStepToken(userId: string, now: number = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ u: userId, e: now + SIGN_IN_STEP_TTL_MS })).toString(
    'base64url'
  );
  return `${body}.${sign(body)}`;
}

/** The account a token was given for, while it's good. Null for anything else */
export function signInStepAccount(token: unknown, now: number = Date.now()): string | null {
  if (typeof token !== 'string' || !token || token.length > MAX_TOKEN_LENGTH) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, signature] = parts;
  if (!body || !signature || !same(signature, sign(body))) return null;
  try {
    const { u, e } = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
      u?: unknown;
      e?: unknown;
    };
    return typeof u === 'string' && typeof e === 'number' && e > now ? u : null;
  } catch {
    return null;
  }
}

/** The answer when a waiting sign-in can't go on: its time is up, or it was another account's */
export const signInStepExpired = (): AppError =>
  new AppError('This sign-in has expired. Please sign in again.', 401, 'SIGN_IN_STEP_EXPIRED');
