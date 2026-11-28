import { createHash } from 'crypto';
import type { Request } from 'express';

/**
 * Checks after a sign-in
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every way into an account (password, Google through Firebase, passkey, MFA
 * recovery, email verification, a company claim, the social callback) calls
 * runSignInChecks once its session exists. A device is the BFF's `ha_device`
 * cookie: a random ID it mints on the first auth call and forwards as
 * `x-device-id`. The owner is emailed when an account signs in from a device
 * it hasn't used before (device-security.service).
 */

/** Prefix of the device keys made here, so older rows (a client-side hash) never count. */
export const DEVICE_KEY_PREFIX = 'v2:';

const DEVICE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * The key a sign-in's device is remembered by. The device ID is hashed, so a
 * stored key can't be replayed as the cookie. A client that calls the API
 * directly has no device ID; its user agent stands in, so it is announced
 * once per browser rather than at every sign-in.
 */
export function deviceKeyFrom(req: Request): string {
  const id = req.get('x-device-id');
  const source =
    id && DEVICE_ID.test(id) ? `device:${id.toLowerCase()}` : `ua:${req.get('user-agent') ?? ''}`;
  return DEVICE_KEY_PREFIX + createHash('sha256').update(source).digest('hex');
}

/** Remember this sign-in's device (alerting on a new one) and log where it came from. Never blocks or throws. */
export function runSignInChecks(userId: string, req: Request): void {
  // "::ffff:203.0.113.42" is an IPv4 address: store and show it as one
  const ip = (req.ip || req.socket?.remoteAddress || '').replace(/^::ffff:(?=\d)/, '');
  const userAgent = req.get('user-agent') ?? '';
  const deviceKey = deviceKeyFrom(req);
  void import('../services/device-security.service')
    .then(({ postLoginChecks }) => postLoginChecks(userId, ip, userAgent, deviceKey))
    .catch(() => {});
  // Quotes sent as a guest with this account's confirmed email become its own
  // (27 Nov 2026: only a sign-up linked them, though the emails say "sign in")
  void import('../services/quote.service')
    .then(({ linkGuestQuotesOnSignIn }) => linkGuestQuotesOnSignIn(userId))
    .catch(() => {});
}
