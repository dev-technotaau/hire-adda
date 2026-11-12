'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useAuthStore } from '@/store/auth.store';
import { linkSharedOpensToAccount, reportSharedLinkOpen } from '@/lib/job-share';

/**
 * Follows shared job links (lib/job-share.ts), mounted once in the root
 * layout: a page opened through one (`?ref=`) reports the open, and a
 * sign-in after opening some as a guest links those opens to the account.
 * Renders nothing.
 */
export default function JobShareTracker() {
  const pathname = usePathname();
  // Only once the session is confirmed (a cached user may be signed out)
  const userId = useAuthStore((s) =>
    s.isAuthenticated && !s.isLoading ? (s.user?.id ?? null) : null,
  );

  useEffect(() => {
    reportSharedLinkOpen();
  }, [pathname]);

  useEffect(() => {
    if (userId) linkSharedOpensToAccount(userId);
  }, [userId]);

  return null;
}
