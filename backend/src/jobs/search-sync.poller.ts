import logger from '../config/logger';
import { recordSyncBacklog } from '../services/search-sync';

/**
 * Applies the database's search-sync notes on the worker leader every couple
 * of seconds (services/search-sync.ts). Polling a small indexed table costs
 * next to nothing, and it catches changes from every source — including ones
 * made while no instance was running. After a failed run it backs off, up to
 * a minute, and the notes wait.
 */

const POLL_MS = 2_000;
const MAX_BACKOFF_MS = 60_000;
const BACKLOG_EVERY_MS = 30_000;
const ERROR_LOG_EVERY_MS = 60_000;

let running = false;
let timer: NodeJS.Timeout | null = null;
let inFlight: Promise<void> | null = null;
let failures = 0;
let lastErrorLogAt = 0;
let lastBacklogAt = 0;

async function tick(): Promise<void> {
  try {
    const { searchService } = await import('../services/search.service');
    const applied = await searchService.drainSync();
    if (failures > 0) logger.info(`Search sync recovered after ${failures} failed run(s)`);
    failures = 0;
    if (applied >= 100) logger.info(`Search sync: applied ${applied} database change(s)`);
  } catch (err) {
    failures++;
    if (Date.now() - lastErrorLogAt >= ERROR_LOG_EVERY_MS) {
      lastErrorLogAt = Date.now();
      logger.error(`Search sync failed (${failures} run(s) in a row) — changes stay queued`, err);
    }
  }
  if (Date.now() - lastBacklogAt >= BACKLOG_EVERY_MS) {
    lastBacklogAt = Date.now();
    await recordSyncBacklog().catch(() => {});
  }
}

function scheduleNext(): void {
  if (!running) return;
  const delay = failures === 0 ? POLL_MS : Math.min(POLL_MS * 2 ** failures, MAX_BACKOFF_MS);
  timer = setTimeout(() => {
    inFlight = tick().finally(() => {
      inFlight = null;
      scheduleNext();
    });
  }, delay);
}

/** Start applying search-sync notes. Worker leader only. */
export function startSearchSyncPoller(): void {
  if (running) return;
  running = true;
  scheduleNext();
  logger.info('Search sync poller started');
}

/** Stop polling; resolves once a run in progress has finished. */
export async function stopSearchSyncPoller(): Promise<void> {
  running = false;
  if (timer) clearTimeout(timer);
  timer = null;
  await inFlight;
}
