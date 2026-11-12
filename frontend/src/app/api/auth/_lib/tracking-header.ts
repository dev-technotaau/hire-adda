import type { NextRequest } from 'next/server';

/**
 * The `x-ha-trk` header the backend's conversion tracking reads
 * (backend/src/tracking/context.ts): the visitor's consent choice
 * (`ha_cookie_consent`), Do Not Track / Global Privacy Control, and the
 * visit's ids and attribution the browser keeps in the `ha_trk` cookie
 * (written only with consent, as base64url so no cookie parser alters it;
 * lib/analytics/attribution.ts).
 *
 * The consent flags come first: the backend reads the first value of each
 * key, so what the consent cookie says wins over anything in `ha_trk`.
 * Used for counting and attribution only, never to decide what anyone may do.
 */
export const TRACKING_HEADER = 'x-ha-trk';
const MAX_COOKIE = 1800;

/** The `ha_trk` cookie's query string; null when it isn't one of ours */
function decodeTrackingCookie(value: string | undefined): string | null {
  if (!value || value.length > MAX_COOKIE || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const query = Buffer.from(value, 'base64url').toString('utf8');
    return /^[\w.%=&~*+-]*$/.test(query) ? query : null;
  } catch {
    return null;
  }
}

/** The consent cookie (JSON, possibly still URL-encoded); null when it can't be read */
function readConsent(raw: string | undefined): { analytics?: unknown; marketing?: unknown } | null {
  if (!raw) return null;
  for (const text of [
    raw,
    (() => {
      try {
        return decodeURIComponent(raw);
      } catch {
        return '';
      }
    })(),
  ]) {
    try {
      const parsed = JSON.parse(text) as unknown;
      if (parsed && typeof parsed === 'object')
        return parsed as { analytics?: unknown; marketing?: unknown };
    } catch {
      // try the next reading
    }
  }
  return null;
}

export function trackingHeaderValue(request: NextRequest): string | null {
  const parts: string[] = [];
  const dnt = request.headers.get('dnt') === '1' || request.headers.get('sec-gpc') === '1';
  if (dnt) parts.push('dnt=1');

  const consent = readConsent(request.cookies.get('ha_cookie_consent')?.value);
  if (consent) parts.push(`ca=${consent.analytics ? 1 : 0}`, `cm=${consent.marketing ? 1 : 0}`);

  const trk = decodeTrackingCookie(request.cookies.get('ha_trk')?.value);
  if (trk) parts.push(trk);

  return parts.length ? parts.join('&') : null;
}
