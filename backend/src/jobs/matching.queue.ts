import { Queue } from 'bullmq';
import { redis } from '../config/redis';
import logger from '../config/logger';

export const MATCHING_QUEUE_NAME = 'matching-queue';

export const matchingQueue = new Queue(MATCHING_QUEUE_NAME, {
  connection: redis,
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 1000,
    },
    removeOnComplete: true,
    removeOnFail: false,
  },
});

matchingQueue.on('error', (err) => {
  logger.error('Matching Queue Error:', err);
});

/**
 * How long candidate matching waits after the last profile save. A save inside
 * the window pushes the pending run back, so a profile edited in several goes
 * is matched once, after the last save.
 */
const MATCH_JOBS_DEBOUNCE_MS = Number(process.env.MATCH_JOBS_DEBOUNCE_MS ?? 2 * 60 * 1000);

/**
 * The one place candidate-side matching (`match-jobs`) is queued.
 *
 * Debounced per candidate with BullMQ deduplication: `replace` swaps a still
 * pending run for a fresh one (restarting the delay), and `keepLastIfActive`
 * holds a save that lands while a run is in progress and starts it once that
 * run finishes — never two runs for one candidate at once, and never a lost
 * save.
 */
export function enqueueCandidateMatching(userId: string) {
  return matchingQueue.add(
    'match-jobs',
    { userId },
    {
      delay: MATCH_JOBS_DEBOUNCE_MS,
      deduplication: { id: `match-jobs-${userId}`, replace: true, keepLastIfActive: true },
    }
  );
}

logger.info(`Matching Queue initialized: ${MATCHING_QUEUE_NAME}`);
