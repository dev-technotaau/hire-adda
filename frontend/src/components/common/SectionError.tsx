'use client';

import { useEffect } from 'react';
import { useErrorScreen } from '@/hooks/use-error-screen';

export interface ErrorScreenProps {
  error: Error & { digest?: string };
  reset: () => void;
  /** Next 16: asks the server for the page again, then shows it */
  retry?: () => void;
}

/**
 * The error screen of the signed-in sections (candidate, employer, admin and
 * super-admin), one since 3 Dec 2026 where there were four copies. It tells
 * Sentry, and a page that didn't finish loading reloads by itself
 * (hooks/use-error-screen.ts).
 */
export default function SectionError({
  error,
  reset,
  retry,
  screen,
}: ErrorScreenProps & { screen: string }) {
  const failedToLoad = useErrorScreen(error, screen);

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-[50dvh] flex-col items-center justify-center gap-4 px-4 text-center">
      <h2 className="text-xl font-semibold text-[var(--text)]">
        {failedToLoad ? 'This page didn’t finish loading' : 'Something went wrong'}
      </h2>
      <p className="text-[var(--text-light)]">
        {failedToLoad
          ? 'Part of it didn’t arrive, most likely because the connection dropped for a moment.'
          : error.message || 'An unexpected error occurred'}
      </p>
      <button
        type="button"
        onClick={failedToLoad ? () => window.location.reload() : (retry ?? reset)}
        className="bg-primary hover:bg-primary/90 rounded-lg px-4 py-2 text-white"
      >
        {failedToLoad ? 'Reload page' : 'Try again'}
      </button>
    </div>
  );
}
