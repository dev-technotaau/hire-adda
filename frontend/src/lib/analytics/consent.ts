'use client';

/**
 * Single source of truth for analytics / marketing consent state.
 *
 * Every analytics provider component (GA, Clarity, LinkedIn, etc.) reads the
 * choice saved in `ha_cookie_consent` (lib/analytics/consent-choice.ts) and
 * gates its script-injection on the matching bucket:
 *
 *   - `analytics` bucket  → product analytics, heatmaps, session recording
 *     (GA4, GTM, Microsoft Clarity, PostHog with cookies, Contentsquare,
 *      Adobe Analytics)
 *
 *   - `marketing` bucket  → ad pixels + retargeting (Facebook Pixel,
 *     LinkedIn Insight Tag, Pinterest Tag, Reddit Pixel, X/Twitter Pixel,
 *     TikTok Pixel, Quora Pixel, Bing UET, Snap Pixel)
 *
 *   - no consent needed   → measurement that keeps nothing on the device and
 *     identifies nobody (components/analytics/use-tag-allowed.ts `none`):
 *     Cloudflare Web Analytics, and PostHog without cookies for visits
 *     without analytics consent
 *
 * A choice stands for the policy it was made under (CONSENT_VERSION): one
 * that allowed something under an older policy is asked again, and until
 * then nothing optional loads.
 *
 * The browser's Do Not Track or Global Privacy Control counts as declining
 * until the person chooses otherwise: the banner doesn't ask them, nothing
 * optional loads, not even the cookieless measurement, and a choice they
 * save from Manage cookies is the one followed (13 Nov 2026; Do Not Track was
 * absolute before, so an "Accept all" from such a browser did nothing).
 */

import { useEffect, useState } from 'react';
import Cookies from 'js-cookie';
import {
  CONSENT_COOKIE,
  CONSENT_DAYS,
  CONSENT_VERSION,
  consentCookieValue,
  parseConsentCookie,
  standingChoice,
  type ConsentChoice,
  type StoredConsent,
} from './consent-choice';

export { CONSENT_COOKIE, CONSENT_VERSION };

export interface ConsentPrefs {
  /** Set on first paint, then updated when the cookie banner mutates. */
  necessary: boolean;
  /** Product analytics + heatmaps + RUM */
  analytics: boolean;
  /** Ad pixels + retargeting */
  marketing: boolean;
}

const NOTHING: ConsentPrefs = { necessary: true, analytics: false, marketing: false };

/** The choice saved in the cookie, under whichever policy; null when none was saved. */
export function readStoredConsent(): StoredConsent | null {
  if (typeof window === 'undefined') return null;
  return parseConsentCookie(Cookies.get(CONSENT_COOKIE));
}

/** The choice that stands for this policy; null when the person hasn't chosen (or is asked again). */
export function currentChoice(): ConsentChoice | null {
  return standingChoice(readStoredConsent());
}

/**
 * Whether the browser asks sites not to track: Do Not Track or Global
 * Privacy Control. It counts as declining until the person chooses otherwise.
 */
export function browserPrivacySignal(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  // Cast through unknown so TS doesn't flag the legacy MS aliases and GPC
  const nav = navigator as unknown as {
    doNotTrack?: string | null;
    msDoNotTrack?: string;
    globalPrivacyControl?: boolean;
  };
  const win = window as unknown as { doNotTrack?: string };
  const dnt = nav.doNotTrack ?? win.doNotTrack ?? nav.msDoNotTrack;
  return dnt === '1' || dnt === 'yes' || nav.globalPrivacyControl === true;
}

/**
 * What may load: the standing choice, else nothing optional (not chosen yet,
 * asked again, or the browser's privacy signal).
 */
export function readConsent(): ConsentPrefs {
  const choice = currentChoice();
  return choice ? { necessary: true, ...choice } : NOTHING;
}

/** Whether the banner should ask: no standing choice, and no privacy signal from the browser */
export function needsConsentPrompt(): boolean {
  return currentChoice() === null && !browserPrivacySignal();
}

/** Whether this person allowed something under an older policy and is being asked again */
export function consentAskedAgain(): boolean {
  return readStoredConsent() !== null && currentChoice() === null;
}

/** Save a choice for this policy */
export function saveConsent(choice: ConsentChoice): void {
  Cookies.set(CONSENT_COOKIE, consentCookieValue(choice), {
    expires: CONSENT_DAYS,
    path: '/',
    sameSite: 'lax',
    secure: window.location.protocol === 'https:',
  });
}

/**
 * The choice as reports name it: `unset` (not chosen, or asked again),
 * `signal` (not chosen, the browser asks not to be tracked), else what was
 * chosen (`all`, `analytics`, `marketing`, `none`).
 */
export function consentStatus(): 'unset' | 'signal' | 'all' | 'analytics' | 'marketing' | 'none' {
  if (typeof window === 'undefined') return 'unset';
  const choice = currentChoice();
  if (!choice) return browserPrivacySignal() ? 'signal' : 'unset';
  if (choice.analytics && choice.marketing) return 'all';
  if (choice.analytics) return 'analytics';
  if (choice.marketing) return 'marketing';
  return 'none';
}

export interface ConsentState {
  prefs: ConsentPrefs;
  /** The choice has been read in this browser (always false while server rendering) */
  ready: boolean;
  /** The browser sends Do Not Track or Global Privacy Control */
  signal: boolean;
}

/**
 * React hook: the consent, whether it has been read yet, and the browser's
 * privacy signal. Starts with nothing allowed and `ready: false` (the server
 * can't read the cookie, and the first render must match it), reads the
 * cookie after hydration, then again whenever `ha:consent-changed` fires
 * (dispatched by `<CookieConsent>` when the person saves a choice).
 */
export function useConsentState(): ConsentState {
  const [state, setState] = useState<ConsentState>(() => ({
    prefs: NOTHING,
    ready: false,
    signal: false,
  }));

  useEffect(() => {
    // queueMicrotask defers the update outside the effect's synchronous phase
    // (react-hooks/set-state-in-effect), the way the providers always did it
    const read = () =>
      setState({ prefs: readConsent(), ready: true, signal: browserPrivacySignal() });
    queueMicrotask(read);
    window.addEventListener('ha:consent-changed', read);
    return () => window.removeEventListener('ha:consent-changed', read);
  }, []);

  return state;
}

/** React hook — call from any analytics component. */
export function useConsent(): ConsentPrefs {
  return useConsentState().prefs;
}

/** Synchronous helper for non-React contexts (e.g. lib/analytics.ts facades). */
export function hasAnalyticsConsent(): boolean {
  return readConsent().analytics;
}

/** Synchronous helper for non-React contexts. */
export function hasMarketingConsent(): boolean {
  return readConsent().marketing;
}

/**
 * How much Hire Adda's own measurement (job share links, lib/job-share.ts)
 * may know about this visitor: FULL with analytics consent; ANONYMOUS when
 * they declined it, or haven't chosen and their browser sends Do Not Track or
 * Global Privacy Control (counted, never identified); BASIC before they have
 * chosen (identified on the server only, nothing kept in the browser).
 */
export function trackingLevel(): 'FULL' | 'BASIC' | 'ANONYMOUS' {
  if (typeof window === 'undefined') return 'ANONYMOUS';
  const choice = currentChoice();
  if (choice) return choice.analytics ? 'FULL' : 'ANONYMOUS';
  return browserPrivacySignal() ? 'ANONYMOUS' : 'BASIC';
}
