import type { NextFunction, Request, Response } from 'express';
import logger from '../config/logger';

/**
 * A last check on every JSON answer: an account's secrets never leave the API
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Until 30 Nov 2026 saving a candidate's profile answered with the whole
 * account: its password hash, two-factor secret, and the hashes of its codes.
 * Routes pick the account fields they send; this is for the one that some day
 * doesn't. If an answer carries an account's secrets, they're taken out, and
 * the route is logged and reported to Sentry so it gets fixed.
 *
 * An answer costs two text searches. It's only read when one of them finds
 * something, which a correct answer never has.
 */

/**
 * Text that only a whole account, or a password's hash, puts in an answer:
 * a column every User row has, and bcrypt's prefix.
 */
const MARKS = ['"mfaBackupCodes":', '"password":"$2'] as const;

/** The User columns that must never be sent */
const SECRET_COLUMNS = new Set([
  'password',
  'mfaSecret',
  'mfaBackupCodes',
  'mfaRecoveryToken',
  'mfaRecoveryExpires',
  'passwordResetToken',
  'passwordResetExpires',
  'emailVerificationToken',
  'emailVerificationExpires',
  'mobileVerificationToken',
  'mobileVerificationExpires',
  'whatsappVerificationToken',
  'whatsappVerificationExpires',
]);

/** The same answer without any account's secrets, at any depth. */
export function withoutAccountSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutAccountSecrets);
  if (value === null || typeof value !== 'object') return value;
  const row = value as Record<string, unknown>;
  const isAccount = 'mfaBackupCodes' in row;
  const out: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(row)) {
    if (isAccount && SECRET_COLUMNS.has(key)) continue;
    if (key === 'password' && typeof inner === 'string' && inner.startsWith('$2')) continue;
    out[key] = withoutAccountSecrets(inner);
  }
  return out;
}

/** A route that leaks is reported this often at most, not on every request */
const REPORT_EVERY_MS = 60_000;
const lastReported = new Map<string, number>();

function report(req: Request): void {
  // The route's pattern, never the address itself (it can carry ids and tokens)
  const pattern: unknown = (req.route as { path?: unknown } | undefined)?.path;
  const route = `${req.method} ${req.baseUrl}${typeof pattern === 'string' ? pattern : ''}`;
  const now = Date.now();
  if (now - (lastReported.get(route) ?? 0) < REPORT_EVERY_MS) return;
  lastReported.set(route, now);
  logger.error('An answer carried an account’s secrets; they were taken out', { route });
  void import('@sentry/node')
    .then((Sentry) =>
      Sentry.captureMessage('An API answer carried an account’s secrets (taken out)', {
        level: 'error',
        tags: { route },
        fingerprint: ['account-secrets', route],
      })
    )
    .catch(() => {
      /* Sentry optional */
    });
}

/**
 * Mounted first, so it's the last to see an answer, after anything else that
 * changes or caches it.
 */
export const accountSecretsGuard = () => {
  return (req: Request, res: Response, next: NextFunction): void => {
    const send = res.send.bind(res);
    res.send = (body?: unknown) => {
      if (typeof body !== 'string' || !MARKS.some((mark) => body.includes(mark))) return send(body);
      if (!String(res.get('Content-Type') ?? '').includes('json')) return send(body);
      report(req);
      let safe: string;
      try {
        safe = JSON.stringify(withoutAccountSecrets(JSON.parse(body)));
      } catch {
        // It can't be read, so it can't be made safe: send none of it
        res.status(500);
        safe = JSON.stringify({ status: 'error', message: 'Something went wrong' });
      }
      return send(safe);
    };
    next();
  };
};
