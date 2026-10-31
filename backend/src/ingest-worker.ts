import fs from 'fs';
import http from 'http';
import path from 'path';
import client from 'prom-client';
import type { Worker } from 'bullmq';
import { initTelemetry } from './config/telemetry';
import logger from './config/logger';
import { prisma } from './config/prisma';
import { redis } from './config/redis';
import { acquireLock, releaseLock } from './utils/distributed-lock';
import { ensureDefaultMetrics } from './utils/default-metrics';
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
const EXPECTED_MIGRATION = '20261022120000_external_jobs';
const METRICS_PORT = Number(process.env.INGEST_METRICS_PORT ?? 9464);
const INSTANCE_LOCK = 'lock:ingest-worker:instance';

let workers: Worker[] = [];
let ready = false;
let shuttingDown = false;

/**
 * Node writes a heap snapshot as the heap nears its limit (NODE_OPTIONS in the
 * manifest), so each crash leaves one, over a gigabyte for a full heap, and going
 * over the volume's size limit gets the pod evicted. Keep the newest, and say so.
 */
function pruneHeapSnapshots(): void {
  const dir = process.env.INGEST_HEAP_SNAPSHOT_DIR;
  if (!dir) return;
  try {
    const snapshots = fs
      .readdirSync(dir)
      .filter((name) => name.endsWith('.heapsnapshot'))
      .map((name) => ({ name, at: fs.statSync(path.join(dir, name)).mtimeMs }))
      .sort((a, b) => b.at - a.at);
    for (const { name } of snapshots.slice(1)) fs.rmSync(path.join(dir, name), { force: true });
    if (snapshots[0]) {
      logger.warn(`Heap snapshot from an earlier crash: ${path.join(dir, snapshots[0].name)}`);
    }
  } catch (err) {
    logger.warn(`Couldn't check ${dir} (${err instanceof Error ? err.message : err})`);
  }
}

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
  pruneHeapSnapshots();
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
  const renew = setInterval(() => {
    if (lock) void redis.set(INSTANCE_LOCK, lock, 'EX', 60, 'XX');
  }, 20_000);

  // The engine reads its feature flags (enableJobIngestion) from Firebase
  // Remote Config, which needs the Firebase app the API sets up at boot.
  await import('./config/firebase');

  const [
    { registerHousekeeping, abortStuckRuns, engineSummary },
    { createIngestWorkers },
    { backfillPrimaryDomains },
    { ensureEngineSeeds },
  ] = await Promise.all([
    import('./ingest/housekeeping'),
    import('./ingest/workers'),
    import('./ingest/companies/resolve'),
    import('./ingest/seeds'),
  ]);
  await ensureEngineSeeds();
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
    if (lock) await releaseLock(INSTANCE_LOCK, lock);
    server.close();
    await prisma.$disconnect().catch(() => {});
    clearTimeout(timer);
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  logger.error('Ingest worker failed to start', { err: err instanceof Error ? err.stack : err });
  process.exit(1);
});
