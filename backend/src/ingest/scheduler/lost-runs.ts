import { IngestRunStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { requeueRun, runPriority, runsInQueues } from '../queues';

/**
 * How long a queued run can go without a job before it counts as lost. Its row is
 * written just before its job, and a busy lock puts it back the same way, so a run
 * caught between the two isn't lost.
 */
export const LOST_RUN_AFTER_MS = 15 * 60_000;

/**
 * Queued runs whose job is gone go back in line. A run's row is written before its
 * job, so a job that couldn't be added, or that failed for good, leaves a row saying
 * QUEUED with nothing behind it (Redis refusing writes on 2 Nov 2026: 10 boards).
 * `createRun` takes that row for a run already waiting, so its board never ran again,
 * and the row held one of its source's run slots.
 */
export async function requeueLostRuns(): Promise<number> {
  const waiting = await prisma.jobIngestRun.findMany({
    where: {
      status: IngestRunStatus.QUEUED,
      startedAt: { lt: new Date(Date.now() - LOST_RUN_AFTER_MS) },
    },
    select: { id: true, trigger: true },
  });
  if (waiting.length === 0) return 0;
  const inQueue = await runsInQueues();
  const lost = waiting.filter((run) => !inQueue.has(run.id));
  for (const run of lost) {
    await requeueRun(run.id, { delayMs: 0, lane: 'fast', priority: runPriority(run.trigger) });
  }
  if (lost.length > 0) {
    logger.warn(`Ingest: ${lost.length} queued run(s) had lost their job and went back in line`);
  }
  return lost.length;
}
