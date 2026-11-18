import { Queue } from 'bullmq';
import { IngestTrigger } from '@prisma/client';
import { redis } from '../config/redis';
import logger from '../config/logger';

/**
 * The external jobs engine's queues (free-routes §3.1). The ingest-worker
 * Deployment runs their workers; the API pods only add jobs (Run now, the
 * push API, a re-check) and report the queues' sizes as metrics.
 *
 *   ingest-dispatch   repeatable housekeeping: the minute dispatcher, TTL
 *                     sweep, silent sources, notices, digests, retention…
 *   ingest-sync       one job per source or board run (fetch → pipeline)
 *   ingest-sync-slow  the runs that take long, moved here as they start, so they
 *                     never hold ingest-sync's slots (scheduler/lanes.ts)
 *   ingest-sync-person  a long run someone is waiting for: slots the schedule and
 *                     bulk actions can't take, so Run now doesn't wait behind them
 *   ingest-items      pushed and hand-entered items, warehouse bulk jobs, and
 *                     a consenting board's live jobs
 *   ingest-reconcile  confirming a suspect run, re-moderation after a rule change
 *   ingest-liveness   apply-link checks (dead-link sampler, re-checks)
 *   ingest-notice     employer notice emails and opt-out handling
 */

export const INGEST_QUEUES = {
  dispatch: 'ingest-dispatch',
  sync: 'ingest-sync',
  syncSlow: 'ingest-sync-slow',
  syncPerson: 'ingest-sync-person',
  items: 'ingest-items',
  reconcile: 'ingest-reconcile',
  liveness: 'ingest-liveness',
  notice: 'ingest-notice',
} as const;

function makeQueue(name: string, attempts: number): Queue {
  const queue = new Queue(name, {
    connection: redis,
    defaultJobOptions: {
      attempts,
      backoff: { type: 'exponential', delay: 30_000 },
      removeOnComplete: { age: 24 * 3600, count: 1000 },
      removeOnFail: { age: 7 * 24 * 3600 },
    },
  });
  queue.on('error', (err) => logger.error(`Queue ${name} error:`, err));
  return queue;
}

export const ingestDispatchQueue = makeQueue(INGEST_QUEUES.dispatch, 1);
// A run is idempotent per run row; a crashed run is marked ABORTED, not retried blindly.
export const ingestSyncQueue = makeQueue(INGEST_QUEUES.sync, 1);
export const ingestSyncSlowQueue = makeQueue(INGEST_QUEUES.syncSlow, 1);
export const ingestSyncPersonQueue = makeQueue(INGEST_QUEUES.syncPerson, 1);
export const ingestItemsQueue = makeQueue(INGEST_QUEUES.items, 3);
export const ingestReconcileQueue = makeQueue(INGEST_QUEUES.reconcile, 2);
export const ingestLivenessQueue = makeQueue(INGEST_QUEUES.liveness, 2);
export const ingestNoticeQueue = makeQueue(INGEST_QUEUES.notice, 3);

export const ALL_INGEST_QUEUES: Queue[] = [
  ingestDispatchQueue,
  ingestSyncQueue,
  ingestSyncSlowQueue,
  ingestSyncPersonQueue,
  ingestItemsQueue,
  ingestReconcileQueue,
  ingestLivenessQueue,
  ingestNoticeQueue,
];

/** Which of the sync queues a run is in (scheduler/lanes.ts). */
export type RunLane = 'fast' | 'slow' | 'person';

const LANE_QUEUES: Record<RunLane, Queue> = {
  fast: ingestSyncQueue,
  slow: ingestSyncSlowQueue,
  person: ingestSyncPersonQueue,
};

/**
 * A run's place in line, lowest first. `person`: someone asked for this run and is
 * waiting for it, so if it takes long it gets the person lane. `background`: asked
 * for in bulk or for later: ahead of the schedule, in the lanes the schedule uses.
 */
export const RUN_PRIORITY = { person: 1, background: 5, schedule: 10 } as const;

/** Someone asking for this many runs at once is waiting for them; more is a bulk action. */
export const FEW_RUNS = 3;

const WAITED_FOR: IngestTrigger[] = [
  IngestTrigger.MANUAL,
  IngestTrigger.RERUN,
  IngestTrigger.DRY_RUN,
];

export function runPriority(trigger: IngestTrigger): number {
  if (trigger === IngestTrigger.SCHEDULE) return RUN_PRIORITY.schedule;
  return WAITED_FOR.includes(trigger) ? RUN_PRIORITY.person : RUN_PRIORITY.background;
}

/** Enqueue a run (its row was created first; the job id makes it idempotent). */
export async function enqueueRun(
  runId: string,
  opts: { delayMs?: number; priority?: number } = {}
): Promise<void> {
  await ingestSyncQueue.add(
    'run',
    { runId },
    { jobId: `run-${runId}`, delay: opts.delayMs, priority: opts.priority }
  );
}

/**
 * Queue a run again (its first job id is spent): a lock was busy, it changes lane,
 * or someone has just asked for it.
 */
export async function requeueRun(
  runId: string,
  opts: { delayMs: number; lane: RunLane; priority: number }
): Promise<void> {
  await LANE_QUEUES[opts.lane].add(
    'run',
    { runId },
    { jobId: `run-${runId}-retry-${Date.now()}`, delay: opts.delayMs, priority: opts.priority }
  );
}

/**
 * The runs with a job waiting or in progress in any lane. By the job's data, because
 * each of a run's retries has its own job id. Throws when it can't read a queue, so
 * that a Redis failure never makes every run look lost.
 */
export async function runsInQueues(): Promise<Set<string>> {
  const lanes = await Promise.all(
    Object.values(LANE_QUEUES).map((queue) =>
      queue.getJobs(['active', 'waiting', 'delayed', 'prioritized', 'paused'])
    )
  );
  const runIds = new Set<string>();
  for (const job of lanes.flat()) {
    if (typeof job?.data?.runId === 'string') runIds.add(job.data.runId);
  }
  return runIds;
}
