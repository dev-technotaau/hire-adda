import crypto from 'crypto';
import { env } from '../config/env';
import { hashIp, uaClass } from '../ingest/privacy';

/**
 * Who a visitor is, without knowing who they are (PLAN.md 5.6, 8).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Nobody signs in to react, vote or report. A browser makes a random code
 * the first time its owner does one of those, keeps it, and sends it along.
 * An IP address can't stand in for it: in India many phones share one.
 *
 * The code is never stored. What's kept is an HMAC of it, made with a
 * server key and different for every post, so the same person can't be
 * followed from post to post, and nobody who saw the table could tell which
 * code a row came from. The address is kept as a code too (it changes every
 * month, ingest/privacy, and is cleared after 90 days), only to limit misuse.
 */

/** What a browser sends as its code (a UUID) */
export const VISITOR_CODE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let key: Buffer | null = null;

function visitorSecret(): Buffer {
  key ??= crypto.createHmac('sha256', env.JWT_SECRET).update('community-visitor').digest();
  return key;
}

/** A browser's key for one post (or for `scope`, e.g. 'views'). */
export function visitorKey(code: string, scope: string): string {
  return crypto
    .createHmac('sha256', visitorSecret())
    .update(`${scope}|${code.toLowerCase()}`)
    .digest('base64url')
    .slice(0, 32);
}

export interface VisitorRequest {
  ip?: string | null;
  userAgent?: string | null;
}

/** The address's monthly code, for limits (null when there's no address). */
export const ipKeyOf = (who: VisitorRequest): string | null => hashIp(who.ip);

/** Whether a request comes from a person's browser, not a bot or a link preview. */
export function isPerson(who: VisitorRequest): boolean {
  const kind = uaClass(who.userAgent);
  return kind === 'mobile' || kind === 'desktop';
}

/** mobile or desktop; null for bots and link previews. */
export function deviceOf(who: VisitorRequest): 'mobile' | 'desktop' | null {
  const kind = uaClass(who.userAgent);
  return kind === 'mobile' || kind === 'desktop' ? kind : null;
}
