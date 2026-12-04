import type { Job } from 'bullmq';
import { Worker } from './audited-worker';
import { redis } from '../config/redis';
import logger from '../config/logger';
import { COMMUNITY_QUEUE_NAME, type CommunityJob, type CommunityJobData } from './community.queue';

/** Run a job by its name. Each part of the feed is loaded only when it's needed. */
async function run(name: CommunityJob, data: CommunityJobData[CommunityJob]): Promise<unknown> {
  switch (name) {
    case 'check-media': {
      const { checkUpload } = await import('../community/uploads');
      return checkUpload((data as CommunityJobData['check-media']).mediaId);
    }
    case 'share-images': {
      const { makeShareImages } = await import('../community/share-images');
      return makeShareImages((data as CommunityJobData['share-images']).postId);
    }
    case 'read-import': {
      const { readImport } = await import('../community/imports/read');
      return readImport((data as CommunityJobData['read-import']).importId);
    }
    case 'run-import': {
      const { runImport } = await import('../community/imports/run');
      return runImport((data as CommunityJobData['run-import']).importId);
    }
    case 'undo-import': {
      const { undoImport } = await import('../community/imports/run');
      const { importId, after } = data as CommunityJobData['undo-import'];
      return undoImport(importId, after);
    }
    default:
      // A newer version's job, seen by an older pod during a deploy: it's tried again
      throw new Error(`Unknown community job: ${String(name)}`);
  }
}

async function giveUp(name: CommunityJob, data: CommunityJobData[CommunityJob]): Promise<unknown> {
  switch (name) {
    case 'check-media': {
      const { giveUpUpload } = await import('../community/uploads');
      return giveUpUpload((data as CommunityJobData['check-media']).mediaId);
    }
    case 'read-import': {
      const { giveUpReading } = await import('../community/imports/read');
      return giveUpReading((data as CommunityJobData['read-import']).importId);
    }
    case 'run-import': {
      const { skipAfterErrors } = await import('../community/imports/run');
      return skipAfterErrors((data as CommunityJobData['run-import']).importId);
    }
    case 'undo-import': {
      const { finishUndo } = await import('../community/imports/run');
      return finishUndo((data as CommunityJobData['undo-import']).importId);
    }
    default:
      return undefined;
  }
}

/** The community feed's longer work (community.queue.ts), two at a time. */
export function createCommunityWorker(): Worker {
  const worker = new Worker(
    COMMUNITY_QUEUE_NAME,
    (job: Job) => run(job.name as CommunityJob, job.data as CommunityJobData[CommunityJob]),
    {
      connection: redis,
      concurrency: 2,
      // Reading a large PDF, or copying a 100 MB video, takes a while
      lockDuration: 600_000,
    }
  );

  worker.on('failed', (job, err) => {
    logger.error(`Community job ${job?.id} (${job?.name}) failed: ${err.message}`);
    // After its last try, whoever is waiting is told, instead of it stopping for good
    if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) {
      giveUp(job.name as CommunityJob, job.data as CommunityJobData[CommunityJob]).catch(
        (e: unknown) =>
          logger.error(`Community job ${job.id} (${job.name}) couldn’t be given up`, {
            err: e instanceof Error ? e.message : e,
          })
      );
    }
  });

  return worker;
}
