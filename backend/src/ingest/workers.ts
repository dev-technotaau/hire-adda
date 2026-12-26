import { type Job } from 'bullmq';
import { Worker } from '../jobs/audited-worker';
import { redis } from '../config/redis';
import logger from '../config/logger';
import { FEW_RUNS, INGEST_QUEUES, type RunLane } from './queues';
import { runHousekeeping } from './housekeeping';
import { executeRun } from './runner/execute';
import { processBulkJob } from './warehouse/bulk';
import { reprocessRecords } from './warehouse/edit';
import { confirmSuspectRun } from './runner/suspect';
import { crawlAs } from './http/crawl-context';
import { checkLink } from './reconcile/liveness';
import { applyConsentToLiveJobs, sendNotice } from './notices/notices';
import { processInbound, type InboundJob } from './items';

/**
 * The ingest worker's BullMQ workers, one per engine queue. Started by the
 * ingest-worker entrypoint (or by the API's worker leader when
 * INGEST_WORKER_INLINE=true, for a single-process setup).
 */

function concurrency(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

/** A sync run: its queue is its lane, and the job remembers how it was asked for. */
const syncRun = (lane: RunLane) => async (job: Job<{ runId: string }>) =>
  executeRun(job.data.runId, lane, job.priority);

export function createIngestWorkers(): Worker[] {
  const workers: Worker[] = [
    new Worker(INGEST_QUEUES.dispatch, async (job: Job) => runHousekeeping(job.name), {
      connection: redis,
      concurrency: 4,
      lockDuration: 15 * 60_000,
    }),
    new Worker(INGEST_QUEUES.sync, syncRun('fast'), {
      connection: redis,
      concurrency: concurrency('INGEST_SYNC_CONCURRENCY', 4),
      lockDuration: 10 * 60_000,
    }),
    // Runs that take long (scheduler/lanes.ts): mostly waiting on a host's rate.
    new Worker(INGEST_QUEUES.syncSlow, syncRun('slow'), {
      connection: redis,
      concurrency: concurrency('INGEST_SLOW_SYNC_CONCURRENCY', 3),
      lockDuration: 10 * 60_000,
    }),
    // The same, when someone is waiting for the run: nothing else gets these slots.
    new Worker(INGEST_QUEUES.syncPerson, syncRun('person'), {
      connection: redis,
      concurrency: concurrency('INGEST_PERSON_SYNC_CONCURRENCY', FEW_RUNS),
      lockDuration: 10 * 60_000,
    }),
    new Worker(
      INGEST_QUEUES.items,
      async (job: Job) => {
        switch (job.name) {
          case 'bulk':
            return processBulkJob(job.data.bulkJobId);
          case 'reprocess':
            return reprocessRecords(job.data.linkIds as string[], job.data.actorId ?? null);
          case 'consented':
            return applyConsentToLiveJobs(job.data.boardId as string);
          case 'push':
            return processInbound({
              sourceId: job.data.sourceId,
              mode: job.data.mode,
              jobs: job.data.jobs as InboundJob[],
              closeIds: job.data.closeIds,
              trigger: job.data.trigger,
              actorId: job.data.actorId ?? null,
            });
          default:
            logger.warn(`Unknown ingest-items job ${job.name}`);
            return null;
        }
      },
      { connection: redis, concurrency: 2, lockDuration: 15 * 60_000 }
    ),
    new Worker(
      INGEST_QUEUES.reconcile,
      async (job: Job) => {
        if (job.name === 'confirm-suspect') {
          return confirmSuspectRun(job.data.runId, job.data.actorId);
        }
        logger.warn(`Unknown ingest-reconcile job ${job.name}`);
        return null;
      },
      { connection: redis, concurrency: 1, lockDuration: 15 * 60_000 }
    ),
    new Worker(
      INGEST_QUEUES.liveness,
      async (job: Job<{ linkId: string }>) =>
        crawlAs({ purpose: 'link-check' }, () => checkLink(job.data.linkId)),
      {
        connection: redis,
        concurrency: concurrency('INGEST_LIVENESS_CONCURRENCY', 4),
        lockDuration: 2 * 60_000,
      }
    ),
    new Worker(
      INGEST_QUEUES.notice,
      async (job: Job<{ noticeId: string }>) => sendNotice(job.data.noticeId),
      {
        connection: redis,
        concurrency: 2,
        lockDuration: 2 * 60_000,
        // A batch approval queues hundreds at once, and mail systems open the links
        // in a message as it arrives: 444 in ten minutes brought ~20 requests a
        // second of full page loads and took both website pods down (30 Oct 2026).
        limiter: { max: concurrency('INGEST_NOTICES_PER_MINUTE', 6), duration: 60_000 },
      }
    ),
  ];
  for (const worker of workers) {
    worker.on('failed', (job, err) => {
      logger.error(`Ingest job ${worker.name}/${job?.name} failed: ${err.message}`);
    });
    worker.on('error', (err) => logger.error(`Ingest worker ${worker.name} error: ${err.message}`));
  }
  return workers;
}
