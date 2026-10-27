'use client';

/**
 * Wraps every analytics and marketing tracker in the root layout. On pages
 * whose address carries an access token (the help desk's emailed ticket and
 * feedback links) none of them loads, since they record full page URLs.
 * Consent and the staff-console rule stay with each tracker.
 */

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { isTokenLinkPath } from '@/lib/analytics/no-track-path';

export default function TrackerGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (isTokenLinkPath(pathname)) return null;
  return <>{children}</>;
}
