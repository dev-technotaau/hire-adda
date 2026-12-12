/**
 * The AI agent events are kept RETENTION_DAYS (11 Dec 2026): the nightly
 * `agent-events-prune` job (jobs/agent-traffic.queue.ts) removes older ones,
 * PRUNE_BATCH at a time so no delete holds the table for long.
 */
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { RETENTION_DAYS } from './catalog';

const DAY_MS = 24 * 60 * 60 * 1000;
const PRUNE_BATCH = 10_000;
/** At most this many batches a night (2 million events) */
const MAX_BATCHES = 200;

/** Remove the events older than the retention; how many went */
export async function pruneAgentEvents(now = new Date()): Promise<number> {
  const before = new Date(now.getTime() - RETENTION_DAYS * DAY_MS);
  let removed = 0;
  for (let i = 0; i < MAX_BATCHES; i++) {
    const n = await prisma.$executeRaw`
      DELETE FROM "AgentEvent"
      WHERE "id" IN (
        SELECT "id" FROM "AgentEvent" WHERE "at" < ${before} ORDER BY "id" LIMIT ${PRUNE_BATCH}
      )`;
    removed += n;
    if (n < PRUNE_BATCH) break;
  }
  if (removed > 0) {
    logger.info(`agent-events-prune: removed ${removed} events older than ${RETENTION_DAYS} days`);
  }
  return removed;
}
