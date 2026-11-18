/**
 * Which errors that reach Express's error handling Sentry reports
 * (instrument.ts, `expressIntegration({ shouldHandleError })`).
 *
 * No imports but its two siblings, which import nothing: instrument.ts reads
 * this before Sentry.init.
 */
import { isDatabaseUnavailable } from './db-unavailable';
import { isSearchUnavailable } from './search-unavailable';

export interface ExpressError {
  statusCode?: unknown;
  status?: unknown;
  status_code?: unknown;
  output?: { statusCode?: unknown };
  code?: unknown;
}

/**
 * An error's HTTP status: its first NUMERIC status field, else 500. AppError
 * keeps its number in `statusCode` and a word in `status` ('fail' / 'error'),
 * so reading `status` first turned every 4xx into a 500: from 17 Nov 2026
 * (530737f1) Sentry got each expired login, refused permission, unknown
 * profile and duplicate sign-up as an error.
 */
export function httpStatusOf(error: ExpressError): number {
  for (const value of [
    error.statusCode,
    error.status,
    error.status_code,
    error.output?.statusCode,
  ]) {
    const status = typeof value === 'string' && /^\d{3}$/.test(value) ? Number(value) : value;
    if (typeof status === 'number' && Number.isInteger(status) && status >= 100 && status <= 599) {
      return status;
    }
  }
  return 500;
}

/**
 * Whether Sentry reports `error`.
 * - A database or search cluster that can't be reached for a while (a
 *   restart): no. It is answered 503 and reported as one grouped warning a
 *   minute (middleware/error.ts), not as an unhandled error per route and query.
 * - A request we couldn't answer in time (408 REQUEST_TIMEOUT,
 *   middleware/timeout.ts): yes, ours to fix.
 * - Otherwise Sentry's own default: a 5xx, or no status at all. A 4xx is the
 *   answer the client's request deserved.
 */
export function shouldReportError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return true;
  if (isDatabaseUnavailable(error) || isSearchUnavailable(error)) return false;
  const e = error as ExpressError;
  if (e.code === 'REQUEST_TIMEOUT') return true;
  return httpStatusOf(e) >= 500;
}
