import bcryptjs from 'bcryptjs';
import logger from '../config/logger';

/**
 * Hashing and checking passwords (7 Dec 2026).
 *
 * bcrypt at cost 12, as every stored password already is. The work runs in
 * native code on Node's thread pool (@node-rs/bcrypt), so a sign-in no longer
 * holds the API's main thread for about 0.3 s while every other request on
 * that copy waits. A check takes ~0.2 s, and four run at once.
 *
 * Nothing about the passwords changes: the same algorithm, cost, `$2b$`
 * format, 72-byte rule and UTF-8 bytes (empty and NUL-containing passwords
 * included). Every stored hash checks exactly as it did with bcryptjs, and a
 * new hash still checks with bcryptjs, so going back is safe
 * (utils/__tests__/password.test.ts proves both ways). If the native library
 * can't load, or a call fails, bcryptjs does the same work, as it always did.
 */

/** The cost of every stored hash. Never lower it: it's what makes guessing slow. */
export const PASSWORD_COST = 12;

type NativeBcrypt = typeof import('@node-rs/bcrypt');

/** Loaded on first use; null when its platform build is missing */
let native: NativeBcrypt | null | undefined;

function nativeBcrypt(): NativeBcrypt | null {
  if (native === undefined) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      native = require('@node-rs/bcrypt') as NativeBcrypt;
    } catch (err) {
      native = null;
      logger.warn('Native bcrypt could not load: passwords are hashed with bcryptjs', {
        err: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return native;
}

function nativeFailed(what: 'hash' | 'verify', err: unknown): void {
  // Never the password or the hash: only what went wrong
  logger.warn(`Native bcrypt ${what} failed: using bcryptjs`, {
    code: (err as { code?: unknown } | null)?.code,
    err: err instanceof Error ? err.message : String(err),
  });
}

/** A new bcrypt hash of the password, at PASSWORD_COST. */
export async function hashPassword(password: string): Promise<string> {
  const lib = nativeBcrypt();
  if (lib) {
    try {
      return await lib.hash(password, { cost: PASSWORD_COST });
    } catch (err) {
      nativeFailed('hash', err);
    }
  }
  return bcryptjs.hash(password, PASSWORD_COST);
}

/** Whether the password matches a stored hash. A malformed hash is a plain no. */
export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  const lib = nativeBcrypt();
  if (lib) {
    try {
      return await lib.verify(password, hash);
    } catch (err) {
      nativeFailed('verify', err);
    }
  }
  return bcryptjs.compare(password, hash);
}
