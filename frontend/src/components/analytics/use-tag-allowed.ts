'use client';

import { usePathname } from 'next/navigation';
import { useConsentState } from '@/lib/analytics/consent';
import { isNoTrackPath } from '@/lib/analytics/no-track-path';
import { useTrackingConfig, type TagKey } from '@/lib/analytics/tracking-config';

/**
 * Whether a tag may load on this page: its consent bucket was granted, the
 * page isn't a staff console or one whose address carries a token
 * (lib/analytics/no-track-path.ts), and staff haven't switched the tag off
 * (/super-admin/conversions → Tags & settings). Waits for those settings and
 * for the consent to be read, so a switched-off tag never loads at all.
 *
 * `none`: measurement that keeps nothing on the device and identifies nobody
 * (Cloudflare Web Analytics, PostHog without cookies; 13 Nov 2026). It needs
 * no consent, but stays off when the browser sends Do Not Track or Global
 * Privacy Control, unless the person allowed analytics themselves.
 */
export function useTagAllowed(tag: TagKey, bucket: 'analytics' | 'marketing' | 'none'): boolean {
  const { prefs, ready, signal } = useConsentState();
  const pathname = usePathname();
  const config = useTrackingConfig();
  if (!ready || isNoTrackPath(pathname) || config === undefined) return false;
  const granted = bucket === 'none' ? !signal || prefs.analytics : prefs[bucket];
  if (!granted) return false;
  return !config?.disabledTags.includes(tag);
}

/**
 * For a tag that runs fully with analytics consent and without cookies
 * otherwise (PostHog): which of the two, from one reading of the consent so
 * they can never disagree between renders (a tag starts once, in whichever
 * mode it first rendered). Null while waiting, or when it may not load at all.
 */
export function useAnalyticsTagMode(tag: TagKey): 'full' | 'cookieless' | null {
  const { prefs, ready, signal } = useConsentState();
  const pathname = usePathname();
  const config = useTrackingConfig();
  if (!ready || isNoTrackPath(pathname) || config === undefined) return null;
  if (config?.disabledTags.includes(tag)) return null;
  if (prefs.analytics) return 'full';
  return signal ? null : 'cookieless';
}
