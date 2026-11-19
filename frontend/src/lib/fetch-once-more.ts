import { unstable_rethrow } from 'next/navigation';

/** The pause before the second try. */
const RETRY_AFTER_MS = 250;

/**
 * `fetch`, tried once more when the connection fails before any answer: a
 * reused keep-alive connection that the other side had just closed. On 19 Nov
 * 2026 one frontend pod's request for sitemap file 3138 never left it, while
 * the other pod's, sent the same moment, came back in 6 ms (Sentry
 * HIRE-ADDA-WEB-10). An answer, even an error status, is never asked for
 * again, and Next.js's own signals (a render going dynamic) pass straight
 * through.
 */
export async function fetchOnceMore(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (err) {
    unstable_rethrow(err);
    await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS));
    return fetch(url, init);
  }
}

/** A failed fetch's reason, with what lay under it ("fetch failed: ECONNRESET"). */
export function fetchFailure(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const cause: unknown = (err as { cause?: unknown }).cause;
  const under =
    cause instanceof Error
      ? ((cause as { code?: unknown }).code ?? cause.message)
      : typeof cause === 'string'
        ? cause
        : null;
  return under ? `${err.message}: ${String(under)}` : err.message;
}
