import { Queue, type JobsOptions } from 'bullmq';
import { redis } from '../config/redis';
import logger from '../config/logger';

/**
 * Combined scheduler queue for all periodic/cron jobs.
 * Instead of 8 separate queues (each requiring its own Worker + blocking
 * Redis connection), all periodic tasks funnel through this single queue
 * with distinct job names. One Worker processes them all, cutting Redis
 * connections from 8 → 1 (critical for Redis Cloud free-tier limits).
 */
export const SCHEDULER_QUEUE_NAME = 'scheduler-queue';

export const schedulerQueue = new Queue(SCHEDULER_QUEUE_NAME, {
  connection: redis,
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 5000,
    },
    removeOnComplete: true,
    removeOnFail: false,
  },
});

schedulerQueue.on('error', (err) => {
  logger.error('Scheduler Queue Error:', err);
});

logger.info(`Scheduler Queue initialized: ${SCHEDULER_QUEUE_NAME}`);

/** Per-run options a recurring job may override (the queue defaults cover the rest). */
type RecurringJobOptions = Pick<
  JobsOptions,
  'attempts' | 'backoff' | 'removeOnComplete' | 'removeOnFail'
>;

const recurringJobs = new Map<string, { pattern: string; opts?: RecurringJobOptions }>();

/**
 * Declare a recurring job on the scheduler queue. The `*.queue.ts` files call
 * this when imported; `syncRecurringJobs` registers them once the app starts.
 * The job name doubles as the scheduler id, so a changed pattern replaces the
 * old schedule instead of running beside it.
 */
export function scheduleRecurring(name: string, pattern: string, opts?: RecurringJobOptions): void {
  recurringJobs.set(name, { pattern, opts });
}

/**
 * Make Redis match the declared recurring jobs: upsert each one, then remove
 * any scheduler (or pre-scheduler repeatable job) no longer declared.
 *
 * It replaces a startup step that deleted every repeatable job after the
 * queue files had already registered theirs, which left no cron job scheduled
 * from 25 Feb to Oct 2026.
 */
export async function syncRecurringJobs(): Promise<{ registered: number; removed: number }> {
  for (const [name, { pattern, opts }] of recurringJobs) {
    await schedulerQueue.upsertJobScheduler(name, { pattern }, { name, data: {}, opts });
  }

  let removed = 0;
  for (const scheduler of await schedulerQueue.getJobSchedulers()) {
    if (recurringJobs.has(scheduler.key)) continue;
    // Schedulers go by id; repeatable jobs from before them, by their key.
    const gone =
      (await schedulerQueue.removeJobScheduler(scheduler.key)) ||
      (await schedulerQueue.removeRepeatableByKey(scheduler.key));
    if (gone) {
      removed++;
      logger.info(`Removed recurring job no longer declared: ${scheduler.name} (${scheduler.key})`);
    }
  }
  return { registered: recurringJobs.size, removed };
}
