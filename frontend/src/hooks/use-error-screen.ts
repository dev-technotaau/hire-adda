import { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';
import { isLoadFailure, reloadAfterLoadFailure } from '@/lib/load-failure';

/**
 * What every error screen does with what it caught (3 Dec 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Tells Sentry: only global-error did before, so a crash inside a page never
 * reached it. A server error (it has a digest) is left out, as the server
 * reports it itself with more to go on (instrumentation.ts onRequestError).
 * A page that just didn't finish loading (lib/load-failure.ts) loads again,
 * once Sentry has the report. Returns whether it was that, for the screen's
 * words.
 */
export function useErrorScreen(error: Error & { digest?: string }, screen: string): boolean {
  useEffect(() => {
    if (!error.digest) Sentry.captureException(error, { tags: { error_screen: screen } });
    if (!isLoadFailure(error)) return undefined;
    return reloadAfterLoadFailure(() => Sentry.flush(2_000));
  }, [error, screen]);

  return isLoadFailure(error);
}
