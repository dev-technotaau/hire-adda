import type { Job } from 'bullmq';
import logger from '../config/logger';
import { prisma } from '../config/prisma';

/**
 * Prune the `KafkaEvent` replay store (task 0.12).
 *
 * Every Kafka publish also stores the full payload as a row, for replays and
 * the super-admin event viewer, and nothing pruned it: by October 2026 it was
 * the largest table (15 MB of a 39 MB database, 98% search events). External
 * jobs would add rows by the thousand, so rows older than the retention window
 * (default 30 days, `KAFKA_EVENT_RETENTION_DAYS`) are deleted, in batches so
 * no single statement holds locks for long.
 */
const BATCH_SIZE = 5000;
const RUN_BUDGET_MS = 4 * 60_000;

function retentionDays(): number {
  const days = Number(process.env.KAFKA_EVENT_RETENTION_DAYS ?? 30);
  return Number.isFinite(days) && days >= 1 ? Math.floor(days) : 30;
}

export async function handleKafkaEventRetention(
  job: Job
): Promise<{ deleted: number; more: boolean }> {
  const days = retentionDays();
  const cutoff = new Date(Date.now() - days * 86_400_000);
  const started = Date.now();
  let deleted = 0;

  logger.info(
    `Pruning Kafka events older than ${days} days (${cutoff.toISOString()}), job ${job.id}`
  );
  for (;;) {
    // `publishedAt` (indexed) is stamped with `createdAt` when the row is stored.
    const n = await prisma.$executeRaw`
      DELETE FROM "KafkaEvent"
      WHERE "id" IN (
        SELECT "id" FROM "KafkaEvent" WHERE "publishedAt" < ${cutoff} LIMIT ${BATCH_SIZE}
      )`;
    deleted += n;
    if (n < BATCH_SIZE) break;
    if (Date.now() - started > RUN_BUDGET_MS) {
      logger.info(
        `Kafka event retention: ${deleted} deleted, time budget used; tomorrow's run continues`
      );
      return { deleted, more: true };
    }
  }
  logger.info(`Kafka event retention: ${deleted} event(s) older than ${days} days deleted`);
  return { deleted, more: false };
}
