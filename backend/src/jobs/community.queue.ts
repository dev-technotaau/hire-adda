import { Queue } from 'bullmq';
import { redis } from '../config/redis';
import logger from '../config/logger';
import { scheduleRecurring } from './scheduler.queue';

/**
 * The community feed's background work (src/community, 30 Nov 2026).
 *
 * Its queue holds the longer work: checking uploads, making share pictures,
 * and Bulk Post. Each job can run twice safely, since it reads what's still
 * to do from the database. A Bulk Post batch makes a few
 * posts in each job and queues the next, so an upload someone is waiting for
 * never waits for a whole batch.
 */
export const COMMUNITY_QUEUE_NAME = 'community-queue';

export interface CommunityJobData {
  'check-media': { mediaId: string };
  'share-images': { postId: string };
  'read-import': { importId: string };
  'run-import': { importId: string };
  /** `after`: the last post the job before this one moved to Trash */
  'undo-import': { importId: string; after: string | null };
}

export type CommunityJob = keyof CommunityJobData;

/** Lower goes first: what someone is watching, before what can wait */
export const PRIORITY: Record<CommunityJob, number> = {
  'check-media': 1,
  'read-import': 2,
  'share-images': 3,
  'run-import': 4,
  'undo-import': 4,
};

export const communityQueue = new Queue(COMMUNITY_QUEUE_NAME, {
  connection: redis,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 10_000 },
    removeOnComplete: true,
    removeOnFail: { age: 7 * 24 * 3600, count: 200 },
  },
});

communityQueue.on('error', (err) => {
  logger.error('Community Queue Error:', err);
});

logger.info(`Community Queue initialized: ${COMMUNITY_QUEUE_NAME}`);

// ── On the shared scheduler queue ─────────────────────────────────────
// Every run picks up whatever is due, so one that fails or is skipped (by
// an older version, during a deploy) is made up for by the next.

const everyMinute = { attempts: 1, removeOnComplete: true };

/** Publish posts whose time has come */
scheduleRecurring('community-publish-due', '* * * * *', everyMinute);
/** Save the counts collected in Redis */
scheduleRecurring('community-save-counts', '* * * * *', everyMinute);
/** Close ended posts, archive closed ones, and update Trending */
scheduleRecurring('community-hourly', '11 * * * *');
/** 20:50 UTC (02:20 IST): empty Trash, clean up uploads, and clear old personal details */
scheduleRecurring('community-nightly', '50 20 * * *', { attempts: 2 });
