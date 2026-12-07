import { Client, type ClientConfig, type PoolClient } from 'pg';
import promClient from 'prom-client';

/**
 * PgBouncer between the app and Postgres, behind one switch.
 *
 * DATABASE_POOLER_HOST (host:port, set in backend-config) turns it on for the
 * API and the ingest worker. Each process starts on its direct connection,
 * checks the pooler (`probePooler`), and moves to it once the check passes.
 * If a connection to the pooler fails later, the process goes back to the
 * direct connection by itself, the checkout that hit the failure included,
 * and checks the pooler again after 30 s, then less often.
 *
 * So the pooler can only ever be an improvement: while it is missing, broken
 * or still starting, everything runs exactly as it did without it.
 *
 * Migrations (prisma.config.js reads DIRECT_URL), backups and postgres-exporter
 * never use the pooler. The pooler itself: infra/k8s/apps/pgbouncer.
 */

export type DatabaseRoute = 'direct' | 'pooler';

/** Re-check delays after a failed check: 30 s, 1 min, 2 min, then every 5 min. */
export const POOLER_RETRY_DELAYS_MS: readonly number[] = [30_000, 60_000, 120_000, 300_000];

/** How long a check may take to connect, and then to answer. */
const PROBE_TIMEOUT_MS = 5_000;

/**
 * pg-pool's error when every client in the pool stayed busy for
 * connectionTimeoutMillis. That's the app being busy, not the pooler failing,
 * so it is not a reason to leave the pooler.
 */
const POOL_QUEUE_TIMEOUT = 'timeout exceeded when trying to connect';

const HOST_PORT = /^([A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?):(\d{1,5})$/;
const POSTGRES_SCHEME = /^postgres(?:ql)?:\/\//i;

/**
 * DATABASE_URL with only its host and port replaced by the pooler's. The user,
 * password, database and parameters stay byte for byte as they were, so pg
 * reads them exactly as it reads the direct address.
 *
 * Null when the switch is off (unset or blank), when the value isn't host:port,
 * or when the address can't be pointed elsewhere safely: no host (a socket
 * path), several hosts, or a `host=` parameter (pg would use that instead).
 */
export function poolerConnectionString(
  databaseUrl: string,
  poolerHost: string | undefined
): string | null {
  const target = HOST_PORT.exec(poolerHost?.trim() ?? '');
  const scheme = POSTGRES_SCHEME.exec(databaseUrl);
  if (!target || !scheme) return null;

  const port = Number(target[2]);
  if (port < 1 || port > 65535) return null;

  const rest = databaseUrl.slice(scheme[0].length);
  const authorityEnd = rest.search(/[/?#]/);
  const authority = authorityEnd === -1 ? rest : rest.slice(0, authorityEnd);
  const tail = authorityEnd === -1 ? '' : rest.slice(authorityEnd);

  // The last '@' ends the user and password, as in URL parsing.
  const at = authority.lastIndexOf('@');
  const userinfo = authority.slice(0, at + 1);
  const host = authority.slice(at + 1);
  if (!host || host.includes(',') || /[?&]host=/i.test(tail)) return null;

  return `${scheme[0]}${userinfo}${target[1]}:${port}${tail}`;
}

type ProbeClient = Pick<Client, 'connect' | 'query' | 'end' | 'on'>;

/**
 * One short connection through the pooler. Passes only when the pooler lets
 * the app's user in AND its connections to Postgres carry the app's statement
 * limit, which PgBouncer's connect_query sets (pgbouncer.ini). A pooler that
 * answered without it would quietly lift the 30-second limit from every query.
 */
export async function probePooler(
  config: ClientConfig,
  expectedStatementTimeoutMs: number,
  createClient: (config: ClientConfig) => ProbeClient = (c) => new Client(c)
): Promise<void> {
  const probe = createClient({
    ...config,
    connectionTimeoutMillis: PROBE_TIMEOUT_MS,
    query_timeout: PROBE_TIMEOUT_MS,
  });
  // An 'error' event with no listener would crash the process.
  probe.on('error', () => undefined);
  try {
    await probe.connect();
    const { rows } = await probe.query<{ setting: string }>(
      "SELECT setting FROM pg_settings WHERE name = 'statement_timeout'"
    );
    const setting = rows[0]?.setting;
    if (setting !== String(expectedStatementTimeoutMs)) {
      throw new Error(
        `its Postgres connections have statement_timeout ${setting ?? '(unknown)'} ms, ` +
          `not ${expectedStatementTimeoutMs}: check connect_query in pgbouncer.ini`
      );
    }
  } finally {
    void probe.end().catch(() => undefined);
  }
}

interface RouterLog {
  info(message: string, meta?: Record<string, unknown>): unknown;
  warn(message: string, meta?: Record<string, unknown>): unknown;
  error(message: string, meta?: Record<string, unknown>): unknown;
}

export interface PoolRouterOptions {
  /** A client from the direct pool (today's connection). */
  connectDirect: () => Promise<PoolClient>;
  /** A client from the pool that connects through PgBouncer. */
  connectPooler: () => Promise<PoolClient>;
  /** Resolves when the pooler is usable (`probePooler`). */
  probe: () => Promise<void>;
  /** For logs: the DATABASE_POOLER_HOST value. Never a connection string (it holds the password). */
  label: string;
  log: RouterLog;
  /** Called with the route at start and on every change. */
  onRoute?: (route: DatabaseRoute) => void;
  /** Called each time a failed pooler connection sends the process back to direct. */
  onFallback?: () => void;
  retryDelaysMs?: readonly number[];
}

export interface PoolRouter {
  /** A client from whichever side is in use; falls back to direct when the pooler fails. */
  connect: () => Promise<PoolClient>;
  route: () => DatabaseRoute;
  /** Reports the starting route ('direct') and runs the first check. */
  start: () => void;
  /** Stops the re-checks (shutdown). */
  close: () => void;
}

const errorDetails = (err: unknown): { message: string; code?: string } => {
  const e = err as { message?: unknown; code?: unknown } | null | undefined;
  return {
    message: typeof e?.message === 'string' ? e.message : String(err),
    ...(typeof e?.code === 'string' ? { code: e.code } : {}),
  };
};

export function createPoolRouter(options: PoolRouterOptions): PoolRouter {
  const delays = options.retryDelaysMs?.length ? options.retryDelaysMs : POOLER_RETRY_DELAYS_MS;
  let route: DatabaseRoute = 'direct';
  let failedChecks = 0;
  let timer: NodeJS.Timeout | undefined;
  let checking = false;
  let closed = false;

  const setRoute = (next: DatabaseRoute): void => {
    route = next;
    options.onRoute?.(next);
  };

  const nextDelay = (): number => delays[Math.min(failedChecks, delays.length - 1)];

  const scheduleCheck = (delay: number): void => {
    if (closed || timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      void check();
    }, delay);
    // A pending re-check must never keep a finished script alive.
    timer.unref?.();
  };

  const check = async (): Promise<void> => {
    if (closed || checking || route === 'pooler') return;
    checking = true;
    try {
      await options.probe();
      if (closed) return;
      failedChecks = 0;
      setRoute('pooler');
      options.log.info(`Database connections now go through PgBouncer at ${options.label}`);
    } catch (err) {
      if (closed) return;
      const delay = nextDelay();
      failedChecks += 1;
      options.log.warn(
        `PgBouncer at ${options.label} is not usable, so the database is used directly; ` +
          `next check in ${Math.round(delay / 1000)} s`,
        { err: errorDetails(err), failedChecks }
      );
      scheduleCheck(delay);
    } finally {
      checking = false;
    }
  };

  const fallBack = (err: unknown): void => {
    setRoute('direct');
    failedChecks = 0;
    options.onFallback?.();
    const delay = nextDelay();
    failedChecks += 1;
    options.log.error(
      `A connection to PgBouncer at ${options.label} failed, so the database is used directly; ` +
        `next check in ${Math.round(delay / 1000)} s`,
      { err: errorDetails(err) }
    );
    scheduleCheck(delay);
  };

  return {
    connect: async () => {
      if (route === 'pooler') {
        try {
          return await options.connectPooler();
        } catch (err) {
          // Another checkout may have switched to direct while this one
          // waited: then just go direct too.
          if (route === 'pooler') {
            const busy = err instanceof Error && err.message === POOL_QUEUE_TIMEOUT;
            if (busy) throw err;
            fallBack(err);
          }
        }
      }
      return options.connectDirect();
    },
    route: () => route,
    start: () => {
      options.onRoute?.(route);
      void check();
    },
    close: () => {
      closed = true;
      if (timer) clearTimeout(timer);
      timer = undefined;
    },
  };
}

/**
 * Created only when the switch is on: an untouched gauge reads 0, which the
 * DatabasePoolerBypassed alert would take for "fell back to the database".
 */
export function poolerMetrics(): { inUse: promClient.Gauge; fallbacks: promClient.Counter } {
  const inUse =
    (promClient.register.getSingleMetric('db_pooler_in_use') as promClient.Gauge | undefined) ??
    new promClient.Gauge({
      name: 'db_pooler_in_use',
      help: '1: database connections go through PgBouncer; 0: straight to Postgres, PgBouncer not usable',
    });
  const fallbacks =
    (promClient.register.getSingleMetric('db_pooler_fallbacks_total') as
      | promClient.Counter
      | undefined) ??
    new promClient.Counter({
      name: 'db_pooler_fallbacks_total',
      help: 'Times a failed PgBouncer connection sent this process back to Postgres directly',
    });
  return { inUse, fallbacks };
}
