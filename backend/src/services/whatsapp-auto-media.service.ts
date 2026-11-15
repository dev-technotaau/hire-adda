import { randomUUID } from 'crypto';
import path from 'path';
import { pipeline } from 'stream/promises';
import type { Response } from 'express';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import {
  R2RangeNotSatisfiableError,
  deleteFileFromR2,
  getObjectStream,
  listObjectKeys,
} from './storage.service';
import { contentListFiles, type ContentList } from '../utils/wa-reply-content';

/**
 * The files automatic replies send: a welcome photo, a saved reply's PDF, a bot
 * step's video, an FAQ answer's voice note.
 *
 * Kept in R2 under AUTO_MEDIA_PREFIX (outside the archive and send-later
 * prefixes, whose sweeps know nothing of them), one WaAutoMedia row each. An
 * upload belongs to nobody until the reply naming it is saved: then its
 * `owner` is that reply ("settings:welcome", "faq:<id>", "canned:<id>",
 * "rule:<id>", "botstep:<id>"). Saving a new version deletes the files the old
 * one used and this one doesn't; deleting the reply deletes its files; and the
 * nightly media sweep deletes uploads nobody claimed within a day.
 */

export const AUTO_MEDIA_PREFIX = 'whatsapp-auto-media/';

/** How long an upload may wait unclaimed (an editor left open, a reply never saved) */
export const AUTO_MEDIA_UNCLAIMED_MS = 24 * 60 * 60 * 1000;

/** A new upload's key under AUTO_MEDIA_PREFIX, keeping the file's extension. */
export function newAutoMediaKey(filename: string): string {
  const ext = path
    .extname(filename)
    .replace(/[^A-Za-z0-9.]/g, '')
    .slice(0, 12);
  return `${AUTO_MEDIA_PREFIX}${randomUUID()}${ext}`;
}

/** The key for the id a preview URL carries (the key's last part), or null. */
export function autoMediaKeyFromId(id: string): string | null {
  return /^[0-9a-f-]{36}(\.[A-Za-z0-9]{1,11})?$/.test(id) ? `${AUTO_MEDIA_PREFIX}${id}` : null;
}

/**
 * Check that every file a reply names is one of our uploads and is not another
 * reply's, before the reply is saved. `owner` is the reply's own owner name when
 * it already exists (its files are its own).
 */
export async function assertAutoMediaUsable(
  contents: ContentList,
  owner: string | null
): Promise<void> {
  const keys = contentListFiles(contents).map((f) => f.key);
  if (keys.length === 0) return;
  const rows = await prisma.waAutoMedia.findMany({
    where: { key: { in: keys } },
    select: { key: true, owner: true },
  });
  for (const key of keys) {
    const row = rows.find((r) => r.key === key);
    if (!row) {
      throw new AppError(
        'A file in this message is no longer available. Attach it again.',
        400,
        'WA_AUTO_MEDIA_UNKNOWN'
      );
    }
    if (row.owner && row.owner !== owner) {
      throw new AppError(
        'A file in this message belongs to another reply. Attach your own copy.',
        400,
        'WA_AUTO_MEDIA_TAKEN'
      );
    }
  }
}

/** Delete files: their rows, then their objects (best-effort; the nightly sweep finishes). */
export async function deleteAutoMedia(keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  await prisma.waAutoMedia.deleteMany({ where: { key: { in: keys } } });
  for (const key of keys) {
    void deleteFileFromR2(key).catch((err) =>
      logger.warn(`WhatsApp auto media: could not delete ${key}: ${(err as Error).message}`)
    );
  }
}

/**
 * After a reply is saved: its files become `owner`'s, and the files its previous
 * version had that this one no longer uses are deleted.
 */
export async function syncAutoMediaOwner(
  owner: string,
  next: ContentList,
  previous: ContentList = [],
  /** Files to keep even when dropped (a bot flow's published versions use them) */
  keep?: Set<string>
): Promise<void> {
  const nextKeys = contentListFiles(next).map((f) => f.key);
  if (nextKeys.length > 0) {
    await prisma.waAutoMedia.updateMany({
      where: { key: { in: nextKeys }, OR: [{ owner: null }, { owner }] },
      data: { owner },
    });
  }
  const keepNext = new Set(nextKeys);
  const dropped = contentListFiles(previous)
    .map((f) => f.key)
    .filter((k) => !keepNext.has(k) && !keep?.has(k));
  await deleteAutoMedia([...new Set(dropped)]);
}

/** A reply was deleted: every file it owned goes with it. */
export async function releaseAutoMediaOwner(owner: string, keep?: Set<string>): Promise<void> {
  const rows = await prisma.waAutoMedia.findMany({ where: { owner }, select: { key: true } });
  await deleteAutoMedia(rows.map((r) => r.key).filter((k) => !keep?.has(k)));
}

/**
 * Stream one of our files to the browser (the editors' previews), with range
 * requests for video and audio, as the inbox's media route does.
 */
export async function streamAutoMedia(key: string, res: Response): Promise<void> {
  const row = await prisma.waAutoMedia.findUnique({ where: { key } });
  if (!row) throw new AppError('File not found', 404, 'WA_AUTO_MEDIA_NOT_FOUND');
  const range = typeof res.req?.headers?.range === 'string' ? res.req.headers.range : undefined;
  try {
    const object = await getObjectStream(row.key, range);
    res.status(object.status);
    res.setHeader('Content-Type', row.mime || object.contentType || 'application/octet-stream');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('Accept-Ranges', 'bytes');
    if (object.contentLength != null) res.setHeader('Content-Length', String(object.contentLength));
    if (object.contentRange) res.setHeader('Content-Range', object.contentRange);
    await pipeline(object.body, res);
  } catch (err) {
    if (err instanceof R2RangeNotSatisfiableError) {
      res.setHeader('Accept-Ranges', 'bytes');
      res.status(416).json({ success: false, error: { message: 'Range not satisfiable' } });
      return;
    }
    if (res.headersSent) {
      res.end();
      return;
    }
    throw new AppError('The file could not be read', 502, 'WA_AUTO_MEDIA_READ_FAILED');
  }
}

/**
 * The nightly part of the media sweep: uploads no reply claimed within a day,
 * and objects under the prefix with no row at all (a crash between the upload
 * and the row). Bounded by the sweep's deadline like its other passes.
 */
export async function sweepAutoMedia(
  deadline: number
): Promise<{ deleted: number; budgetExhausted: boolean }> {
  const cutoff = new Date(Date.now() - AUTO_MEDIA_UNCLAIMED_MS);
  let deleted = 0;
  const unclaimed = await prisma.waAutoMedia.findMany({
    where: { owner: null, createdAt: { lt: cutoff } },
    select: { key: true },
    take: 500,
  });
  if (unclaimed.length > 0) {
    await deleteAutoMedia(unclaimed.map((r) => r.key));
    deleted += unclaimed.length;
  }

  let token: string | undefined;
  do {
    if (Date.now() >= deadline) return { deleted, budgetExhausted: true };
    let page: Awaited<ReturnType<typeof listObjectKeys>>;
    try {
      page = await listObjectKeys(AUTO_MEDIA_PREFIX, token);
    } catch (e) {
      logger.warn(`WhatsApp auto-media sweep listing failed: ${(e as Error).message}`);
      return { deleted, budgetExhausted: false };
    }
    token = page.nextToken;
    const old = page.objects
      .filter((o) => !o.lastModified || o.lastModified < cutoff)
      .map((o) => o.key);
    if (old.length === 0) continue;
    const known = new Set(
      (
        await prisma.waAutoMedia.findMany({
          where: { key: { in: old } },
          select: { key: true },
        })
      ).map((r) => r.key)
    );
    for (const key of old) {
      if (known.has(key)) continue;
      try {
        await deleteFileFromR2(key);
        deleted++;
      } catch (e) {
        logger.warn(`WhatsApp auto-media sweep could not delete ${key}: ${(e as Error).message}`);
      }
    }
  } while (token);
  return { deleted, budgetExhausted: false };
}
