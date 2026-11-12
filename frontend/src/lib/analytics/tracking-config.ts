/**
 * What the browser's tags need from the tag settings staff keep at
 * /super-admin/conversions → Tags & settings (backend tracking/settings.ts,
 * `publicTrackingConfig`): the Google Ads account and conversion labels,
 * LinkedIn and X conversion ids, which tags are switched off, and which
 * conversions the API sends to GA4 and Meta itself. No secrets.
 *
 * Read once per page load from `/api/track` (the BFF keeps it a minute).
 * Until it arrives (or if it can't), tags run as before: everything on, the
 * API's conversions not sent to GA4 from the browser.
 */
import { useEffect, useState } from 'react';

export type TagKey =
  | 'ga4'
  | 'gtm'
  | 'google_ads'
  | 'clarity'
  | 'contentsquare'
  | 'posthog'
  | 'adobe'
  | 'cloudflare'
  | 'meta'
  | 'linkedin'
  | 'pinterest'
  | 'reddit'
  | 'x'
  | 'tiktok'
  | 'quora'
  | 'bing'
  | 'snap';

export interface TrackingConfig {
  firstParty: boolean;
  disabledTags: TagKey[];
  ga4ServerEvents: boolean;
  metaServerEvents: boolean;
  serverConversions: string[];
  googleAds: {
    id: string;
    labels: Record<string, string>;
    enhanced: boolean;
    /** Website call conversions: Google swaps this number for a forwarding one */
    call?: { label: string; phoneNumber: string } | null;
  } | null;
  linkedin: Record<string, string>;
  x: Record<string, string>;
  /** Each conversion's value (₹) for the ad platforms and GA4 */
  values?: Record<string, number>;
}

const ENDPOINT = '/api/track';
let loaded: TrackingConfig | null = null;
let settled = false;
let pending: Promise<TrackingConfig | null> | null = null;

function isConfig(value: unknown): value is TrackingConfig {
  return (
    !!value &&
    typeof value === 'object' &&
    Array.isArray((value as TrackingConfig).disabledTags) &&
    typeof (value as TrackingConfig).ga4ServerEvents === 'boolean'
  );
}

/** The settings, once loaded (null before, or when they couldn't be) */
export function trackingConfig(): TrackingConfig | null {
  return loaded;
}

/** Load the settings (once per page load); resolves null when they can't be read. */
export function loadTrackingConfig(): Promise<TrackingConfig | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (settled) return Promise.resolve(loaded);
  if (!pending) {
    pending = fetch(ENDPOINT, { method: 'GET', credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((body: unknown) => {
        loaded = isConfig(body) ? body : null;
        return loaded;
      })
      .catch(() => null)
      .finally(() => {
        settled = true;
      });
  }
  return pending;
}

/** A tag staff haven't switched off (on until the settings say otherwise) */
export function tagEnabled(tag: TagKey): boolean {
  return !loaded?.disabledTags.includes(tag);
}

/**
 * The settings for a component: `undefined` while loading, then the
 * settings or null. Tags that need them wait; the rest needn't.
 */
export function useTrackingConfig(): TrackingConfig | null | undefined {
  const [config, setConfig] = useState<TrackingConfig | null | undefined>(() =>
    settled ? loaded : undefined,
  );
  useEffect(() => {
    if (settled) return;
    let live = true;
    void loadTrackingConfig().then((c) => {
      if (live) setConfig(c);
    });
    return () => {
      live = false;
    };
  }, []);
  return config;
}
