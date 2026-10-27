'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { recordRoute } from '@/lib/support-context';

/**
 * Keeps the last few in-app pages in sessionStorage, so a help desk form
 * opened from the sidebar can say which page the person came from
 * (lib/support-context.ts). Renders nothing.
 */
export default function RouteHistoryTracker() {
  const pathname = usePathname();
  useEffect(() => {
    if (!pathname) return;
    // The query string is read here, not via useSearchParams, so the tracker
    // needs no Suspense boundary in the root layout
    recordRoute(pathname + window.location.search);
  }, [pathname]);
  return null;
}
