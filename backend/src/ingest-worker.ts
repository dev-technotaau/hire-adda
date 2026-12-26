import http from 'http';
import client from 'prom-client';
import type { Worker } from 'bullmq';
import { initTelemetry } from './config/telemetry';
import logger from './config/logger';
import { prisma } from './config/prisma';
import { redis } from './config/redis';
import { acquireLock, releaseLock, renewLock } from './utils/distributed-lock';
import { ensureDefaultMetrics } from './utils/default-metrics';
import { startHeapProfile } from './utils/heap-profile';
import { instrumentWorkers } from './utils/queue-metrics';

/**
 * The ingest-worker Deployment's entrypoint (dist/ingest-worker.js; free §3.1)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Runs only the external jobs engine's queues, so bulk feed parsing and
 * liveness checks stay out of the API pods. It never imports jobs/index.ts
 * (the API's job bootstrap). On boot it waits until the engine's migration
 * is applied (CD runs migrations before rolling images out, but this worker
 * must never run against an older schema). Scaling the Deployment to zero
 * stops all ingestion. Metrics and a health check on INGEST_METRICS_PORT.
 */

/** The newest migration the engine's code needs. */
const EXPECTED_MIGRATION = '20261227100000_ingest_websites';
const METRICS_PORT = Number(process.env.INGEST_METRICS_PORT ?? 9464);
const INSTANCE_LOCK = 'lock:ingest-worker:instance';

let workers: Worker[] = [];
let ready = false;
let shuttingDown = false;

async function waitForMigration(): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      const rows = await prisma.$queryRaw<Array<{ finished_at: Date | null }>>`
        SELECT finished_at FROM "_prisma_migrations"
        WHERE migration_name = ${EXPECTED_MIGRATION} AND rolled_back_at IS NULL`;
      if (rows.some((r) => r.finished_at)) return;
      logger.warn(
        `Ingest worker: waiting for migration ${EXPECTED_MIGRATION} (attempt ${attempt})`
      );
    } catch (err) {
      logger.warn(
        `Ingest worker: database not ready (${err instanceof Error ? err.message : err})`
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 15_000));
  }
}

function startMetricsServer(): http.Server {
  // Unprefixed, like the API's: the scrape job's labels tell the processes apart.
  ensureDefaultMetrics();
  const server = http.createServer(async (req, res) => {
    if (req.url === '/healthz') {
      res.statusCode = ready && !shuttingDown ? 200 : 503;
      res.end(ready ? 'ok' : 'starting');
      return;
    }
    if (req.url === '/metrics') {
      res.setHeader('Content-Type', client.register.contentType);
      res.end(await client.register.metrics());
      return;
    }
    res.statusCode = 404;
    res.end();
  });
  server.listen(METRICS_PORT, () => logger.info(`Ingest worker metrics on :${METRICS_PORT}`));
  return server;
}

async function main(): Promise<void> {
  initTelemetry();
  if (process.env.INGEST_HEAP_PROFILE_DIR) {
    await startHeapProfile(process.env.INGEST_HEAP_PROFILE_DIR);
  }
  const server = startMetricsServer();
  redis.on('end', () => {
    logger.error('Ingest worker: Redis connection ended; exiting so the pod restarts');
    process.exit(1);
  });
  await waitForMigration();
  await redis.ping();

  // One replica is the design; a second one (a rollout overlap) waits.
  let lock: string | null = null;
  while (!lock && !shuttingDown) {
    lock = await acquireLock(INSTANCE_LOCK, 60);
    if (!lock) await new Promise((resolve) => setTimeout(resolve, 15_000));
  }
  // renewLock and acquireLock never reject, and renewLock only renews a lock that is still
  // ours. A plain SET here was refused when Redis filled up, and the unhandled refusal killed
  // the process (31 restarts on 2 Nov 2026).
  const keepLock = async (held: string): Promise<void> => {
    if (await renewLock(INSTANCE_LOCK, held, 60)) return;
    // A freeze longer than the lock's minute lets it lapse: take it back if it's free.
    const again = await acquireLock(INSTANCE_LOCK, 60);
    if (again) lock = again;
    else logger.warn('Ingest worker: could not renew its instance lock');
  };
  const renew = setInterval(() => {
    if (lock) void keepLock(lock);
  }, 20_000);

  // The engine reads its feature flags (enableJobIngestion) from Firebase
  // Remote Config, which needs the Firebase app the API sets up at boot.
  await import('./config/firebase');

  const [
    { registerHousekeeping, abortStuckRuns, engineSummary },
    { createIngestWorkers },
    { backfillPrimaryDomains },
    { ensureEngineSeeds },
    { rememberContactedWebsites },
    { closeRequestLog, shipRequestLog },
  ] = await Promise.all([
    import('./ingest/housekeeping'),
    import('./ingest/workers'),
    import('./ingest/companies/resolve'),
    import('./ingest/seeds'),
    import('./ingest/known-websites'),
    import('./ingest/http/request-log'),
  ]);
  await ensureEngineSeeds();
  // Before anything can be asked: or every board's website would count as new
  await rememberContactedWebsites();
  // What a container that was restarted wrote down and hadn't stored
  void shipRequestLog();
  await abortStuckRuns().catch(() => 0);
  const registered = await registerHousekeeping();
  workers = createIngestWorkers();
  instrumentWorkers(workers);
  ready = true;
  logger.info(
    `Ingest worker started: ${workers.length} workers, ${registered} housekeeping jobs; ${await engineSummary()}`
  );
  void backfillPrimaryDomains().then(
    (n) => n && logger.info(`Filled the domain of ${n} registered companies`)
  );

  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`Ingest worker: ${signal}, finishing current jobs`);
    clearInterval(renew);
    const timer = setTimeout(() => process.exit(1), 60_000);
    await Promise.allSettled(workers.map((w) => w.close()));
    await closeRequestLog();
    if (lock) await releaseLock(INSTANCE_LOCK, lock);
    server.close();
    await prisma.$disconnect().catch(() => {});
    clearTimeout(timer);
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

// As in the API (server.ts): one failed fire-and-forget call must not take down the
// long runs in flight. Without this, Node exits on any unhandled rejection.
process.on('unhandledRejection', (reason: unknown) => {
  logger.error('Ingest worker: unhandled rejection', {
    err: reason instanceof Error ? reason.stack : reason,
  });
});

main().catch((err) => {
  logger.error('Ingest worker failed to start', { err: err instanceof Error ? err.stack : err });
  process.exit(1);
});
