import type { CommunityImportItem, CommunityImportItemStatus, Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error';
import { cutText } from '../../utils/savable';
import { actorById, type Actor, type CommunityKey } from '../access';
import { trashPost } from '../actions';
import { communityAudit } from '../audit';
import { checkPost } from '../check';
import { tellPerson } from '../notify';
import { createPost, MIN_LEAD_MS, publishPost, schedulePost } from '../posts';
import { queueImportRead, queueImportRun, queueImportUndo } from '../queue';
import { getSettings } from '../settings';
import { contentOf } from './batch-items';
import { readProgress, type Progress } from './batch-state';
import { readOptions, withForAll, type RunInput, type StoredOptions } from './options';

/**
 * Posting a Bulk Post batch, and undoing one (PLAN.md 6.7).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Each job makes a few posts and queues the next, so an upload someone is
 * waiting for never waits for a whole batch. A post takes its item's id, so
 * one that's made twice (a restart, or two servers at once) is the same
 * post. Each goes through the same code and checks as any other, as the
 * person who started the batch. If they've lost the permission, it stops.
 */

const PER_JOB = 10;
const UNDO_PER_JOB = 20;

export type Mode = RunInput['action']['mode'];

/**
 * Which posts each action is for, if they're ticked: a draft can still need
 * a fix. One that fails is unticked, so it's only tried again once staff
 * tick it.
 */
export const eligible = (mode: Mode): CommunityImportItemStatus[] =>
  mode === 'DRAFTS'
    ? ['READY', 'DUPLICATE', 'FAILED', 'NEEDS_FIX']
    : ['READY', 'DUPLICATE', 'FAILED'];

/** What posting a batch this way needs */
export const keysFor = (mode: Mode): CommunityKey[] =>
  mode === 'DRAFTS' ? ['community.bulk'] : ['community.bulk', 'community.posts.publish'];

/** The items still to post, in order */
export const toPost = (importId: string, mode: Mode): Prisma.CommunityImportItemWhereInput => ({
  importId,
  selected: true,
  postId: null,
  status: { in: eligible(mode) },
});

/** How a batch has gone so far. The rest were left out, by staff or because they weren't ready. */
export async function resultOf(importId: string): Promise<{ created: number; failed: number }> {
  const count = (status: CommunityImportItemStatus) =>
    prisma.communityImportItem.count({ where: { importId, status } });
  const [created, failed] = await Promise.all([count('CREATED'), count('FAILED')]);
  return { created, failed };
}

const batchLink = (id: string) => `/super-admin/community/bulk/${id}`;

const posts = (n: number): string => `${n.toLocaleString('en-IN')} ${n === 1 ? 'post' : 'posts'}`;

/** It can't go on: say why, and keep what's done. */
async function stop(importId: string, startedBy: string | null, error: string): Promise<void> {
  const stopped = await prisma.communityImport.updateMany({
    where: { id: importId, status: 'RUNNING' },
    data: { status: 'FAILED', error, finishedAt: new Date() },
  });
  if (stopped.count === 0) return;
  const result = await resultOf(importId);
  await tellPerson(startedBy, 'community.bulk', {
    title: 'A Bulk Post batch stopped',
    message: `${error} ${posts(result.created)} had already been made.`,
    type: 'ERROR',
    link: batchLink(importId),
  });
}

const DONE_AS: Record<Mode, string> = {
  DRAFTS: 'saved as drafts',
  PUBLISH: 'published',
  SAME: 'scheduled',
  SPREAD: 'scheduled',
};

async function finish(importId: string, options: StoredOptions, actor: Actor): Promise<void> {
  const ended = await prisma.communityImport.updateMany({
    where: { id: importId, status: 'RUNNING' },
    data: { status: 'DONE', error: null, finishedAt: new Date() },
  });
  if (ended.count === 0) return;
  const result = await resultOf(importId);
  await communityAudit('COMMUNITY_BATCH_FINISHED', {
    actor,
    entity: 'CommunityImport',
    entityId: importId,
    details: { action: options.action.mode, ...result },
  });
  await tellPerson(options.actorId, 'community.bulk', {
    title: 'Your Bulk Post batch has finished',
    message:
      `${posts(result.created)} ${DONE_AS[options.action.mode]}.` +
      (result.failed > 0 ? ` ${posts(result.failed)} couldn’t be. Open the batch to see why.` : ''),
    type: result.failed > 0 ? 'WARNING' : 'SUCCESS',
    link: batchLink(importId),
  });
}

/** Something about this one post, not a problem on our side */
const refused = (err: unknown): err is AppError => err instanceof AppError && err.statusCode < 500;

async function makePost(
  item: CommunityImportItem,
  options: StoredOptions,
  actor: Actor
): Promise<void> {
  const { mode } = options.action;
  const failed = (error: string, postId: string | null = null) =>
    prisma.communityImportItem.updateMany({
      where: { id: item.id },
      data: { status: 'FAILED', selected: false, error: cutText(error, 1_000), postId },
    });
  const read = contentOf(item);
  if (!read) {
    await failed('This post’s details were removed.');
    return;
  }

  const scheduled = mode === 'SAME' || mode === 'SPREAD';
  const goal = mode === 'PUBLISH' ? 'PUBLISHED' : scheduled ? 'SCHEDULED' : 'DRAFT';
  // A time that has come too close while the others were made
  const soonest = new Date(Date.now() + MIN_LEAD_MS + 30_000);
  const planned = options.times[item.id];
  const at = planned && planned > soonest ? planned : soonest;
  try {
    const content = withForAll(read, options.forAll);
    if (mode !== 'DRAFTS') {
      // Before anything's made, so one that isn't ready leaves nothing behind
      const { errors } = await checkPost(content, {
        settings: await getSettings(),
        postId: item.id,
        now: scheduled ? at : new Date(),
        duplicates: false,
      });
      // A picture that another of these posts has is copied for this one
      const real = errors.filter((e) => e.code !== 'MEDIA_MISSING');
      if (real.length > 0) {
        await failed(
          real
            .slice(0, 3)
            .map((e) => e.message)
            .join(' ')
        );
        return;
      }
    }
    const post = await createPost({ id: item.id, content, importId: item.importId }, actor);
    if (post.status === 'DRAFT') {
      if (mode === 'PUBLISH') await publishPost(post.id, actor);
      else if (scheduled) await schedulePost(post.id, actor, { at });
    }
  } catch (err) {
    const post = await prisma.communityPost.findUnique({
      where: { id: item.id },
      select: { id: true, status: true },
    });
    // Another server has just done it. If not, and it isn't the post, the job tries again.
    if (post?.status !== goal) {
      if (!refused(err)) throw err;
      await failed(post ? `${err.message} It’s in Drafts.` : err.message, post?.id ?? null);
      return;
    }
  }
  await prisma.communityImportItem.updateMany({
    where: { id: item.id },
    data: { status: 'CREATED', postId: item.id, error: null },
  });
}

/** Post a batch's next few posts. */
export async function runImport(importId: string): Promise<void> {
  const batch = await prisma.communityImport.findUnique({ where: { id: importId } });
  if (batch?.status !== 'RUNNING') return;
  const options = readOptions(batch.options);
  if (!options) {
    await stop(
      importId,
      batch.createdById,
      'This batch’s choices couldn’t be read, so it stopped.'
    );
    return;
  }
  const actor = await actorById(options.actorId);
  if (!actor || !keysFor(options.action.mode).every((key) => actor.can(key))) {
    await stop(
      importId,
      batch.createdById,
      'The person who started this batch doesn’t have permission any more, so it stopped.'
    );
    return;
  }

  for (let made = 0; made < PER_JOB; made += 1) {
    const item = await prisma.communityImportItem.findFirst({
      where: toPost(importId, options.action.mode),
      orderBy: { position: 'asc' },
    });
    if (!item) {
      await finish(importId, options, actor);
      return;
    }
    await makePost(item, options, actor);
    // Each post shows it's still going (upkeep.ts). It stops here if staff have
    // cancelled it, even if they've since started it again with other choices.
    const going = await prisma.communityImport.updateMany({
      where: { id: importId, status: 'RUNNING', startedAt: batch.startedAt },
      data: { updatedAt: new Date() },
    });
    if (going.count === 0) return;
  }
  await queueImportRun(importId);
}

/** The next post has failed each time it was tried: leave it out, and carry on with the rest. */
export async function skipAfterErrors(importId: string): Promise<void> {
  const batch = await prisma.communityImport.findUnique({ where: { id: importId } });
  const options = readOptions(batch?.options);
  if (batch?.status !== 'RUNNING' || !options) return;
  const item = await prisma.communityImportItem.findFirst({
    where: toPost(importId, options.action.mode),
    orderBy: { position: 'asc' },
  });
  if (item) {
    const post = await prisma.communityPost.findUnique({
      where: { id: item.id },
      select: { id: true, status: true },
    });
    const draft = post?.status === 'DRAFT';
    await prisma.communityImportItem.updateMany({
      where: { id: item.id, postId: null },
      data:
        post && !draft
          ? { status: 'CREATED', postId: post.id, error: null }
          : {
              status: 'FAILED',
              selected: false,
              postId: post?.id ?? null,
              error: `There was a problem on our side.${draft ? ' It’s in Drafts.' : ' Try it again.'}`,
            },
    });
  }
  await queueImportRun(importId);
}

/** Its posts have all been moved, or can't be. Any that staff restore now stay restored. */
export async function finishUndo(importId: string): Promise<void> {
  const batch = await prisma.communityImport.findUnique({ where: { id: importId } });
  const progress = readProgress(batch?.result);
  if (batch?.status !== 'UNDONE' || !progress.undo || progress.undo.done) return;
  const next: Progress = { ...progress, undo: { ...progress.undo, done: true } };
  await prisma.communityImport.updateMany({
    where: { id: importId, status: 'UNDONE' },
    data: { result: next as unknown as Prisma.InputJsonObject },
  });
}

/** Move a batch's posts to Trash, a few at a time. */
export async function undoImport(importId: string, after: string | null = null): Promise<void> {
  const batch = await prisma.communityImport.findUnique({ where: { id: importId } });
  const undo = readProgress(batch?.result).undo;
  if (batch?.status !== 'UNDONE' || !undo || undo.done) return;
  const actor = await actorById(undo.byId);
  if (!actor?.can('community.posts.delete')) {
    await finishUndo(importId);
    return;
  }
  const some = await prisma.communityPost.findMany({
    where: { importId, status: { not: 'TRASHED' }, ...(after ? { id: { gt: after } } : {}) },
    select: { id: true },
    orderBy: { id: 'asc' },
    take: UNDO_PER_JOB,
  });
  for (const { id } of some) {
    try {
      await trashPost(id, actor);
    } catch (err) {
      // Someone moved or deleted it meanwhile
      if (!refused(err)) throw err;
    }
  }
  if (some.length < UNDO_PER_JOB) {
    await finishUndo(importId);
    return;
  }
  // It's still going (upkeep.ts)
  await prisma.communityImport.updateMany({
    where: { id: importId, status: 'UNDONE' },
    data: { updatedAt: new Date() },
  });
  await queueImportUndo(importId, some[some.length - 1].id);
}

/** How long a batch can show no progress before its job is queued again */
const STUCK_MS = 20 * 60_000;

/**
 * Carry on with any batch whose job was lost (the queue's server was
 * cleared, say). Each job can safely run twice, so one that's only slow
 * comes to no harm.
 */
export async function resumeBatches(now: Date): Promise<number> {
  const stuck = await prisma.communityImport.findMany({
    where: {
      status: { in: ['READING', 'RUNNING', 'UNDONE'] },
      updatedAt: { lt: new Date(now.getTime() - STUCK_MS) },
    },
    select: { id: true, status: true, result: true },
    orderBy: { updatedAt: 'desc' },
    take: 100,
  });
  let resumed = 0;
  for (const batch of stuck) {
    if (batch.status === 'READING') await queueImportRead(batch.id);
    else if (batch.status === 'RUNNING') await queueImportRun(batch.id);
    else if (readProgress(batch.result).undo?.done === false) await queueImportUndo(batch.id);
    else continue;
    resumed += 1;
  }
  return resumed;
}
