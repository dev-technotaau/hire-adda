import { Prisma, type CommunityMediaKind } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { finishDeleting } from './media';
import { getSettings, type CommunitySettings } from './settings';

/**
 * The nightly clean-up of uploads (PLAN.md 7.4). Nothing else deletes the
 * feed's files, apart from staff removing someone's details
 * (remove-details.ts), which can't wait for it.
 * ═══════════════════════════════════════════════════════════════════════
 *
 * It's for two kinds of files:
 *   - ones already marked to go: those of posts deleted for good, replaced
 *     share pictures, and files whose upload stopped halfway;
 *   - uploads nothing uses: never saved in a post, or taken out of one, at
 *     least two days ago, and not used now by any post, unsaved edit,
 *     earlier version or Bulk Post batch. Each of those keeps a list of its
 *     uploads, so this is an exact look-up, not a guess.
 *
 * Until it's switched on in Settings, it only lists what it would delete.
 * It finds files through the feed's own records, and media.ts deletes
 * nothing outside the feed's folder, so it can't reach anything else.
 */

export const CLEAN_UP_KEY = 'community.cleanUp';

const DAY_MS = 24 * 60 * 60_000;
/** Days before an upload that was never used, or was taken out, counts as unused */
const UNUSED_DAYS = 2;
/** How many uploads it deletes in one night */
const NIGHTLY_LIMIT = 500;
/** How many are named on the Settings page */
const LISTED = 50;

export interface UnusedUpload {
  id: string;
  kind: CommunityMediaKind;
  fileName: string | null;
  storedBytes: number;
  createdAt: Date;
}

export interface CleanUpReport {
  at: string;
  /** Whether it was allowed to delete them */
  deleting: boolean;
  /** Uploads nothing uses */
  unused: number;
  unusedBytes: number;
  /** Already marked to go when it ran (deleted posts' files, mostly) */
  marked: number;
  deleted: number;
  /** Files storage wouldn't delete; tried again the next night */
  left: number;
  listed: Array<{
    id: string;
    kind: CommunityMediaKind;
    fileName: string | null;
    bytes: number;
    createdAt: string;
  }>;
}

/**
 * What makes an upload (`m`) unused. Finding them and marking them both use
 * this, so nothing can be marked that wouldn't be found again.
 */
export function unusedUpload(settings: CommunitySettings, now: Date): Prisma.Sql {
  const before = new Date(now.getTime() - UNUSED_DAYS * DAY_MS);
  return Prisma.sql`
    m."deleteAfter" IS NULL
    AND (
      (m."postId" IS NULL AND m."createdAt" < ${before})
      OR m."detachedAt" < ${before}
    )
    AND m."id" IS DISTINCT FROM ${settings.publisher.logoId}::text
    AND NOT EXISTS (
      SELECT 1 FROM "CommunityPost" p WHERE p."mediaIds" @> ARRAY[m."id"]
    )
    AND NOT EXISTS (
      SELECT 1 FROM "CommunityPostVersion" v WHERE v."mediaIds" @> ARRAY[m."id"]
    )
    AND NOT EXISTS (
      SELECT 1 FROM "CommunityImportItem" i WHERE i."mediaIds" @> ARRAY[m."id"]
    )
    AND NOT EXISTS (
      SELECT 1 FROM "CommunityImportSource" s
      WHERE s."kind" = 'PICTURES' AND s."data" @> jsonb_build_object(
        'pictures', jsonb_build_array(jsonb_build_object('id', m."id")))
    )`;
}

/**
 * The uploads nothing uses. Never one that's in use: by a post (its unsaved
 * edits included), any kept version, any batch, or as the publisher's logo.
 */
export function findUnused(
  settings: CommunitySettings,
  now: Date,
  limit: number
): Promise<UnusedUpload[]> {
  return prisma.$queryRaw<UnusedUpload[]>`
    SELECT m."id", m."kind", m."fileName", m."storedBytes", m."createdAt"
    FROM "CommunityMedia" m
    WHERE ${unusedUpload(settings, now)}
    ORDER BY m."createdAt", m."id"
    LIMIT ${limit}`;
}

/**
 * Mark unused uploads to be deleted. They're checked again in the same
 * statement, so one put back in a post since they were found is left alone.
 */
export async function markUnused(
  ids: string[],
  settings: CommunitySettings,
  now: Date
): Promise<number> {
  if (ids.length === 0) return 0;
  return prisma.$executeRaw`
    UPDATE "CommunityMedia" m
    SET "postId" = NULL, "deleteAfter" = ${now}
    WHERE m."id" IN (${Prisma.join(ids)})
      AND ${unusedUpload(settings, now)}`;
}

/** Uploads that never finished are given up after a day. */
async function giveUpUnfinished(now: Date): Promise<void> {
  await prisma.communityMedia.updateMany({
    where: {
      status: 'PROCESSING',
      deleteAfter: null,
      createdAt: { lt: new Date(now.getTime() - DAY_MS) },
    },
    data: { status: 'FAILED', error: 'The upload didn’t finish. Add it again.' },
  });
}

/** Run the clean-up, and keep what it found for the Settings page. */
export async function cleanUploads(now: Date = new Date()): Promise<CleanUpReport> {
  const settings = await getSettings();
  const deleting = settings.storage.deleteUnused;
  await giveUpUnfinished(now);
  const [unused, marked] = await Promise.all([
    findUnused(settings, now, NIGHTLY_LIMIT),
    prisma.communityMedia.count({ where: { deleteAfter: { lte: now } } }),
  ]);

  let deleted = 0;
  let left = 0;
  if (deleting) {
    await markUnused(
      unused.map((u) => u.id),
      settings,
      now
    );
    ({ deleted, left } = await finishDeleting(NIGHTLY_LIMIT, now));
  }

  const report: CleanUpReport = {
    at: now.toISOString(),
    deleting,
    unused: unused.length,
    unusedBytes: unused.reduce((sum, u) => sum + u.storedBytes, 0),
    marked,
    deleted,
    left,
    listed: unused.slice(0, LISTED).map((u) => ({
      id: u.id,
      kind: u.kind,
      fileName: u.fileName,
      bytes: u.storedBytes,
      createdAt: u.createdAt.toISOString(),
    })),
  };
  const value = report as unknown as Prisma.InputJsonValue;
  await prisma.systemConfig.upsert({
    where: { key: CLEAN_UP_KEY },
    create: { key: CLEAN_UP_KEY, value, updatedBy: 'system' },
    update: { value, updatedBy: 'system' },
  });
  if (unused.length > 0 || marked > 0) {
    logger.info('Community feed: upload clean-up', {
      deleting,
      unused: report.unused,
      bytes: report.unusedBytes,
      marked,
      deleted,
      left,
    });
  }
  return report;
}

export interface StorageSummary {
  files: number;
  bytes: number;
  byKind: Array<{ kind: CommunityMediaKind; files: number; bytes: number }>;
  cleanUp: CleanUpReport | null;
}

/** What the feed's uploads take up, and what the last clean-up found. */
export async function storageSummary(): Promise<StorageSummary> {
  const [kinds, row] = await Promise.all([
    prisma.communityMedia.groupBy({
      by: ['kind'],
      where: { deleteAfter: null },
      _count: { _all: true },
      _sum: { storedBytes: true },
    }),
    prisma.systemConfig.findUnique({ where: { key: CLEAN_UP_KEY } }),
  ]);
  const byKind = kinds
    .map((k) => ({ kind: k.kind, files: k._count._all, bytes: Number(k._sum.storedBytes ?? 0) }))
    .sort((a, b) => b.bytes - a.bytes);
  return {
    files: byKind.reduce((sum, k) => sum + k.files, 0),
    bytes: byKind.reduce((sum, k) => sum + k.bytes, 0),
    byKind,
    cleanUp: (row?.value as unknown as CleanUpReport | undefined) ?? null,
  };
}
