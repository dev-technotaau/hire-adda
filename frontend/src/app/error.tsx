'use client';

import { useEffect } from 'react';
import { AlertTriangle, RefreshCw, Home } from 'lucide-react';
import Button from '@/components/ui/Button';
import type { ErrorScreenProps } from '@/components/common/SectionError';
import { useErrorScreen } from '@/hooks/use-error-screen';
import { trackEvent } from '@/lib/analytics';
import { notePageStatus } from '@/lib/analytics/page-tracker';

export default function Error({ error, reset, retry }: ErrorScreenProps) {
  // Tells Sentry, and a page that didn't finish loading reloads by itself
  // (3 Dec 2026, hooks/use-error-screen.ts)
  const failedToLoad = useErrorScreen(error, 'page');

  useEffect(() => {
    console.error('Application error:', error);
    trackEvent('page_error', 'error', error.message);
    // Visitor analytics: this page view ended on the error page
    notePageStatus(500);
  }, [error]);

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4">
      <div className="text-center">
        <div className="bg-error-light mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full">
          <AlertTriangle className="text-error h-10 w-10" />
        </div>
        <h1 className="mb-2 text-2xl font-bold text-[var(--text)]">
          {failedToLoad ? 'This page didn’t finish loading' : 'Something went wrong'}
        </h1>
        <p className="mb-8 max-w-md text-[var(--text-secondary)]">
          {failedToLoad
            ? 'Part of it didn’t arrive, most likely because the connection dropped for a moment. Reload to get the whole page.'
            : 'An unexpected error occurred. Please try again or contact support if the problem persists.'}
        </p>
        {error.digest && (
          <p className="mb-4 text-xs text-[var(--text-muted)]">Error ID: {error.digest}</p>
        )}
        <div className="flex items-center justify-center gap-3">
          {failedToLoad ? (
            <Button
              onClick={() => window.location.reload()}
              leftIcon={<RefreshCw className="h-4 w-4" />}
              tooltip="Load the whole page again"
            >
              Reload page
            </Button>
          ) : (
            // Next's retry asks the server for the page again, then shows it
            <Button
              onClick={retry ?? reset}
              leftIcon={<RefreshCw className="h-4 w-4" />}
              tooltip="Retry loading the page"
            >
              Try Again
            </Button>
          )}
          <Button
            variant="outline"
            onClick={() => {
              window.location.href = '/';
            }}
            leftIcon={<Home className="h-4 w-4" />}
            tooltip="Go to the home page"
          >
            Go Home
          </Button>
        </div>
      </div>
    </div>
  );
}
