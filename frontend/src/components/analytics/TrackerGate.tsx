'use client';

/**
 * Wraps every analytics and marketing tracker in the root layout. On pages
 * whose address carries an access token (the help desk's emailed ticket and
 * feedback links) none of them loads, since they record full page URLs; nor
 * in the visitor analytics' heatmap preview (the console framing a page,
 * `?ha_heatmap=1`). Consent and the staff-console rule stay with each tracker.
 */

import { useSyncExternalStore, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { isHeatmapPreview, isTokenLinkPath } from '@/lib/analytics/no-track-path';

// The page load either is a preview or isn't: nothing to subscribe to
const subscribe = () => () => {};

export default function TrackerGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  // The server can't tell (it isn't framed): false there and while hydrating
  const preview = useSyncExternalStore(subscribe, isHeatmapPreview, () => false);
  if (isTokenLinkPath(pathname) || preview) return null;
  return <>{children}</>;
}
