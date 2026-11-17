/**
 * A database that can't be reached for a while: Postgres restarting during a
 * deploy (17 Nov 2026, 18:58 UTC, about 40 seconds) left 12 public requests
 * answered 500 and four new "Unhandled" issues in Sentry, one per route and
 * query. Such requests are answered 503 with a Retry-After instead
 * (middleware/error.ts), and Sentry gets one grouped warning a minute rather
 * than an unhandled error each (instrument.ts).
 *
 * No imports, Prisma's included: instrument.ts reads this before Sentry.init,
 * and Sentry has to load before @prisma/client to trace it. So Prisma's errors
 * are told apart by their name and code.
 */

/** Prisma's codes for a server it can't reach, or one that closed or timed out the connection */
const UNREACHABLE_CODES = new Set(['P1001', 'P1002', 'P1008', 'P1017']);

/**
 * Postgres and its driver while the server is down, starting or stopping, or
 * its name can't be looked up (`getaddrinfo EAI_AGAIN postgres`: cluster DNS
 * starved on the old 16 GB server, 17 Nov 2026): what the driver adapter passes
 * on without one of the codes above
 */
const UNREACHABLE_TEXT =
  /can't reach database server|server has closed the connection|connection terminated unexpectedly|the database system is (starting up|shutting down|in recovery mode)|terminating connection due to administrator command|\b(ECONNREFUSED|ECONNRESET|EAI_AGAIN|ENOTFOUND)\b/i;

/** Whether `err` is Prisma failing to reach the database (not a query's own error). */
export function isDatabaseUnavailable(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const { name, code, errorCode, message } = err as Record<string, unknown>;
  if (typeof name !== 'string' || !name.startsWith('PrismaClient')) return false;
  if (typeof code === 'string' && UNREACHABLE_CODES.has(code)) return true;
  if (typeof errorCode === 'string' && UNREACHABLE_CODES.has(errorCode)) return true;
  return typeof message === 'string' && UNREACHABLE_TEXT.test(message);
}
