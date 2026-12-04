'use client';

import { useEffect, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CouldNotLoad, useOffline } from '@/components/community/feed/FeedStates';
import PublicLayout from '@/components/layout/PublicLayout';
import { useErrorScreen } from '@/hooks/use-error-screen';
import { trackEvent } from '@/lib/analytics';
import { notePageStatus } from '@/lib/analytics/page-tracker';

/**
 * The feed or a post couldn't be loaded (docs/community-feed/PLAN.md 7.5).
 * It's a server error, so nothing is kept and search engines try again. It
 * never says that there are no posts, or that one is gone. It tells Sentry,
 * and a page that didn't finish loading reloads by itself
 * (hooks/use-error-screen.ts).
 */
export default function CommunityError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();
  const offline = useOffline();
  const [busy, startTransition] = useTransition();
  const failedToLoad = useErrorScreen(error, 'community');

  useEffect(() => {
    console.error('Community feed error:', error);
    trackEvent('page_error', 'error', error.message);
    notePageStatus(500);
  }, [error]);

  return (
    <PublicLayout>
      <div className="under-public-header bg-[var(--bg)]">
        <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
          <CouldNotLoad
            message={
              failedToLoad
                ? 'Part of the page didn’t arrive, most likely because the connection dropped for a moment. Please try again.'
                : 'Something went wrong on our side. Please try again in a moment.'
            }
            offline={offline}
            busy={busy}
            onRetry={() =>
              // Ask the server for the page again, then show it
              startTransition(() => {
                router.refresh();
                reset();
              })
            }
          />
        </div>
      </div>
    </PublicLayout>
  );
}
