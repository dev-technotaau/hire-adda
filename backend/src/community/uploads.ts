import path from 'path';
import sharp from 'sharp';
import type { CommunityMedia, CommunityMediaKind, Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import {
  copyR2Object,
  deleteFileFromR2,
  getObjectStream,
  getSignedUploadUrl,
  isR2Configured,
  putBufferToR2,
  readR2ObjectHead,
  type R2ObjectStream,
} from '../services/storage.service';
import { SCAN_HEAD_BYTES, scanFile } from '../utils/file-scan';
import { cleanLine } from '../utils/rich-text';
import type { Actor } from './access';
import { communityAudit } from './audit';
import { maskText } from './contact-text';
import {
  checkAudio,
  checkDocument,
  checkVideo,
  cleanGif,
  FILE_KINDS,
  imageType,
  type FileCheck,
  type FileKind,
  type RangeReader,
} from './file-checks';
import { dropFiles, filesOf, MEDIA_FOLDER, mediaView, newKey, type MediaView } from './media';
import { tellPerson } from './notify';
import { queueMediaCheck } from './queue';
import { getSettings, type CommunitySettings } from './settings';

/**
 * Uploading to a post (PLAN.md 7.4).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Photos, GIFs and pictures come through the API, which reads, cleans and
 * resizes them before they're stored. Videos, audio and files are too big
 * for that. They go straight from the browser to a temporary place in
 * storage, where they're checked in the background; only ones that pass are
 * copied to where posts use them from.
 *
 * Every upload's row is saved before its files, with where they'll be. So if
 * anything stops halfway, the nightly clean-up still finds them.
 */

const MB = 1024 * 1024;

export const UPLOAD_LIMITS = {
  photo: 10 * MB,
  gif: 8 * MB,
  gifFrames: 400,
  /** Width × height × frames */
  gifPixels: 200_000_000,
  video: 100 * MB,
  audio: 20 * MB,
  file: 20 * MB,
  /** A photo's shortest side, and its width and height multiplied */
  minSide: 40,
  maxPixels: 80_000_000,
} as const;

/** Kept by browsers and Cloudflare for a day at most: a deleted file is gone soon after */
const CACHE = 'public, max-age=86400';

/** A photo's copies, by their longer side: phones load only the size they need */
const SIZES = [
  ['w480', 480],
  ['w960', 960],
  ['w1600', 1600],
] as const;

export type PhotoUse = 'IMAGE' | 'PICTURE';
export type DirectKind = 'VIDEO' | 'AUDIO' | 'FILE';

function refused(message: string, code = 'COMMUNITY_UPLOAD_REFUSED'): AppError {
  const err = new AppError(message, 400, code) as AppError & { details?: unknown };
  err.details = [{ field: 'media', message, code: 'custom' }];
  return err;
}

const storageDown = () =>
  new AppError(
    'The upload couldn’t be saved right now. Your post is safe: please try the file again in a moment.',
    503,
    'COMMUNITY_STORAGE_UNAVAILABLE'
  );

/** Refuse a kind that's switched off in Settings. */
function assertAllowed(kind: CommunityMediaKind, posting: CommunitySettings['posting']): void {
  const [on, what] = {
    IMAGE: [posting.photos, 'Photos are'],
    GIF: [posting.photos, 'GIFs are'],
    VIDEO: [posting.videos, 'Video uploads are'],
    AUDIO: [posting.audio, 'Audio uploads are'],
    FILE: [posting.files, 'Files are'],
    PICTURE: [true, ''],
  }[kind] as [boolean, string];
  if (!on) throw refused(`${what} switched off in Settings.`, 'COMMUNITY_UPLOAD_OFF');
}

/** A file's name as it can be shown and downloaded: no path, no odd characters. */
export function safeName(original: string, ext: string): string {
  const unsafe = '\\/:*?"<>|;%';
  const base = Array.from(cleanLine(path.basename(original || 'file').normalize('NFC'), 120))
    .map((ch) => (ch.charCodeAt(0) < 32 || unsafe.includes(ch) ? '_' : ch))
    .join('');
  const stem = base
    .replace(/\.[^.]{1,8}$/, '')
    .replace(/^\.+|\.+$/g, '')
    .trim();
  return `${stem || 'file'}${ext}`;
}

/** Download it under its own name, in any script; its name never gives out a number. */
const downloadAs = (name: string): string => {
  const shown = maskText(name);
  const plain = shown.replace(/[^\x20-\x7e]|["\\]/g, '_');
  return `attachment; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(shown)}`;
};

// ── One thing at a time ───────────────────────────────────────────────

/** Photos worked on at once, so many uploads together can't slow the API down */
const AT_ONCE = 2;
const MAX_WAITING = 40;
let working = 0;
const waiting: Array<() => void> = [];

async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (working >= AT_ONCE) {
    if (waiting.length >= MAX_WAITING) {
      throw new AppError(
        'A lot of photos are being uploaded right now. Please try again in a moment.',
        503,
        'COMMUNITY_UPLOAD_BUSY'
      );
    }
    await new Promise<void>((resolve) => waiting.push(resolve));
  } else working += 1;
  try {
    return await work();
  } finally {
    // The next one takes this one's place
    const next = waiting.shift();
    if (next) next();
    else working -= 1;
  }
}

// ── Photos, GIFs and pictures ─────────────────────────────────────────

interface Prepared {
  kind: CommunityMediaKind;
  mimeType: string;
  width: number;
  height: number;
  durationMs?: number;
  blur: string;
  files: Array<{ name: string; data: Buffer; ext: string; mimeType: string }>;
  /** Which of them is the photo itself */
  main: string;
}

const unreadable = () =>
  refused('This photo couldn’t be read. Open it, save it again as a JPG, and add that.');

const open = (input: Buffer) =>
  sharp(input, { failOn: 'error', limitInputPixels: UPLOAD_LIMITS.maxPixels });

const tinyCopy = async (input: Buffer): Promise<string> => {
  const tiny = await open(input)
    .rotate()
    .resize(20, 20, { fit: 'inside' })
    .flatten({ background: '#ffffff' })
    .webp({ quality: 40 })
    .toBuffer();
  return `data:image/webp;base64,${tiny.toString('base64')}`;
};

async function preparePhoto(input: Buffer, kind: PhotoUse): Promise<Prepared> {
  try {
    // Turned upright first, so the sizes are of what people see
    const meta = await open(input).metadata();
    const turned = (meta.orientation ?? 1) >= 5;
    const width = (turned ? meta.height : meta.width) ?? 0;
    const height = (turned ? meta.width : meta.height) ?? 0;
    if (Math.min(width, height) < UPLOAD_LIMITS.minSide) {
      throw refused(
        `This picture is too small. Use one at least ${UPLOAD_LIMITS.minSide} pixels on each side.`
      );
    }

    const longest = Math.max(width, height);
    const needed: Array<(typeof SIZES)[number]> = [];
    for (const size of SIZES) {
      needed.push(size);
      if (size[1] >= longest) break;
    }
    const files: Prepared['files'] = [];
    let shown = { width, height };
    for (const [name, side] of needed) {
      // Written again from its pixels alone: no location, camera details or
      // anything added to the file. Sharp colour edges keep posters' text clear.
      const { data, info } = await open(input)
        .rotate()
        .resize(side, side, { fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#ffffff' })
        .webp({ quality: 82, smartSubsample: true })
        .toBuffer({ resolveWithObject: true });
      files.push({ name, data, ext: '.webp', mimeType: 'image/webp' });
      shown = { width: info.width, height: info.height };
    }
    return {
      kind,
      mimeType: 'image/webp',
      ...shown,
      blur: await tinyCopy(input),
      files,
      main: files[files.length - 1].name,
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw unreadable();
  }
}

async function prepareGif(input: Buffer): Promise<Prepared> {
  if (input.length > UPLOAD_LIMITS.gif) {
    throw refused('Each GIF can be up to 8 MB. Make it shorter or smaller, or add it as a video.');
  }
  const gif = cleanGif(input);
  if (!gif) throw refused('This GIF couldn’t be read. Save it again, then add it.');
  if (
    gif.frames > UPLOAD_LIMITS.gifFrames ||
    gif.width * gif.height * gif.frames > UPLOAD_LIMITS.gifPixels
  ) {
    throw refused(
      'This GIF is too long or too large for phones to play smoothly. Make it shorter or smaller, or add it as a video.'
    );
  }
  try {
    // Its first frame, shown while it's paused. This also proves it opens.
    const still = await open(gif.data).webp({ quality: 82 }).toBuffer();
    return {
      kind: 'GIF',
      mimeType: 'image/gif',
      width: gif.width,
      height: gif.height,
      durationMs: gif.durationMs,
      blur: await tinyCopy(gif.data),
      files: [
        { name: 'main', data: gif.data, ext: '.gif', mimeType: 'image/gif' },
        { name: 'still', data: still, ext: '.webp', mimeType: 'image/webp' },
      ],
      main: 'main',
    };
  } catch {
    throw refused('This GIF couldn’t be read. Save it again, then add it.');
  }
}

async function prepare(input: Buffer, use: PhotoUse): Promise<Prepared> {
  switch (imageType(input)) {
    case 'heic':
      throw refused(
        'This is a HEIC photo, which iPhones use and many other devices can’t show. On the iPhone, open the photo, tap Share › Options › Most Compatible, save it, and add that. Or open it on a computer and save it as a JPG.'
      );
    case 'gif':
      return use === 'IMAGE' ? prepareGif(input) : preparePhoto(input, use);
    case null:
      throw refused('Add the photo as a JPG, PNG, WebP, AVIF or GIF file.');
    default:
      return preparePhoto(input, use);
  }
}

/** Check, clean, resize and keep a photo or GIF (or a cover, logo or link picture). */
export async function storePhoto(
  file: { buffer: Buffer; originalname?: string } | undefined,
  use: PhotoUse,
  actor: Actor
): Promise<MediaView> {
  const input = file?.buffer;
  if (!input?.length) throw refused('Choose a photo to add.');
  if (input.length > UPLOAD_LIMITS.photo) throw refused('Each photo can be up to 10 MB.');
  const { posting } = await getSettings();
  assertAllowed(use, posting);
  const prepared = await inTurn(() => prepare(input, use));
  const media = await storePrepared(prepared, safeName(file?.originalname ?? '', ''), actor.id);
  await communityAudit('COMMUNITY_MEDIA_UPLOADED', {
    actor,
    entity: 'CommunityMedia',
    entityId: media.id,
    details: { kind: media.kind, bytes: media.storedBytes },
  });
  return mediaView(media);
}

/** Keep a picture made or fetched by us (a link's preview), cleaned like any other. */
export async function storePicture(input: Buffer, actorId: string): Promise<CommunityMedia | null> {
  try {
    if (input.length > UPLOAD_LIMITS.photo) return null;
    const type = imageType(input);
    if (type === null || type === 'heic') return null;
    const prepared = await inTurn(() => preparePhoto(input, 'PICTURE'));
    return await storePrepared(prepared, 'Link picture', actorId);
  } catch {
    // A link's card is fine without its picture
    return null;
  }
}

async function storePrepared(
  prepared: Prepared,
  fileName: string,
  actorId: string
): Promise<CommunityMedia> {
  const keys = new Map(prepared.files.map((f) => [f.name, newKey(f.ext)]));
  const files: Record<string, string> = Object.fromEntries(keys);
  files.main = keys.get(prepared.main) as string;
  const storedBytes = prepared.files.reduce((sum, f) => sum + f.data.length, 0);

  const row = await prisma.communityMedia.create({
    data: {
      kind: prepared.kind,
      status: 'PROCESSING',
      fileName,
      mimeType: prepared.mimeType,
      size: prepared.files.find((f) => f.name === prepared.main)?.data.length ?? 0,
      storedBytes,
      width: prepared.width,
      height: prepared.height,
      durationMs: prepared.durationMs ?? null,
      files,
      blur: prepared.blur,
      createdById: actorId,
    },
  });
  try {
    if (!isR2Configured()) throw new Error('Storage is not configured');
    for (const f of prepared.files) {
      const scan = scanFile(f.data, `photo${f.ext}`, f.mimeType, 100 * MB);
      if (!scan.safe) throw new Error(scan.reason ?? 'refused by the scan');
      await putBufferToR2(f.data, keys.get(f.name) as string, f.mimeType, { cacheControl: CACHE });
    }
    return await prisma.communityMedia.update({
      where: { id: row.id },
      data: { status: 'READY' },
    });
  } catch (err) {
    logger.error('Community feed: a photo was not stored', {
      err: err instanceof Error ? err.message : err,
    });
    // Whatever was stored goes with the row, in the nightly clean-up
    await prisma.communityMedia
      .update({
        where: { id: row.id },
        data: { status: 'FAILED', deleteAfter: new Date() },
      })
      .catch(() => undefined);
    throw storageDown();
  }
}

// ── Videos, audio and files ───────────────────────────────────────────

/** Where uploads wait to be checked. Nothing in a post is ever served from here. */
export const INCOMING = `${MEDIA_FOLDER}incoming/`;

/** How long the browser has to start sending a file (it can then take as long as it needs) */
const UPLOAD_SECONDS = 15 * 60;

/** What the browser says each kind is: its bytes decide later */
const DIRECT: Record<
  DirectKind,
  { max: number; types: Record<string, string>; limit: string; wrong: string }
> = {
  VIDEO: {
    max: UPLOAD_LIMITS.video,
    types: { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm' },
    limit: 'Each video can be up to 100 MB. For a longer one, add its YouTube or Vimeo link.',
    wrong: 'Add the video as an MP4 or WebM file.',
  },
  AUDIO: {
    max: UPLOAD_LIMITS.audio,
    types: { '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4' },
    limit: 'Each audio clip can be up to 20 MB.',
    wrong: 'Add the audio as an MP3 or M4A file.',
  },
  FILE: {
    max: UPLOAD_LIMITS.file,
    types: {
      '.pdf': 'application/pdf',
      '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      '.csv': 'text/csv',
      '.txt': 'text/plain',
    },
    limit: 'Each file can be up to 20 MB.',
    wrong: 'Add a PDF, DOCX, XLSX, PPTX, CSV or TXT file.',
  },
};

const OLD_OFFICE = new Set(['.doc', '.xls', '.ppt']);
const MACROS = new Set(['.docm', '.xlsm', '.pptm', '.dotm', '.xltm', '.xlsb']);

export interface DirectUpload {
  id: string;
  /** Where to send the file, with exactly this type */
  url: string;
  contentType: string;
}

/** Start sending a video, audio clip or file straight to storage. */
export async function startUpload(
  input: { kind: DirectKind; fileName: string; size: number },
  actor: Actor
): Promise<DirectUpload> {
  const rules = DIRECT[input.kind];
  const ext = path.extname(input.fileName).toLowerCase();
  if (OLD_OFFICE.has(ext)) {
    throw refused(`Older Office files can’t be added. Save it as ${ext}x, and add that.`);
  }
  if (MACROS.has(ext)) {
    throw refused('Files with macros can’t be added. Save it as a normal file, and add that.');
  }
  const contentType = rules.types[ext];
  if (!contentType) throw refused(rules.wrong);
  if (input.size > rules.max) throw refused(rules.limit);
  if (input.size <= 0) throw refused('This file is empty.');
  const { posting } = await getSettings();
  assertAllowed(input.kind, posting);
  if (!isR2Configured()) throw storageDown();

  const key = `${INCOMING}${path.posix.basename(newKey(ext))}`;
  const row = await prisma.communityMedia.create({
    data: {
      kind: input.kind,
      status: 'PROCESSING',
      fileName: safeName(input.fileName, ext),
      mimeType: contentType,
      size: input.size,
      files: { incoming: key },
      createdById: actor.id,
    },
    select: { id: true },
  });
  try {
    return {
      id: row.id,
      url: await getSignedUploadUrl(key, contentType, UPLOAD_SECONDS),
      contentType,
    };
  } catch {
    await prisma.communityMedia.deleteMany({ where: { id: row.id } });
    throw storageDown();
  }
}

const incomingOf = (media: { files: Prisma.JsonValue }): string | null => {
  const key = (media.files as Record<string, unknown> | null)?.incoming;
  return typeof key === 'string' && key.startsWith(INCOMING) ? key : null;
};

/** What the browser measured, for files that don't say (a WebM's size): only used for layout */
export interface Measured {
  width?: number | null;
  height?: number | null;
  durationMs?: number | null;
}

const within = (value: number | null | undefined, max: number): number | null =>
  value && Number.isFinite(value) && value > 0 && value <= max ? Math.round(value) : null;

/** The file has been sent: check it in the background. */
export async function finishUpload(
  id: string,
  measured: Measured,
  actor: Actor
): Promise<MediaView> {
  const row = await prisma.communityMedia.findUnique({ where: { id } });
  if (!row || row.createdById !== actor.id || row.deleteAfter) {
    throw new AppError(
      'This upload isn’t there any more. Add the file again.',
      404,
      'COMMUNITY_MEDIA_GONE'
    );
  }
  const key = incomingOf(row);
  // Already checked, or being checked: a repeated request changes nothing
  if (row.status !== 'PROCESSING' || !key) return mediaView(row);

  let size: number;
  try {
    ({ size } = await readR2ObjectHead(key, 1));
  } catch {
    throw new AppError(
      'The file hasn’t arrived yet. Check your connection, then try again.',
      409,
      'COMMUNITY_UPLOAD_INCOMPLETE'
    );
  }
  const saved = await prisma.communityMedia.update({
    where: { id },
    data: {
      size,
      width: within(measured.width, 20_000),
      height: within(measured.height, 20_000),
      durationMs: within(measured.durationMs, 12 * 60 * 60_000),
    },
  });
  await queueMediaCheck(id);
  await communityAudit('COMMUNITY_MEDIA_UPLOADED', {
    actor,
    entity: 'CommunityMedia',
    entityId: id,
    details: { kind: row.kind, bytes: size },
  });
  return mediaView(saved);
}

/** Read part of a stored file. */
async function readRange(key: string, start: number, length: number): Promise<Buffer> {
  if (length <= 0) return Buffer.alloc(0);
  const { body } = await getObjectStream(key, `bytes=${start}-${start + length - 1}`);
  const chunks: Buffer[] = [];
  let read = 0;
  for await (const chunk of body) {
    const part = Buffer.from(chunk as Uint8Array);
    chunks.push(part);
    read += part.length;
    if (read >= length) break;
  }
  return Buffer.concat(chunks).subarray(0, length);
}

const reader = (key: string, size: number): RangeReader => ({
  size,
  read: (start, length) =>
    start >= size
      ? Promise.resolve(Buffer.alloc(0))
      : readRange(key, start, Math.min(length, size - start)),
});

async function checkFile(media: CommunityMedia, key: string, size: number): Promise<FileCheck> {
  const rules = DIRECT[media.kind as DirectKind];
  if (size === 0) return { ok: false, message: 'This file is empty.' };
  if (size > rules.max) return { ok: false, message: rules.limit };
  const file = reader(key, size);
  if (media.kind === 'VIDEO') return checkVideo(file);
  if (media.kind === 'AUDIO') return checkAudio(file);

  const ext = path.extname(media.fileName ?? '').toLowerCase();
  if (!FILE_KINDS.includes(ext as FileKind)) return { ok: false, message: rules.wrong };
  const head = await file.read(0, SCAN_HEAD_BYTES);
  const scan = scanFile(head, `file${ext}`, media.mimeType, rules.max, size);
  if (!scan.safe) {
    return { ok: false, message: 'This file has something unsafe in it, so it can’t be added.' };
  }
  return checkDocument(await file.read(0, size), ext);
}

const WHAT: Partial<Record<CommunityMediaKind, string>> = {
  VIDEO: 'video',
  AUDIO: 'audio clip',
  FILE: 'file',
};

/**
 * Check an upload that went straight to storage (a background job). One that
 * passes is copied to its own place, with the type its bytes say it is; the
 * one that was sent is then removed. Safe to run again at any point.
 */
export async function checkUpload(id: string): Promise<{ status: string }> {
  const media = await prisma.communityMedia.findUnique({ where: { id } });
  const incoming = media && incomingOf(media);
  if (!media || media.status !== 'PROCESSING' || media.deleteAfter || !incoming) {
    return { status: media?.status ?? 'GONE' };
  }
  // A failure to read it isn't the file's fault: the job tries again
  const { size } = await readR2ObjectHead(incoming, 1);
  const check = await checkFile(media, incoming, size);
  if (!check.ok) return failUpload(media, check.message);

  // Its place is saved before it's copied there, so the clean-up knows of it
  const main = filesOf(media).main ?? newKey(check.ext);
  await prisma.communityMedia.updateMany({
    where: { id, status: 'PROCESSING' },
    data: { files: { incoming, main } },
  });
  await copyR2Object(incoming, main, {
    contentType: check.mimeType,
    cacheControl: CACHE,
    // PDFs open on the page; everything else downloads under its own name
    contentDisposition:
      media.kind === 'FILE'
        ? check.mimeType === 'application/pdf'
          ? 'inline'
          : downloadAs(media.fileName ?? `file${check.ext}`)
        : undefined,
  });
  const { count } = await prisma.communityMedia.updateMany({
    where: { id, status: 'PROCESSING' },
    data: {
      status: 'READY',
      error: null,
      mimeType: check.mimeType,
      size,
      storedBytes: size,
      width: check.width ?? media.width,
      height: check.height ?? media.height,
      durationMs: check.durationMs ?? media.durationMs,
      pages: check.pages ?? null,
      files: { main },
    },
  });
  if (count > 0) await removeIncoming(incoming);
  return { status: 'READY' };
}

/** It didn't pass: say why, where it was uploaded and to whoever uploaded it. */
async function failUpload(media: CommunityMedia, message: string): Promise<{ status: string }> {
  const incoming = incomingOf(media);
  const { count } = await prisma.communityMedia.updateMany({
    where: { id: media.id, status: 'PROCESSING' },
    data: { status: 'FAILED', error: message },
  });
  if (count === 0) return { status: 'FAILED' };
  if (incoming) await removeIncoming(incoming);
  const what = WHAT[media.kind] ?? 'upload';
  await tellPerson(media.createdById, 'community.posts.edit', {
    title: `A ${what} couldn’t be added`,
    message: `“${maskText(media.fileName ?? what)}”: ${message}`.slice(0, 500),
    type: 'WARNING',
    link: media.postId
      ? `/super-admin/community/posts/${media.postId}/edit`
      : '/super-admin/community/drafts',
    metadata: { mediaId: media.id },
  });
  return { status: 'FAILED' };
}

/** Every try at checking it failed (storage was down, say). */
export async function giveUpUpload(id: string): Promise<void> {
  const media = await prisma.communityMedia.findUnique({ where: { id } });
  if (media?.status === 'PROCESSING') {
    await failUpload(media, 'It couldn’t be checked right now. Please add it again.');
  }
}

/**
 * The copy that was sent isn't needed once the upload is checked (an
 * accepted one has its own). If storage can't remove it now, the nightly
 * clean-up does.
 */
async function removeIncoming(key: string): Promise<void> {
  if (!key.startsWith(INCOMING)) return;
  try {
    await deleteFileFromR2(key);
  } catch (err) {
    logger.warn('Community feed: a temporary upload was not removed', {
      err: err instanceof Error ? err.message : err,
    });
    await dropFiles([key]).catch(() => undefined);
  }
}

// ── Reading them back ─────────────────────────────────────────────────

/** Uploads by id, for the editor to see when they're ready. */
export async function mediaByIds(ids: string[]): Promise<MediaView[]> {
  if (ids.length === 0) return [];
  const rows = await prisma.communityMedia.findMany({
    where: { id: { in: ids }, deleteAfter: null },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [mediaView(row)] : [];
  });
}

/**
 * A photo's largest copy, through the API: the editor draws it to crop or
 * turn it, which browsers only allow for a picture from the same site.
 */
export async function photoToEdit(id: string): Promise<R2ObjectStream> {
  const media = await prisma.communityMedia.findUnique({ where: { id } });
  const main = media && filesOf(media).main;
  if (!media || media.deleteAfter || !main || !['IMAGE', 'PICTURE'].includes(media.kind)) {
    throw new AppError('This photo isn’t there any more.', 404, 'COMMUNITY_MEDIA_GONE');
  }
  return getObjectStream(main);
}
