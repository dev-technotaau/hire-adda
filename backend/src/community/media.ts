import { randomUUID } from 'crypto';
import path from 'path';
import type { CommunityMedia, CommunityMediaKind, Prisma } from '@prisma/client';
import logger from '../config/logger';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import { copyR2Object, deleteFileFromR2, getFileUrl } from '../services/storage.service';
import { mediaIdsOf, type CommunityContent } from './content';

/**
 * A post's uploads: which post owns them, where their files are, and what
 * happens to them when a post is copied or deleted (PLAN.md 7.4). Uploading
 * and checking them is in uploads.ts; the nightly clean-up in upkeep.ts.
 *
 * An upload belongs to one post. A copied post gets copies of its own, so
 * deleting either never takes the other's files.
 */

/** Everything of the feed's in storage is under here, and the clean-up deletes nothing outside it */
export const MEDIA_FOLDER = 'community/';

/** A media row's files, by what they're for */
export interface MediaFiles {
  /** The file itself (a photo's largest size) */
  main: string;
  w480?: string;
  w960?: string;
  w1600?: string;
  /** A GIF's first frame, shown while it's paused */
  still?: string;
}

const isKey = (v: unknown): v is string => typeof v === 'string' && v.startsWith(MEDIA_FOLDER);

/** Every file a row has in storage, whatever it's for, once each. */
export const keysOf = (media: { files: Prisma.JsonValue }): string[] => [
  ...new Set(Object.values((media.files ?? {}) as Record<string, unknown>).filter(isKey)),
];

/** A row's files; anything that isn't one of the feed's own is left out. */
export function filesOf(media: { files: Prisma.JsonValue }): Partial<MediaFiles> {
  const raw = media.files as Record<string, unknown> | null;
  if (!raw || typeof raw !== 'object') return {};
  return Object.fromEntries(
    Object.entries(raw).filter(([, key]) => isKey(key))
  ) as Partial<MediaFiles>;
}

/** A media item as the website draws it. */
export interface MediaView {
  id: string;
  kind: CommunityMediaKind;
  status: CommunityMedia['status'];
  url: string | null;
  /** Narrower copies of a photo, for srcset */
  sizes: Array<{ width: number; url: string }>;
  still: string | null;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  pages: number | null;
  mimeType: string;
  size: number;
  fileName: string | null;
  blur: string | null;
  error: string | null;
}

const WIDTHS = [
  ['w480', 480],
  ['w960', 960],
  ['w1600', 1600],
] as const;

export function mediaView(m: CommunityMedia): MediaView {
  const files = filesOf(m);
  const longest = Math.max(m.width ?? 0, m.height ?? 0);
  const sizes = WIDTHS.flatMap(([name, side]) => {
    const key = files[name];
    if (!key || !m.width || !longest) return [];
    // The copies' longer side is `side`: srcset needs their real width
    const width = Math.round((m.width * Math.min(side, longest)) / longest);
    return [{ width, url: getFileUrl(key) }];
  });
  return {
    id: m.id,
    kind: m.kind,
    status: m.status,
    url: files.main ? getFileUrl(files.main) : null,
    sizes: sizes.filter((s, i) => sizes.findIndex((o) => o.width === s.width) === i),
    still: files.still ? getFileUrl(files.still) : null,
    width: m.width,
    height: m.height,
    durationMs: m.durationMs,
    pages: m.pages,
    mimeType: m.mimeType,
    size: m.size,
    fileName: m.fileName,
    blur: m.blur,
    error: m.error,
  };
}

const gone = () =>
  new AppError(
    'One of the uploads is no longer available. Add it again.',
    409,
    'COMMUNITY_MEDIA_GONE'
  );

/**
 * Give the uploads a post uses (in what's saved, and in its unsaved edits)
 * to it, and keep the list of them on it. Ones it no longer uses are
 * marked, and cleaned up once no earlier version uses them either. Runs
 * in the save's own transaction.
 */
export async function claimMedia(
  tx: Prisma.TransactionClient,
  postId: string,
  contents: Array<CommunityContent | null>,
  now: Date
): Promise<void> {
  const ids = [...new Set(contents.flatMap(mediaIdsOf))];
  if (ids.length > 0) {
    await tx.communityMedia.updateMany({
      where: { id: { in: ids }, deleteAfter: null, OR: [{ postId: null }, { postId }] },
      data: { postId, detachedAt: null },
    });
    // Someone else's, or already deleted: the save would show a missing picture
    const owned = await tx.communityMedia.count({
      where: { id: { in: ids }, postId, deleteAfter: null },
    });
    if (owned < ids.length) throw gone();
  }
  await tx.communityMedia.updateMany({
    where: { postId, detachedAt: null, ...(ids.length ? { id: { notIn: ids } } : {}) },
    data: { detachedAt: now },
  });
  await tx.communityPost.updateMany({ where: { id: postId }, data: { mediaIds: ids } });
}

/** Give a new post its own copies of another's uploads, as a map from old id to new. */
export const copyMedia = (
  content: CommunityContent,
  actorId: string
): Promise<Map<string, string>> => copyUploads(mediaIdsOf(content), actorId);

/**
 * A new post's content, with copies of any uploads that belong to another
 * post: "Keep mine as a new draft" starts from a post someone else changed.
 */
export async function withOwnMedia(
  content: CommunityContent,
  postId: string,
  actorId: string
): Promise<CommunityContent> {
  const ids = mediaIdsOf(content);
  if (ids.length === 0) return content;
  const rows = await prisma.communityMedia.findMany({
    where: { id: { in: ids } },
    select: { id: true, postId: true },
  });
  const others = rows.filter((m) => m.postId && m.postId !== postId).map((m) => m.id);
  if (others.length === 0) return content;
  const copies = await copyUploads(others, actorId);
  return withMedia(
    content,
    new Map(
      ids.flatMap((id): Array<[string, string]> => {
        const own = others.includes(id) ? copies.get(id) : id;
        return own ? [[id, own]] : [];
      })
    )
  );
}

async function copyUploads(ids: string[], actorId: string): Promise<Map<string, string>> {
  const copies = new Map<string, string>();
  if (ids.length === 0) return copies;
  const rows = await prisma.communityMedia.findMany({
    where: { id: { in: ids }, status: 'READY', deleteAfter: null },
  });
  const made: string[] = [];
  try {
    for (const row of rows) {
      const files: Record<string, string> = {};
      // A photo's largest size is the photo itself too, so it's copied once
      const copied = new Map<string, string>();
      for (const [name, key] of Object.entries(filesOf(row))) {
        let copy = copied.get(key);
        if (!copy) {
          copy = newKey(path.posix.extname(key));
          // Noted before it's made, so a copy that stops halfway isn't lost
          made.push(copy);
          await copyR2Object(key, copy);
          copied.set(key, copy);
        }
        files[name] = copy;
      }
      const added = await prisma.communityMedia.create({
        data: {
          kind: row.kind,
          status: row.status,
          fileName: row.fileName,
          mimeType: row.mimeType,
          size: row.size,
          storedBytes: row.storedBytes,
          width: row.width,
          height: row.height,
          durationMs: row.durationMs,
          pages: row.pages,
          files,
          blur: row.blur,
          createdById: actorId,
        },
        select: { id: true },
      });
      copies.set(row.id, added.id);
    }
  } catch (err) {
    // Nothing half copied: the rows made so far go too
    await prisma.communityMedia.deleteMany({ where: { id: { in: [...copies.values()] } } });
    await dropFiles(made).catch(() => undefined);
    logger.error('Community feed: a post’s uploads were not copied', {
      err: err instanceof Error ? err.message : err,
    });
    throw new AppError(
      'The photos and files couldn’t be copied right now. Please try again.',
      503,
      'COMMUNITY_STORAGE_UNAVAILABLE'
    );
  }
  return copies;
}

/** A post's content with its uploads swapped for their copies; ones without a copy go. */
export function withMedia(
  content: CommunityContent,
  copies: ReadonlyMap<string, string>
): CommunityContent {
  const swap = (id: string | null): string | null => (id ? (copies.get(id) ?? null) : null);
  return {
    ...content,
    media: content.media.flatMap((m) => {
      const id = swap(m.id);
      return id ? [{ ...m, id, coverId: swap(m.coverId) }] : [];
    }),
    files: content.files.flatMap((f) => {
      const id = swap(f.id);
      return id ? [{ ...f, id }] : [];
    }),
    link: content.link && { ...content.link, pictureId: swap(content.link.pictureId) },
  };
}

/** A new, unguessable place in storage. */
export const newKey = (ext: string): string =>
  `${MEDIA_FOLDER}${new Date().toISOString().slice(0, 7)}/${randomUUID()}${ext.toLowerCase()}`;

/** Delete files from storage; the ones that wouldn't go are returned. */
export async function removeFiles(keys: string[]): Promise<string[]> {
  const left: string[] = [];
  for (const key of keys) {
    if (!isKey(key)) continue;
    try {
      await deleteFileFromR2(key);
    } catch {
      left.push(key);
    }
  }
  return left;
}

/**
 * Mark a post's uploads, and its share pictures, to be deleted: called in
 * the transaction that deletes the post for good. The nightly clean-up
 * (clean-up.ts) then deletes the files.
 */
export async function markForDeletion(
  tx: Prisma.TransactionClient,
  post: { id: string; shareImages: Prisma.JsonValue },
  now: Date
): Promise<void> {
  await tx.communityMedia.updateMany({
    where: { postId: post.id },
    data: { postId: null, deleteAfter: now },
  });
  const pictures = Object.values((post.shareImages ?? {}) as Record<string, unknown>).filter(isKey);
  if (pictures.length > 0) {
    await tx.communityMedia.create({
      data: {
        kind: 'PICTURE',
        mimeType: 'image/jpeg',
        size: 0,
        files: Object.fromEntries(pictures.map((key, i) => [`share${i}`, key])),
        deleteAfter: now,
      },
    });
  }
}

/**
 * Keep a note of files about to be stored, marked to be deleted in a day:
 * if storing them stops halfway, the clean-up finds them. Drop the note
 * (`keepFiles`) once something else points to them.
 */
export async function noteFiles(keys: string[]): Promise<string> {
  const { id } = await prisma.communityMedia.create({
    data: {
      kind: 'PICTURE',
      mimeType: 'application/octet-stream',
      size: 0,
      files: Object.fromEntries(keys.map((key, i) => [`file${i}`, key])),
      deleteAfter: new Date(Date.now() + 24 * 60 * 60_000),
    },
    select: { id: true },
  });
  return id;
}

export async function keepFiles(noteId: string): Promise<void> {
  await prisma.communityMedia.deleteMany({ where: { id: noteId } });
}

/** Mark files that nothing points to any more, for the nightly clean-up. */
export async function dropFiles(keys: string[]): Promise<void> {
  const ours = keys.filter(isKey);
  if (ours.length === 0) return;
  await prisma.communityMedia.create({
    data: {
      kind: 'PICTURE',
      mimeType: 'application/octet-stream',
      size: 0,
      files: Object.fromEntries(ours.map((key, i) => [`file${i}`, key])),
      deleteAfter: new Date(),
    },
  });
}

/**
 * Delete uploads and other files straight away, when staff remove someone's
 * details (remove-details.ts): that can't wait for the nightly clean-up.
 * The uploads must already be marked. Returns how many files storage
 * wouldn't delete, which stay marked for the clean-up.
 */
export async function deleteNow(
  uploads: Array<{ id: string; files: Prisma.JsonValue }>,
  keys: string[]
): Promise<number> {
  let left = 0;
  for (const upload of uploads) {
    const stuck = await removeFiles(keysOf(upload));
    left += stuck.length;
    if (stuck.length === 0) await prisma.communityMedia.deleteMany({ where: { id: upload.id } });
  }
  const stuck = await removeFiles(keys);
  await dropFiles(stuck);
  return left + stuck.length;
}

/**
 * Delete what's marked: the files first, and each row only once its files
 * are gone. Only the nightly clean-up calls this, once Settings allows it.
 */
export async function finishDeleting(
  limit: number,
  now: Date
): Promise<{ deleted: number; left: number }> {
  const rows = await prisma.communityMedia.findMany({
    where: { deleteAfter: { lte: now } },
    orderBy: { deleteAfter: 'asc' },
    select: { id: true, files: true },
    take: limit,
  });
  let deleted = 0;
  for (const row of rows) {
    if ((await removeFiles(keysOf(row))).length > 0) continue;
    await prisma.communityMedia.deleteMany({ where: { id: row.id } });
    deleted += 1;
  }
  return { deleted, left: rows.length - deleted };
}
