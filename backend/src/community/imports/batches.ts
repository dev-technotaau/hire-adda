import { randomUUID } from 'crypto';
import {
  Prisma,
  type CommunityImport,
  type CommunityImportItemStatus,
  type CommunityImportStatus,
  type CommunityPostStatus,
} from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { AppError } from '../../middleware/error';
import { savable } from '../../utils/savable';
import { assertMay, type Actor } from '../access';
import { communityAudit } from '../audit';
import { givesContacts } from '../check';
import { typedText } from '../content';
import { indiaDay } from '../india-time';
import { namesOf, type Person } from '../people';
import { imitatesUs } from '../publisher';
import { queueImportRead, queueImportRun, queueImportUndo } from '../queue';
import { getSettings } from '../settings';
import { planTimes } from '../spread';
import { shorten } from '../text';
import { contentOf } from './batch-items';
import { sourcesOf, type SourceRow } from './batch-sources';
import { CAN_CANCEL, ENDED, noBatch, readProgress, withBatch, type Progress } from './batch-state';
import { runInput, shownOptions, type RunInput, type StoredOptions } from './options';
import { NO_POSTS, tooManyPosts } from './read';
import { eligible, keysFor, toPost, type Mode } from './run';
import { IMPORT_LIMITS } from './sources';

/**
 * Bulk Post batches, from start to finish (PLAN.md 6.7). What's in one is in
 * batch-sources.ts, and its posts are in batch-items.ts. Background jobs do
 * the longer work (read.ts and run.ts).
 */

type Counts = Partial<Record<CommunityImportItemStatus, number>>;

export interface BatchRow {
  id: string;
  name: string;
  status: CommunityImportStatus;
  createdBy: Person | null;
  createdAt: string;
  finishedAt: string | null;
  /** When what was read for it was cleared */
  clearedAt: string | null;
  /** Its posts, by how each went */
  counts: Counts;
}

export interface BatchView extends BatchRow {
  /** What stopped it, or what to change first */
  error: string | null;
  sources: SourceRow[];
  /** While its posts are being made to check */
  reading: { done: number; total: number };
  /** Pictures that no row names */
  unused: string[];
  /** How many ticked posts each action is for */
  toPost: { drafts: number; publish: number };
  /** Posted, or couldn't be (and isn't ticked to try again) */
  handled: number;
  /** What was chosen last time */
  choices: RunInput | null;
  /** The posts it made, by where they are now */
  posts: Partial<Record<CommunityPostStatus, number>>;
  undo: { by: Person | null; done: boolean } | null;
}

interface Tally {
  counts: Counts;
  /** The ticked ones that haven't been posted */
  ticked: Counts;
}

/** How many posts of each status some batches have, in one query */
async function tallies(ids: string[]): Promise<(id: string) => Tally> {
  const groups =
    ids.length > 0
      ? await prisma.communityImportItem.groupBy({
          by: ['importId', 'status', 'selected'],
          where: { importId: { in: ids } },
          _count: { _all: true },
        })
      : [];
  const found = new Map<string, Tally>();
  for (const { importId, status, selected, _count } of groups) {
    const tally = found.get(importId) ?? { counts: {}, ticked: {} };
    tally.counts[status] = (tally.counts[status] ?? 0) + _count._all;
    if (selected) tally.ticked[status] = (tally.ticked[status] ?? 0) + _count._all;
    found.set(importId, tally);
  }
  return (id) => found.get(id) ?? { counts: {}, ticked: {} };
}

const iso = (at: Date | null): string | null => at?.toISOString() ?? null;

const rowOf = (
  batch: CommunityImport,
  { counts }: Tally,
  people: (id: string | null) => Person | null
): BatchRow => ({
  id: batch.id,
  name: batch.name,
  status: batch.status,
  createdBy: people(batch.createdById),
  createdAt: batch.createdAt.toISOString(),
  finishedAt: iso(batch.finishedAt),
  clearedAt: iso(batch.clearedAt),
  counts,
});

// ── Looking at them ───────────────────────────────────────────────────

export const batchesQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
});

/** Past batches, the newest first. One with nothing in it yet isn't shown. */
export async function listBatches(query: z.infer<typeof batchesQuery>): Promise<{
  rows: BatchRow[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const where: Prisma.CommunityImportWhereInput = {
    NOT: { status: 'ADDING', sources: { none: {} } },
  };
  const total = await prisma.communityImport.count({ where });
  const page = Math.min(query.page, Math.max(1, Math.ceil(total / query.pageSize)));
  const batches = await prisma.communityImport.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    skip: (page - 1) * query.pageSize,
    take: query.pageSize,
  });
  const [tallyOf, people] = await Promise.all([
    tallies(batches.map((b) => b.id)),
    namesOf(batches.map((b) => b.createdById)),
  ]);
  return {
    rows: batches.map((batch) => rowOf(batch, tallyOf(batch.id), people)),
    total,
    page,
    pageSize: query.pageSize,
  };
}

const sum = (counts: Counts, statuses: readonly CommunityImportItemStatus[]): number =>
  statuses.reduce((total, status) => total + (counts[status] ?? 0), 0);

export async function batchView(id: string): Promise<BatchView> {
  const batch = await prisma.communityImport.findUnique({ where: { id } });
  if (!batch) throw noBatch();
  const { total, done, unused, undo } = readProgress(batch.result);
  const [tallyOf, sources, posts, people] = await Promise.all([
    tallies([id]),
    sourcesOf(id),
    prisma.communityPost.groupBy({
      by: ['status'],
      where: { importId: id },
      _count: { _all: true },
    }),
    namesOf([batch.createdById, undo?.byId]),
  ]);
  const tally = tallyOf(id);
  return {
    ...rowOf(batch, tally, people),
    error: batch.error,
    sources,
    reading: { done, total },
    unused,
    toPost: {
      drafts: sum(tally.ticked, eligible('DRAFTS')),
      publish: sum(tally.ticked, eligible('PUBLISH')),
    },
    handled: sum(tally.counts, ['CREATED', 'FAILED']) - (tally.ticked.FAILED ?? 0),
    choices: shownOptions(batch.options),
    posts: Object.fromEntries(posts.map((p) => [p.status, p._count._all])),
    undo: undo && { by: people(undo.byId), done: undo.done },
  };
}

// ── Starting one ──────────────────────────────────────────────────────

const newName = (now: Date): string =>
  `Batch of ${now.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  })}`;

/** Start a batch, or carry on with this person's last one if it's still empty. */
export async function startBatch(actor: Actor): Promise<{ id: string }> {
  const now = new Date();
  const empty = await prisma.communityImport.findFirst({
    where: { createdById: actor.id, status: 'ADDING', clearedAt: null, sources: { none: {} } },
    orderBy: { createdAt: 'desc' },
  });
  if (empty) {
    // As new: its name and its 30 days start now
    await prisma.communityImport.updateMany({
      where: { id: empty.id, status: 'ADDING' },
      data: { name: newName(now), createdAt: now, error: null },
    });
    return { id: empty.id };
  }
  const batch = await prisma.communityImport.create({
    data: { id: randomUUID(), name: newName(now), createdById: actor.id },
  });
  return { id: batch.id };
}

export const nameInput = z.object({
  name: typedText
    .transform((v) => shorten(savable(v), 100))
    .pipe(z.string().min(1, 'Give the batch a name')),
});

export async function renameBatch(id: string, name: string): Promise<void> {
  const { count } = await prisma.communityImport.updateMany({ where: { id }, data: { name } });
  if (count === 0) throw noBatch();
}

/** Queue a batch's job, or put the batch back as it was if it can't be. */
async function queued(job: Promise<void>, putBack: () => Promise<unknown>): Promise<void> {
  try {
    await job;
  } catch (err) {
    logger.error('Community feed: a Bulk Post job wasn’t queued', {
      err: err instanceof Error ? err.message : err,
    });
    await putBack();
    throw new AppError(
      'This can’t be started at the moment. Please try again in a few minutes.',
      503,
      'COMMUNITY_BATCH_NOT_STARTED'
    );
  }
}

const refusal = (message: string) => new AppError(message, 400, 'COMMUNITY_BATCH_REFUSED');

// ── Making its posts to check ─────────────────────────────────────────

/** Make its posts from what was read, for staff to check. */
export async function startReading(id: string): Promise<void> {
  const startedAt = new Date();
  await withBatch(id, ['ADDING'], async (tx) => {
    const sources = await sourcesOf(id);
    if (sources.length === 0) throw refusal('Add a file, some text or pictures first.');
    const posts = sources.reduce((n, source) => n + source.posts, 0);
    if (posts === 0) throw refusal(NO_POSTS);
    if (posts > IMPORT_LIMITS.posts) throw refusal(tooManyPosts(posts));
    await tx.communityImport.update({
      where: { id },
      data: { status: 'READING', startedAt, error: null, result: { total: posts } },
    });
  });
  await queued(queueImportRead(id), () =>
    prisma.communityImport.updateMany({
      where: { id, status: 'READING', startedAt },
      data: { status: 'ADDING' },
    })
  );
}

/** Go back to change what's added. The posts are made again, so changes to them are lost. */
export async function backToAdding(id: string): Promise<void> {
  await withBatch(id, ['REVIEW'], async (tx) => {
    const made = await tx.communityImportItem.count({
      where: { importId: id, postId: { not: null } },
    });
    if (made > 0) {
      throw refusal(
        'Some of these have already been posted. Start another batch for anything new.'
      );
    }
    await tx.communityImportItem.deleteMany({ where: { importId: id } });
    await tx.communityImport.update({
      where: { id },
      data: { status: 'ADDING', error: null, result: Prisma.DbNull },
    });
  });
}

// ── Posting them ──────────────────────────────────────────────────────

const ticked = (importId: string, mode: Mode, tx: Prisma.TransactionClient = prisma) =>
  tx.communityImportItem.findMany({
    where: toPost(importId, mode),
    select: { id: true, content: true },
    orderBy: { position: 'asc' },
  });

const timesFor = (
  items: ReadonlyArray<{ id: string }>,
  action: RunInput['action'],
  now: Date
): Array<{ id: string; at: Date }> => {
  if (action.mode === 'DRAFTS' || action.mode === 'PUBLISH') return [];
  return planTimes(
    items.map(({ id }) => ({ id, current: null })),
    action,
    now
  );
};

export const planInput = runInput.pick({ action: true });

/** When the first and last would go out, to show before they're scheduled. */
export async function planRun(
  id: string,
  action: RunInput['action'],
  actor: Actor
): Promise<{ posts: number; first: string | null; last: string | null }> {
  keysFor(action.mode).forEach((key) => assertMay(actor, key));
  const items = await ticked(id, action.mode);
  const times = timesFor(items, action, new Date());
  return {
    posts: items.length,
    first: iso(times[0]?.at ?? null),
    last: iso(times[times.length - 1]?.at ?? null),
  };
}

export const startInput = runInput.extend({
  /** How many posts the page said it would make */
  posts: z.number().int().min(1),
});

/** Post the ticked ones, as this person. The batch carries on if the page is closed. */
export async function startRun(
  id: string,
  { posts, forAll, action }: z.infer<typeof startInput>,
  actor: Actor
): Promise<void> {
  keysFor(action.mode).forEach((key) => assertMay(actor, key));
  const now = new Date();
  const settings = await getSettings();
  const { publisher, endsOn } = forAll;
  if (publisher && imitatesUs(publisher.name, settings.publisher.name)) {
    throw refusal(
      `“${publisher.name}” could be mistaken for ${settings.publisher.name}. Use the default publisher, or another name.`
    );
  }
  if (endsOn && endsOn < indiaDay(now)) throw refusal('The end date has already passed.');

  await withBatch(id, ['REVIEW'], async (tx) => {
    const items = await ticked(id, action.mode, tx);
    if (items.length === 0) throw refusal('Tick at least one post that’s ready.');
    if (items.length !== posts) {
      throw new AppError(
        'The ticked posts have changed since you opened this. Check them, then try again.',
        409,
        'COMMUNITY_BATCH_MOVED_ON'
      );
    }
    if (action.mode !== 'DRAFTS' && settings.safety.contactConsent && !forAll.contactConsent) {
      const unconfirmed = items.filter((item) => {
        const content = contentOf(item);
        return content && !content.contactConsent && givesContacts(content);
      }).length;
      if (unconfirmed > 0) {
        throw new AppError(
          `${unconfirmed === 1 ? 'One of these posts has' : `${unconfirmed} of these posts have`} contact details. Confirm that the recruiters have made them public, or agreed to us showing them.`,
          400,
          'COMMUNITY_BATCH_CONSENT'
        );
      }
    }
    const options: StoredOptions = {
      forAll,
      action,
      actorId: actor.id,
      times: Object.fromEntries(timesFor(items, action, now).map(({ id: item, at }) => [item, at])),
    };
    await tx.communityImport.update({
      where: { id },
      data: {
        status: 'RUNNING',
        startedAt: now,
        finishedAt: null,
        error: null,
        result: Prisma.DbNull,
        // Dates as text
        options: JSON.parse(JSON.stringify(options)) as Prisma.InputJsonObject,
      },
    });
  });
  await queued(queueImportRun(id), () =>
    prisma.communityImport.updateMany({
      where: { id, status: 'RUNNING', startedAt: now },
      data: { status: 'REVIEW' },
    })
  );
  await communityAudit('COMMUNITY_BATCH_STARTED', {
    actor,
    entity: 'CommunityImport',
    entityId: id,
    details: { action: action.mode, posts },
  });
}

// ── Stopping, carrying on and undoing ─────────────────────────────────

/** Stop a batch. Any posts it has already made stay. */
export async function cancelBatch(id: string, actor: Actor): Promise<void> {
  const from = await withBatch(id, CAN_CANCEL, async (tx, batch) => {
    await tx.communityImport.update({
      where: { id },
      data: { status: 'CANCELLED', finishedAt: new Date(), error: null },
    });
    return batch.status;
  });
  await communityAudit('COMMUNITY_BATCH_CANCELLED', {
    actor,
    entity: 'CommunityImport',
    entityId: id,
    details: { from },
  });
}

/**
 * Open a batch that has ended, to post what's left of it. The ones that
 * couldn't be posted are ticked again, and posted ones stay as they are.
 */
export async function openAgain(id: string): Promise<void> {
  await withBatch(id, ENDED, async (tx, batch) => {
    const of = (where: Prisma.CommunityImportItemWhereInput) =>
      tx.communityImportItem.count({ where: { importId: id, ...where } });
    const [items, left] = [await of({}), await of({ postId: null, status: { not: 'SKIPPED' } })];
    const sources = await tx.communityImportSource.count({ where: { importId: id } });
    if (batch.clearedAt || (items === 0 && sources === 0)) {
      throw refusal('What was read for this batch has been cleared. Start another one.');
    }
    if (items > 0 && left === 0) throw refusal('There’s nothing left to post in this batch.');
    await tx.communityImportItem.updateMany({
      where: { importId: id, status: 'FAILED', postId: null },
      data: { selected: true },
    });
    await tx.communityImport.update({
      where: { id },
      data: { status: items > 0 ? 'REVIEW' : 'ADDING', finishedAt: null, error: null },
    });
  });
}

/** Move every post a batch made to Trash, in the background. */
export async function undoBatch(id: string, actor: Actor): Promise<void> {
  assertMay(actor, 'community.posts.delete');
  const before = await withBatch(id, ENDED, async (tx, batch) => {
    const posts = await tx.communityPost.count({
      where: { importId: id, status: { not: 'TRASHED' } },
    });
    if (posts === 0) throw refusal('This batch has no posts to move to Trash.');
    const progress: Progress = {
      ...readProgress(batch.result),
      undo: { byId: actor.id, done: false },
    };
    await tx.communityImport.update({
      where: { id },
      data: { status: 'UNDONE', result: progress as unknown as Prisma.InputJsonObject },
    });
    return { status: batch.status, posts };
  });
  await queued(queueImportUndo(id), () =>
    prisma.communityImport.updateMany({
      where: { id, status: 'UNDONE' },
      data: { status: before.status },
    })
  );
  await communityAudit('COMMUNITY_BATCH_UNDONE', {
    actor,
    entity: 'CommunityImport',
    entityId: id,
    details: { posts: before.posts },
  });
}
