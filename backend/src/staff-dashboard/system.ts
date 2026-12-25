/**
 * How the systems are: the dashboard's short answer, and the System page's
 * full one (super admins; routes/admin.routes.ts).
 */
import { prisma } from '../config/prisma';
import { kafka } from '../config/kafka';
import { AppError } from '../exceptions';
import {
  databaseUp,
  kafkaHealth,
  redisHealth,
  searchUp,
  withinLimit,
  type KafkaHealth,
} from '../services/system-health';

/** `behind`: it runs, with a backlog; `off`: switched off on purpose */
export type Working = 'up' | 'behind' | 'down' | 'off';

export interface SystemState {
  database: Working;
  search: Working;
  cache: Working;
  events: Working;
}

const CHECK_LIMIT_MS = 3_000;

const upOrDown = async (check: Promise<boolean>): Promise<Working> =>
  (await withinLimit(check, CHECK_LIMIT_MS)) ? 'up' : 'down';

function eventsState(k: KafkaHealth): Working {
  if (!kafka) return 'off';
  if (!k.connected || !k.consuming) return 'down';
  return k.healthy ? 'up' : 'behind';
}

export async function systemState(): Promise<SystemState> {
  const [database, search, events] = await Promise.all([
    upOrDown(databaseUp()),
    upOrDown(searchUp()),
    kafkaHealth(),
  ]);
  const cache = redisHealth();
  return {
    database,
    search,
    cache: cache === 'disabled' ? 'off' : cache,
    events: eventsState(events),
  };
}

const startedAt = new Date(Date.now() - process.uptime() * 1000).toISOString();

// ── Jobs that failed ──────────────────────────────────────────────────────
// The queue monitor (/admin/queues) is on the API's own address, where the
// website's sign-in cookie never goes: opened from the dashboard it only said
// "Not authorized". So the System page lists failures itself.

export interface FailedJob {
  id: string;
  name: string;
  reason: string;
  attempts: number;
  failedAt: string | null;
}

const FAILURES_SHOWN = 20;

async function queueOr404(name: string) {
  const { queueNamed } = await import('../jobs/worker-leader');
  const queue = queueNamed(name);
  if (!queue) throw new AppError('No such queue', 404, 'NOT_FOUND');
  return queue;
}

/** A queue's latest failures and why. Not what each job carried: that's people's details. */
export async function failedJobs(queueName: string): Promise<FailedJob[]> {
  const queue = await queueOr404(queueName);
  const { withRedisTimeout } = await import('../jobs/worker-leader');
  const jobs = await withRedisTimeout(queue.getFailed(0, FAILURES_SHOWN - 1));
  return jobs.filter(Boolean).map((job) => ({
    id: String(job.id),
    name: job.name,
    reason: (job.failedReason ?? '').split('\n')[0].slice(0, 300) || 'No reason was recorded',
    attempts: job.attemptsMade,
    failedAt: job.finishedOn ? new Date(job.finishedOn).toISOString() : null,
  }));
}

/** Put a failed job back in its queue: it runs again, with whatever it sends */
export async function retryFailedJob(queueName: string, jobId: string): Promise<void> {
  const queue = await queueOr404(queueName);
  const job = await queue.getJob(jobId);
  if (!job || !(await job.isFailed())) {
    throw new AppError('This job is no longer in the failed list', 404, 'NOT_FOUND');
  }
  await job.retry();
}

/** Everything on the System page but the dead letters' own list */
export async function systemReport() {
  // Loaded here: the job queues bring every worker with them
  const { getQueueSnapshots } = await import('../jobs/worker-leader');
  const [database, search, events, queues, deadLetters] = await Promise.all([
    upOrDown(databaseUp()),
    upOrDown(searchUp()),
    kafkaHealth(),
    getQueueSnapshots(),
    prisma.kafkaDlqMessage.count({ where: { replayed: false } }).catch(() => null),
  ]);
  const cache = redisHealth();
  const checks: SystemState = {
    database,
    search,
    cache: cache === 'disabled' ? 'off' : cache,
    events: eventsState(events),
  };
  return {
    checks,
    /** The copy of the server that answered */
    server: {
      startedAt,
      memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      node: process.version,
    },
    events: { lag: events.lag, totalLag: events.connected ? events.totalLag : null },
    /** Events that couldn't be handled and wait for someone; null: couldn't be counted */
    deadLetters,
    queues,
    checkedAt: new Date().toISOString(),
  };
}
