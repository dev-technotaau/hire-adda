import crypto from 'crypto';
import { env } from '../../config/env';

/**
 * Signed links in the employer notice (one-click opt-out and consent) and
 * in the /bot opt-out confirmation. HMAC-SHA256 with the engine's secret
 * (INGEST_NOTICE_SECRET, else JWT_SECRET); a notice link lasts 365 days.
 */

export type NoticeAction = 'notice' | 'optout-confirm';

interface TokenBody {
  /** EmployerNotice id, or EmployerOptOutRequest id for a confirmation */
  i: string;
  a: NoticeAction;
  /** Expiry, seconds since the epoch */
  e: number;
}

function secret(): string {
  const s = env.INGEST_NOTICE_SECRET ?? env.JWT_SECRET;
  if (!s) throw new Error('No secret for notice links (INGEST_NOTICE_SECRET or JWT_SECRET)');
  return s;
}

function sign(payload: string): string {
  return crypto.createHmac('sha256', secret()).update(payload).digest('base64url');
}

export function makeToken(id: string, action: NoticeAction, days = 365): string {
  const body: TokenBody = { i: id, a: action, e: Math.floor(Date.now() / 1000) + days * 86_400 };
  const payload = Buffer.from(JSON.stringify(body)).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

/** The id a token was made for, or null when it is forged, expired or for another action. */
export function readToken(token: string, action: NoticeAction): string | null {
  const [payload, signature] = token.split('.');
  if (!payload || !signature) return null;
  const expected = sign(payload);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const body = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as TokenBody;
    if (body.a !== action || body.e < Date.now() / 1000) return null;
    return body.i;
  } catch {
    return null;
  }
}
