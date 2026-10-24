import type { Job } from 'bullmq';
import logger from '../config/logger';
import { prisma } from '../config/prisma';

/**
 * Prune `JobCandidateMatch` rows of jobs that ended more than 30 days ago
 * (external-jobs-integration-scope.md §8 row 22).
 *
 * Matching stores one row per job and candidate, and nothing removed them:
 * once a job is closed or expired its rows only record notifications that
 * went out long ago. Rows go in batches so no single statement holds locks
 * for long; an unfinished run carries on tomorrow.
 */
const BATCH_SIZE = 5000;
const RUN_BUDGET_MS = 4 * 60_000;
const RETENTION_DAYS = 30;

export async function handleJobMatchRetention(
  job: Job
): Promise<{ deleted: number; more: boolean }> {
  const cutoff = new Date(Date.now() - RETENTION_DAYS * 86_400_000);
  const started = Date.now();
  let deleted = 0;

  logger.info(`Pruning job matches of jobs ended before ${cutoff.toISOString()}, job ${job.id}`);
  for (;;) {
    // `closedAt` is stamped by every path that ends a job (task 0.4); older
    // rows fall back to the job's last update.
    const n = await prisma.$executeRaw`
      DELETE FROM "JobCandidateMatch"
      WHERE "id" IN (
        SELECT m."id" FROM "JobCandidateMatch" m
        JOIN "JobPost" j ON j."id" = m."jobId"
        WHERE j."status"::text IN ('CLOSED', 'EXPIRED')
          AND COALESCE(j."closedAt", j."updatedAt") < ${cutoff}
        LIMIT ${BATCH_SIZE}
      )`;
    deleted += n;
    if (n < BATCH_SIZE) break;
    if (Date.now() - started > RUN_BUDGET_MS) {
      logger.info(
        `Job match retention: ${deleted} deleted, time budget used; tomorrow's run continues`
      );
      return { deleted, more: true };
    }
  }
  logger.info(`Job match retention: ${deleted} match row(s) of ended jobs deleted`);
  return { deleted, more: false };
}
