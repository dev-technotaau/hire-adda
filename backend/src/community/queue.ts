import logger from '../config/logger';
import type { CommunityJob, CommunityJobData } from '../jobs/community.queue';

/**
 * Work that doesn't hold up a request: checking uploads, making share
 * pictures, and Bulk Post (jobs/community.queue.ts).
 *
 * The queue is loaded when it's first needed, so code that only reads posts
 * doesn't open a Redis connection for it.
 */

async function add<K extends CommunityJob>(name: K, data: CommunityJobData[K]): Promise<void> {
  const { communityQueue, PRIORITY } = await import('../jobs/community.queue');
  await communityQueue.add(name, data, { priority: PRIORITY[name] });
}

/** Queue something that can be done again later by itself: a failure is only logged. */
function addQuietly<K extends CommunityJob>(name: K, data: CommunityJobData[K]): void {
  add(name, data).catch((err) =>
    logger.warn(`Community feed: ${name} was not queued`, {
      err: err instanceof Error ? err.message : err,
    })
  );
}

/** Remake a post's share pictures, if what they show has changed. */
export const queueShareImages = (postId: string): void => addQuietly('share-images', { postId });

/** Check an upload that went straight to storage, and keep it. */
export const queueMediaCheck = (mediaId: string): Promise<void> => add('check-media', { mediaId });

/** Make a Bulk Post batch's posts from what was read, for staff to check. */
export const queueImportRead = (importId: string): Promise<void> =>
  add('read-import', { importId });

/** Post a batch's next few posts (it queues itself again until they're all done). */
export const queueImportRun = (importId: string): Promise<void> => add('run-import', { importId });

/** Move a batch's posts to Trash, a few at a time. */
export const queueImportUndo = (importId: string, after: string | null = null): Promise<void> =>
  add('undo-import', { importId, after });
