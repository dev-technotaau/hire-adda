'use client';

import { usePathname } from 'next/navigation';
import { useConsent } from '@/lib/analytics/consent';
import { isNoTrackPath } from '@/lib/analytics/no-track-path';
import { useTrackingConfig, type TagKey } from '@/lib/analytics/tracking-config';

/**
 * Whether a tag may load on this page: its consent bucket was granted, the
 * page isn't a staff console or one whose address carries a token
 * (lib/analytics/no-track-path.ts), and staff haven't switched the tag off
 * (/super-admin/conversions → Tags & settings). Waits for those settings,
 * so a switched-off tag never loads at all.
 */
export function useTagAllowed(tag: TagKey, bucket: 'analytics' | 'marketing'): boolean {
  const consent = useConsent();
  const pathname = usePathname();
  const config = useTrackingConfig();
  if (!consent[bucket] || isNoTrackPath(pathname) || config === undefined) return false;
  return !config?.disabledTags.includes(tag);
}
