import type { Job } from 'bullmq';
import { Prisma } from '@prisma/client';
import { redis } from '../config/redis';
import logger from '../config/logger';

/**
 * Flush Redis view counters to the database in batch.
 * Runs every 5 minutes via the scheduler queue.
 *
 * Written with raw SQL on purpose (task 0.10): `prisma.jobPost.update` bumps
 * `@updatedAt`, so every viewed job looked freshly modified. `updatedAt`
 * drives the sitemap's `lastmod` and the search catch-up, and a view is not a
 * content change. (The search-sync trigger already ignores `views`.) One
 * statement per batch of keys; a job deleted meanwhile simply matches no row.
 */
export async function handleViewCounterFlush(_job: Job): Promise<{ flushed: number }> {
  const prisma = (await import('../config/prisma')).prisma;
  let flushed = 0;
  let cursor = '0';

  do {
    const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', 'job:views:*', 'COUNT', 100);
    cursor = nextCursor;

    const batch: Array<{ key: string; jobId: string; count: number }> = [];
    for (const key of keys) {
      try {
        // Atomically get and delete — GETDEL available in Redis 6.2+
        const countStr = (await redis.call('GETDEL', key)) as string | null;
        if (!countStr) continue;
        const count = parseInt(countStr, 10);
        if (count > 0) batch.push({ key, jobId: key.replace('job:views:', ''), count });
      } catch (error) {
        logger.debug(`Failed to read view counter ${key}:`, error);
      }
    }
    if (batch.length === 0) continue;

    try {
      await prisma.$executeRaw`
        UPDATE "JobPost" AS j
        SET "views" = j."views" + v.n
        FROM (VALUES ${Prisma.join(
          batch.map((b) => Prisma.sql`(${b.jobId}, ${b.count}::int)`)
        )}) AS v(id, n)
        WHERE j."id" = v.id`;
      flushed += batch.length;
    } catch (error) {
      // Put the counts back so the next run adds them instead of losing them.
      logger.warn('View counter flush failed; counts restored for the next run', error);
      for (const b of batch) await redis.incrby(b.key, b.count).catch(() => {});
    }
  } while (cursor !== '0');

  if (flushed > 0) {
    logger.info(`Flushed view counters for ${flushed} jobs`);
  }
  return { flushed };
}
