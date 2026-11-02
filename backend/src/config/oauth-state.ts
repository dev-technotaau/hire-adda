import crypto from 'crypto';
import type { Request } from 'express';
import type { StrategyOptions } from 'passport-google-oauth20';
import { env } from './env';

/**
 * Proof that a provider's redirect back finishes a sign-in this browser started
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Without it, someone can start a sign-in with their own Google account, stop before
 * the redirect back, and get a visitor to open that address. The visitor is then signed
 * in to the attacker's account, and whatever they enter there is the attacker's.
 *
 * The start of a sign-in puts a random value in a cookie only this browser holds, and
 * sends the same value to the provider in `state`, which comes back unchanged. They must
 * match. SameSite=Lax still sends the cookie on the provider's redirect, a top-level
 * navigation. passport-oauth2 calls this on both legs, once it's given as `store`.
 */

const COOKIE = 'ha_oauth_state';
const STATE_MINUTES = 10;

const cookieOptions = () => ({
  httpOnly: true,
  secure: env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  path: '/api/v1/auth',
});

function sameValue(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

/** The role a sign-up asked for: the first part of `state`, once it has been checked. */
export function requestedRoleOf(req: Request): string {
  const state = typeof req.query?.state === 'string' ? req.query.state : '';
  return state.split(':')[0]?.toUpperCase() ?? '';
}

// passport-oauth2 picks its call by each function's number of parameters: these take
// the options' `state` and its metadata, which its StateStore type doesn't describe.
const store = {
  store(
    req: Request,
    state: { role?: string } | undefined,
    _meta: unknown,
    callback: (err: Error | null, state: string) => void
  ): void {
    const value = crypto.randomBytes(32).toString('base64url');
    req.res?.cookie(COOKIE, value, { ...cookieOptions(), maxAge: STATE_MINUTES * 60_000 });
    callback(null, `${state?.role ?? ''}:${value}`);
  },

  verify(
    req: Request,
    provided: string,
    _meta: unknown,
    callback: (err: Error | null, ok: boolean, info?: { reason: string }) => void
  ): void {
    const held: unknown = req.cookies?.[COOKIE];
    // One use, whichever way it goes.
    req.res?.clearCookie(COOKIE, cookieOptions());
    const value = typeof provided === 'string' ? provided.split(':')[1] : undefined;
    if (typeof held !== 'string' || !held || !value || !sameValue(held, value)) {
      callback(null, false, { reason: 'state_mismatch' });
      return;
    }
    callback(null, true);
  },
};

export const oauthStateStore = store as unknown as NonNullable<StrategyOptions['store']>;
