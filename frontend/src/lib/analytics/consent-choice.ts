/**
 * The cookie choice as it is saved: its cookie, its shape and the policy it
 * was made under. Shared by the browser (lib/analytics/consent.ts and the
 * banner, components/common/CookieConsent.tsx) and the BFF, which passes the
 * choice to the API (app/api/auth/_lib/tracking-header.ts), so both read it
 * the same way. No browser APIs here.
 */

export const CONSENT_COOKIE = 'ha_cookie_consent';

/**
 * The Cookie Policy a choice was made under: its "Last updated" date
 * (app/cookie-policy/page.tsx). Change both together with any material change
 * to the policy (a new analytics or advertising service, new sharing):
 * anyone who allowed something under an older one is asked again, and until
 * they answer nothing optional loads. A refusal stands, whatever changed.
 *
 * A change that adds nothing optional moves only the page's date: on 1 Dec
 * 2026 it added what the Community Feed needs to work.
 */
export const CONSENT_VERSION = '2026-11-13';

/** How long a choice is kept, in days */
export const CONSENT_DAYS = 365;

export interface ConsentChoice {
  analytics: boolean;
  marketing: boolean;
}

export interface StoredConsent extends ConsentChoice {
  /** The policy version it was made under; null for a choice saved before versions (13 Nov 2026) */
  version: string | null;
  /** When it was made (ISO); null for a choice saved before 13 Nov 2026 */
  at: string | null;
}

/** The consent cookie (JSON, possibly still URL-encoded); null when there is none or it can't be read. */
export function parseConsentCookie(raw: string | null | undefined): StoredConsent | null {
  if (!raw) return null;
  const readings = [raw];
  try {
    readings.push(decodeURIComponent(raw));
  } catch {
    // only the raw reading
  }
  for (const text of readings) {
    try {
      const parsed = JSON.parse(text) as Record<string, unknown> | null;
      if (!parsed || typeof parsed !== 'object') continue;
      return {
        analytics: parsed.analytics === true,
        marketing: parsed.marketing === true,
        version: typeof parsed.v === 'string' ? parsed.v : null,
        at: typeof parsed.at === 'string' ? parsed.at : null,
      };
    } catch {
      // try the next reading
    }
  }
  return null;
}

/**
 * The choice that stands: one made under this policy (or a later one, from
 * a newer page mid-deploy), or a refusal made under any. Null when there is
 * none, or when what was allowed was allowed under an older policy: that
 * person is asked again.
 */
export function standingChoice(stored: StoredConsent | null): ConsentChoice | null {
  if (!stored) return null;
  if (stored.version !== null && stored.version >= CONSENT_VERSION) {
    return { analytics: stored.analytics, marketing: stored.marketing };
  }
  if (!stored.analytics && !stored.marketing) return { analytics: false, marketing: false };
  return null;
}

/** The cookie's value for a choice made now */
export function consentCookieValue(choice: ConsentChoice, now = new Date()): string {
  return JSON.stringify({
    necessary: true,
    analytics: choice.analytics,
    marketing: choice.marketing,
    v: CONSENT_VERSION,
    at: now.toISOString(),
  });
}
