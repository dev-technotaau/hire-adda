import type { Job } from 'bullmq';
import { countJobVisits } from '../analytics/job-visits';
import logger from '../config/logger';
import { redis } from '../config/redis';

const DAY_S = 24 * 60 * 60;
/** Set for a day once every job was counted */
export const ALL_COUNTED_KEY = 'job-visits:all-counted';
/** How far back a job was opened to be counted again: a visit can prove someone's later */
const LATELY_MS = 2 * DAY_S * 1000;

/**
 * Keeps `JobPost.views` at each job's visits (analytics/job-visits.ts): of the
 * jobs opened lately, and once a day of every job, since a visitor who joins
 * the company later takes their visits with them.
 */
export async function handleJobVisits(
  _job: Job,
  now = Date.now()
): Promise<{ changed: number; every: boolean }> {
  const every = !(await redis.get(ALL_COUNTED_KEY));
  const changed = await countJobVisits(every ? undefined : new Date(now - LATELY_MS));
  if (every) await redis.set(ALL_COUNTED_KEY, new Date(now).toISOString(), 'EX', DAY_S);
  if (changed > 0) {
    logger.info(`Job visits counted: ${changed} jobs changed${every ? ' (every job)' : ''}`);
  }
  return { changed, every };
}
