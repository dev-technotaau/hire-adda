import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { changed, recordSystemChanges, type SystemChange } from '../audit/system-changes';
import { AppError } from '../middleware/error';
import { archived, deleteForGood } from './actions';
import { postLabel } from './audit';
import { cleanUploads } from './clean-up';
import { afterVisibleChange, listedBySearch, type VisibleChange } from './fresh';
import { resumeBatches } from './imports/run';
import { dateColumn, indiaDay } from './india-time';
import { getSettings, type CommunitySettings } from './settings';
import { closing, withPost } from './store';

/**
 * What the feed does by itself (PLAN.md 7.6, 8): every hour, ended posts
 * close, closed ones move to Archive (unless Settings keep them), Trending is
 * updated, and any Bulk Post batch that has stopped halfway carries on.
 * Every night, old posts in Trash are deleted, uploads are cleaned up, and
 * personal details that are no longer needed are cleared.
 *
 * Each step only looks for what's due, so a missed or repeated run does no
 * harm, and one that fails doesn't stop the others.
 */

const PER_RUN = 500;
const DAY_MS = 24 * 60 * 60_000;

/** Run every step, then fail the job if any of them failed, so it's noticed and tried again. */
async function runAll(steps: Record<string, () => Promise<unknown>>) {
  const done: Record<string, unknown> = {};
  const failed: string[] = [];
  for (const [name, step] of Object.entries(steps)) {
    try {
      done[name] = await step();
    } catch (err) {
      failed.push(name);
      logger.error(`Community feed upkeep: ${name} failed`, {
        err: err instanceof Error ? err.message : err,
      });
    }
  }
  if (failed.length > 0) throw new Error(`Community feed upkeep failed: ${failed.join(', ')}`);
  return done;
}

// ── Every hour ────────────────────────────────────────────────────────

export function hourlyUpkeep(now: Date = new Date()) {
  return runAll({
    closed: async () => closeEnded(await getSettings(), now),
    archived: async () => archiveClosed(await getSettings(), now),
    trending: () => updateTrending(now),
    batches: () => resumeBatches(now),
  });
}

/** Mark posts past their end date as closed. (Pages treat them as closed from that moment.) */
export async function closeEnded(settings: CommunitySettings, now: Date): Promise<number> {
  const ended = await prisma.communityPost.findMany({
    where: { status: 'PUBLISHED', closedAt: null, endsAt: { lte: now } },
    orderBy: { endsAt: 'asc' },
    take: PER_RUN,
  });
  const records: SystemChange[] = [];
  const pages: VisibleChange[] = [];
  for (const post of ended) {
    const at = post.endsAt as Date;
    // Only if nobody has moved, closed or given it more time meanwhile
    const { count } = await prisma.communityPost.updateMany({
      where: { id: post.id, status: 'PUBLISHED', closedAt: null, endsAt: at },
      data: closing('ENDED', settings, at),
    });
    if (count === 0) continue;
    records.push({
      entityId: post.id,
      changes: changed('closedAt', null, at.toISOString()),
      details: postLabel(post),
    });
    pages.push({
      slug: post.slug,
      listedBefore: listedBySearch(post, settings, new Date(at.getTime() - 1)),
      listedAfter: false,
    });
  }
  await recordSystemChanges('COMMUNITY_POST_CLOSED_AUTOMATICALLY', 'CommunityPost', records);
  await afterVisibleChange(pages);
  return records.length;
}

/**
 * Move posts that have been closed for long enough to Archive. While Settings
 * say Never, none moves, whatever date it was given. The dates are kept, so
 * switching it back on moves the posts that are due by then.
 */
export async function archiveClosed(settings: CommunitySettings, now: Date): Promise<number> {
  if (!settings.endDates.autoArchive) return 0;
  const due = await prisma.communityPost.findMany({
    where: { status: 'PUBLISHED', closedAt: { not: null }, archiveDueAt: { lte: now } },
    select: { id: true, number: true, type: true, slug: true },
    orderBy: { archiveDueAt: 'asc' },
    take: PER_RUN,
  });
  const records: SystemChange[] = [];
  const pages: VisibleChange[] = [];
  for (const post of due) {
    const { count } = await prisma.communityPost.updateMany({
      where: {
        id: post.id,
        status: 'PUBLISHED',
        closedAt: { not: null },
        archiveDueAt: { lte: now },
      },
      data: archived('PUBLISHED', now),
    });
    if (count === 0) continue;
    records.push({
      entityId: post.id,
      changes: changed('status', 'PUBLISHED', 'ARCHIVED'),
      details: postLabel(post),
    });
    pages.push({ slug: post.slug });
  }
  await recordSystemChanges('COMMUNITY_POST_ARCHIVED_AUTOMATICALLY', 'CommunityPost', records);
  await afterVisibleChange(pages);
  return records.length;
}

/**
 * The Trending order: the last week's interest, with each day counting half
 * as much as the next, divided by how long the post has been in the feed.
 * A contact or a share says more than a view. Written as SQL, so a post's
 * "last changed" time stays as it was.
 */
export async function updateTrending(now: Date): Promise<number> {
  const today = dateColumn(indiaDay(now));
  return prisma.$executeRaw`
    WITH heat AS (
      SELECT d."postId" AS id,
             SUM(
               (d."views" + 4 * d."contacts" + 6 * d."useful" + 8 * d."shares"
                + 2 * d."votes" + 2 * d."links" - 6 * d."notUseful")
               * POWER(0.5, (${today}::date - d."day"))
             ) AS score
      FROM "CommunityPostDaily" d
      WHERE d."day" > ${today}::date - 7
      GROUP BY d."postId"
    ), next AS (
      SELECT p."id",
             ROUND((
               GREATEST(COALESCE(h.score, 0), 0)
               / POWER(
                   GREATEST(EXTRACT(EPOCH FROM (${now} - p."feedAt")) / 3600, 0) + 12,
                   0.9
                 )
             )::numeric, 4)::float8 AS score
      FROM "CommunityPost" p
      LEFT JOIN heat h ON h.id = p."id"
      WHERE p."status" = 'PUBLISHED' AND p."feedAt" IS NOT NULL
    )
    UPDATE "CommunityPost" p
    SET "trendScore" = next.score
    FROM next
    WHERE p."id" = next."id" AND p."trendScore" IS DISTINCT FROM next.score`;
}

// ── Every night ───────────────────────────────────────────────────────

export function nightlyUpkeep(now: Date = new Date()) {
  return runAll({
    trash: async () => emptyTrash(await getSettings(), now),
    uploads: async () => {
      const { unused, marked, deleted, left } = await cleanUploads(now);
      return { unused, marked, deleted, left };
    },
    personal: () => clearPersonalDetails(now),
    batches: () => clearBatches(now),
  });
}

/** Delete posts that have been in Trash for as long as Settings says (D5). */
export async function emptyTrash(settings: CommunitySettings, now: Date): Promise<number> {
  const before = new Date(now.getTime() - settings.trash.days * DAY_MS);
  const due = await prisma.communityPost.findMany({
    where: { status: 'TRASHED', trashedAt: { lt: before } },
    select: { id: true, number: true, type: true },
    orderBy: { trashedAt: 'asc' },
    take: PER_RUN,
  });
  const records: SystemChange[] = [];
  for (const post of due) {
    try {
      const deleted = await withPost(post.id, 'delete', async (tx, current) => {
        // Restored and deleted again meanwhile: its 30 days started over
        if (!current.trashedAt || current.trashedAt >= before) return false;
        await deleteForGood(tx, current, now);
        return true;
      });
      if (deleted) records.push({ entityId: post.id, details: postLabel(post) });
    } catch (err) {
      // Restored or deleted by someone in the meantime
      if (!(err instanceof AppError)) throw err;
    }
  }
  // Their files are marked; the uploads step deletes them once Settings allows it
  await recordSystemChanges(
    'COMMUNITY_POST_DELETED_AUTOMATICALLY',
    'CommunityPost',
    records,
    `In Trash for more than ${settings.trash.days} days`
  );
  return records.length;
}

/** How long personal details are kept (PLAN.md 8, and the Privacy Policy) */
export const KEEP_ADDRESS_CODES_DAYS = 90;
export const KEEP_REPORT_EMAILS_DAYS = 180;
export const KEEP_BATCH_TEXT_DAYS = 30;

/**
 * Clear the address codes on reactions, votes and reports after 90 days, and
 * a reporter's email 180 days after their report was handled.
 */
export async function clearPersonalDetails(now: Date): Promise<number> {
  const codes = new Date(now.getTime() - KEEP_ADDRESS_CODES_DAYS * DAY_MS);
  const emails = new Date(now.getTime() - KEEP_REPORT_EMAILS_DAYS * DAY_MS);
  const counts = [
    await prisma.$executeRaw`
      UPDATE "CommunityReaction" SET "ipKey" = NULL
      WHERE "ipKey" IS NOT NULL AND "updatedAt" < ${codes}`,
    await prisma.$executeRaw`
      UPDATE "CommunityPollVote" SET "ipKey" = NULL
      WHERE "ipKey" IS NOT NULL AND "updatedAt" < ${codes}`,
    await prisma.$executeRaw`
      UPDATE "CommunityReport" SET "ipKey" = NULL
      WHERE "ipKey" IS NOT NULL AND "createdAt" < ${codes}`,
    await prisma.$executeRaw`
      UPDATE "CommunityReport" SET "email" = NULL
      WHERE "email" IS NOT NULL AND "status" <> 'OPEN' AND "handledAt" < ${emails}`,
  ];
  return counts.reduce((sum, n) => sum + n, 0);
}

/**
 * Clear what was read for Bulk Post batches after 30 days. A batch nobody
 * finished is cancelled; one that's running is left until it ends. The
 * batch stays on the page with its results, and its posts aren't touched.
 */
export async function clearBatches(now: Date): Promise<number> {
  const before = new Date(now.getTime() - KEEP_BATCH_TEXT_DAYS * DAY_MS);
  const due = await prisma.communityImport.findMany({
    where: { clearedAt: null, createdAt: { lt: before }, status: { not: 'RUNNING' } },
    select: { id: true, status: true },
    take: PER_RUN,
  });
  for (const batch of due) {
    const unfinished = ['ADDING', 'READING', 'REVIEW'].includes(batch.status);
    await prisma.$transaction([
      prisma.communityImportSource.deleteMany({ where: { importId: batch.id } }),
      prisma.communityImportItem.updateMany({
        where: { importId: batch.id },
        data: { rawText: null, content: {}, issues: [], mediaIds: [], error: null },
      }),
      prisma.communityImport.updateMany({
        where: { id: batch.id, status: batch.status },
        data: { clearedAt: now, ...(unfinished ? { status: 'CANCELLED', finishedAt: now } : {}) },
      }),
    ]);
  }
  return due.length;
}
