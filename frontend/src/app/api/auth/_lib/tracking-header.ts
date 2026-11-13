import type { NextRequest } from 'next/server';
import { CONSENT_COOKIE, parseConsentCookie, standingChoice } from '@/lib/analytics/consent-choice';

/**
 * The `x-ha-trk` header the backend's conversion tracking reads
 * (backend/src/tracking/context.ts): the visitor's consent choice
 * (`ha_cookie_consent`), Do Not Track / Global Privacy Control, and the
 * visit's ids and attribution the browser keeps in the `ha_trk` cookie
 * (written only with consent, as base64url so no cookie parser alters it;
 * lib/analytics/attribution.ts).
 *
 * The consent flags come first: the backend reads the first value of each
 * key, so what the consent cookie says wins over anything in `ha_trk`. Only
 * a choice that stands for the current Cookie Policy counts
 * (lib/analytics/consent-choice.ts): with none, there are no flags and no
 * `ha_trk` (13 Nov 2026), so a consent given under an older policy, or
 * withdrawn, can't carry on here. An explicit choice wins over Do Not Track /
 * Global Privacy Control, which decide only when there is none.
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

export function trackingHeaderValue(request: NextRequest): string | null {
  const parts: string[] = [];
  const dnt = request.headers.get('dnt') === '1' || request.headers.get('sec-gpc') === '1';
  if (dnt) parts.push('dnt=1');

  const choice = standingChoice(parseConsentCookie(request.cookies.get(CONSENT_COOKIE)?.value));
  if (choice) parts.push(`ca=${choice.analytics ? 1 : 0}`, `cm=${choice.marketing ? 1 : 0}`);

  // The browser keeps `ha_trk` only with consent: without one that stands, it isn't passed on
  const trk =
    choice && (choice.analytics || choice.marketing)
      ? decodeTrackingCookie(request.cookies.get('ha_trk')?.value)
      : null;
  if (trk) parts.push(trk);

  return parts.length ? parts.join('&') : null;
}
