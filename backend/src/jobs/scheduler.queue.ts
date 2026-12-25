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
    // Bounded, not `false`. Failed jobs are worth keeping to diagnose a bad
    // run, but `false` keeps them FOREVER — in Redis, the one datastore here
    // with no retention story and the tightest memory budget. A week and a
    // thousand jobs is enough to investigate anything anyone will actually
    // investigate.
    removeOnFail: { age: 7 * 24 * 3600, count: 1000 },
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
 * Recurring jobs taken out of the code; startup deletes them from Redis. When
 * you remove a `scheduleRecurring` call, add its name here.
 *
 * A scheduler that is neither declared nor listed here is left alone. During a
 * rolling deploy it is usually a job a newer version has just added, and an
 * older pod deleting it would leave it unscheduled until the next restart.
 */
export const RETIRED_RECURRING_JOBS: ReadonlySet<string> = new Set<string>([
  // The in-app database backup (18 Dec 2026). It wrote full pg_dumps to
  // backups/db/ in the app's R2 bucket, which assets.hireadda.in serves
  // publicly, under keys anyone could predict from the date. The database's
  // nightly copy is the Kubernetes CronJob db-backup, into the private backup
  // bucket (infra/k8s/apps/cronjobs/db-backup.yaml). backup-cleanup pruned
  // those public copies.
  'db-backup',
  'backup-cleanup',
  // The counter of signed-in openings of a job's page (25 Dec 2026):
  // `count-job-visits` counts its visits from the visitor records instead.
  'flush-view-counters',
]);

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
 * Make Redis match the declared recurring jobs: upsert each one, and delete
 * the retired ones. Returns the schedulers this version doesn't know, which
 * it leaves in place (see RETIRED_RECURRING_JOBS).
 *
 * It replaces a startup step that deleted every repeatable job after the
 * queue files had already registered theirs, which left no cron job scheduled
 * from 25 Feb to Oct 2026.
 */
export async function syncRecurringJobs(): Promise<{
  registered: number;
  removed: number;
  unknown: string[];
}> {
  for (const [name, { pattern, opts }] of recurringJobs) {
    await schedulerQueue.upsertJobScheduler(name, { pattern }, { name, data: {}, opts });
  }

  let removed = 0;
  const unknown: string[] = [];
  for (const scheduler of await schedulerQueue.getJobSchedulers()) {
    if (recurringJobs.has(scheduler.key)) continue;
    if (!RETIRED_RECURRING_JOBS.has(scheduler.name)) {
      unknown.push(scheduler.key);
      continue;
    }
    // Schedulers go by id; repeatable jobs from before them, by their key.
    const gone =
      (await schedulerQueue.removeJobScheduler(scheduler.key)) ||
      (await schedulerQueue.removeRepeatableByKey(scheduler.key));
    if (gone) {
      removed++;
      logger.info(`Removed retired recurring job: ${scheduler.name} (${scheduler.key})`);
    }
  }
  return { registered: recurringJobs.size, removed, unknown };
}
