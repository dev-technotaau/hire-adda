import type { Prisma, WaMediaLibraryItem } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import {
  assertAutoMediaUsable,
  releaseAutoMediaOwner,
  syncAutoMediaOwner,
} from './whatsapp-auto-media.service';
import type { WaReplyContent } from '../utils/wa-reply-content';

/**
 * The media library: files the team saved to send again and again (a brochure,
 * a price list, a photo of the office), one click from the composer.
 *
 * Each file is one of the automatic replies' stored files (WaAutoMedia, in R2),
 * uploaded through POST /media-library/media and owned by its item as
 * `library:<id>`, so the nightly sweep keeps it and deleting the item deletes
 * the file. A send goes out like a saved reply's file (sendReplyContent).
 */

export const LIBRARY_KINDS = ['image', 'video', 'audio', 'document', 'sticker'] as const;
export type LibraryKind = (typeof LIBRARY_KINDS)[number];
const TITLE_MAX = 120;
const CAPTION_MAX = 1024;
const TAGS_MAX = 20;

const owner = (id: string) => `library:${id}`;
const captionable = (kind: string) => kind !== 'audio' && kind !== 'sticker';

interface StoredFile {
  key: string;
  mime: string;
  filename: string;
  size: number;
}

function readFile(raw: unknown): StoredFile {
  const f = raw as Partial<StoredFile> | null;
  if (
    !f ||
    typeof f.key !== 'string' ||
    !f.key ||
    typeof f.mime !== 'string' ||
    typeof f.filename !== 'string' ||
    typeof f.size !== 'number'
  ) {
    throw new AppError('Upload the file first', 400, 'WA_LIBRARY_FILE_REQUIRED');
  }
  return { key: f.key, mime: f.mime, filename: f.filename, size: f.size };
}

/** The item as the message a send puts out */
export function itemContent(
  item: Pick<WaMediaLibraryItem, 'kind' | 'file' | 'caption'>,
  caption?: string | null
): WaReplyContent {
  const file = readFile(item.file);
  const text = (caption ?? item.caption ?? '').trim();
  return {
    type: 'media',
    kind: item.kind as LibraryKind,
    file,
    ...(text && captionable(item.kind) ? { caption: text } : {}),
    ...(item.kind === 'document' ? { filename: file.filename } : {}),
  };
}

const cleanTags = (tags: unknown): string[] =>
  Array.isArray(tags)
    ? [
        ...new Set(
          tags
            .filter((t): t is string => typeof t === 'string')
            .map((t) => t.trim().toLowerCase())
            .filter(Boolean)
            .map((t) => t.slice(0, 40))
        ),
      ].slice(0, TAGS_MAX)
    : [];

function cleanTitle(raw: unknown): string {
  const title = typeof raw === 'string' ? raw.trim() : '';
  if (!title) throw new AppError('Give the file a name', 400, 'WA_LIBRARY_TITLE_REQUIRED');
  return title.slice(0, TITLE_MAX);
}

function cleanCaption(raw: unknown, kind: string): string | null {
  const caption = typeof raw === 'string' ? raw.trim() : '';
  if (!caption || !captionable(kind)) return null;
  return caption.slice(0, CAPTION_MAX);
}

/** The library, most used first; `q` matches the name and the tags */
export async function listLibrary(opts: { q?: string | null; kind?: string | null } = {}) {
  const q = opts.q?.trim();
  const where: Prisma.WaMediaLibraryItemWhereInput = {
    ...(opts.kind && (LIBRARY_KINDS as readonly string[]).includes(opts.kind)
      ? { kind: opts.kind }
      : {}),
    ...(q
      ? {
          OR: [{ title: { contains: q, mode: 'insensitive' } }, { tags: { has: q.toLowerCase() } }],
        }
      : {}),
  };
  return prisma.waMediaLibraryItem.findMany({
    where,
    orderBy: [{ useCount: 'desc' }, { createdAt: 'desc' }],
    take: 300,
  });
}

export async function createLibraryItem(
  input: { title: string; kind: string; file: unknown; caption?: string | null; tags?: string[] },
  by: string | null
) {
  if (!(LIBRARY_KINDS as readonly string[]).includes(input.kind)) {
    throw new AppError('That kind of file cannot be sent', 400, 'WA_LIBRARY_KIND');
  }
  const file = readFile(input.file);
  const content: WaReplyContent = { type: 'media', kind: input.kind as LibraryKind, file };
  await assertAutoMediaUsable([content], null);
  const row = await prisma.waMediaLibraryItem.create({
    data: {
      title: cleanTitle(input.title),
      kind: input.kind,
      file: file as unknown as Prisma.InputJsonValue,
      caption: cleanCaption(input.caption, input.kind),
      tags: cleanTags(input.tags),
      createdBy: by,
    },
  });
  await syncAutoMediaOwner(owner(row.id), [content]);
  return row;
}

/** Rename it, or change its caption or tags (a different file is a new item) */
export async function updateLibraryItem(
  id: string,
  patch: { title?: string; caption?: string | null; tags?: string[] }
) {
  const row = await prisma.waMediaLibraryItem.findUnique({ where: { id } });
  if (!row) throw new AppError('File not found', 404, 'WA_LIBRARY_NOT_FOUND');
  return prisma.waMediaLibraryItem.update({
    where: { id },
    data: {
      ...(patch.title !== undefined ? { title: cleanTitle(patch.title) } : {}),
      ...(patch.caption !== undefined ? { caption: cleanCaption(patch.caption, row.kind) } : {}),
      ...(patch.tags !== undefined ? { tags: cleanTags(patch.tags) } : {}),
    },
  });
}

/** Out of the library, and its file deleted */
export async function deleteLibraryItem(id: string) {
  const row = await prisma.waMediaLibraryItem.findUnique({ where: { id } });
  if (!row) throw new AppError('File not found', 404, 'WA_LIBRARY_NOT_FOUND');
  await prisma.waMediaLibraryItem.delete({ where: { id } });
  await releaseAutoMediaOwner(owner(id));
  return { id };
}

/** Send it in a chat, with its caption or another one */
export async function sendLibraryItem(
  conversationId: string,
  id: string,
  opts: { caption?: string | null; actorUserId: string | null }
) {
  const row = await prisma.waMediaLibraryItem.findUnique({ where: { id } });
  if (!row) throw new AppError('File not found', 404, 'WA_LIBRARY_NOT_FOUND');
  const { sendReplyContent } = await import('./whatsapp-reply-content.service');
  const sent = await sendReplyContent(conversationId, itemContent(row, opts.caption), {
    actorUserId: opts.actorUserId,
  });
  await prisma.waMediaLibraryItem
    .update({ where: { id }, data: { useCount: { increment: 1 }, lastUsedAt: new Date() } })
    .catch(() => undefined);
  return sent;
}
