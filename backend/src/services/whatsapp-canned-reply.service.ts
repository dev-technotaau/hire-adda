import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import {
  assertAutoMediaUsable,
  releaseAutoMediaOwner,
  syncAutoMediaOwner,
} from './whatsapp-auto-media.service';
import { sendReplyContent } from './whatsapp-reply-content.service';
import {
  readReplyContent,
  splitReplyContent,
  type WaReplyContent,
} from '../utils/wa-reply-content';

/**
 * Saved replies: reusable messages for the inbox composer, shared across admins.
 *
 * A reply is any WhatsApp message, not only text (`content`: a photo with its
 * caption, a document, buttons, a list, a location...), and may have a
 * `shortcut` typed after "/" in the composer to pick it, as the WhatsApp
 * Business app's quick replies are. Its files are its own (owner "canned:<id>").
 */

const owner = (id: string) => `canned:${id}`;

export function listCannedReplies() {
  return prisma.waCannedReply.findMany({ orderBy: { title: 'asc' } });
}

/** The text and content columns for what the editor sent. */
function columns(input: { text?: string | null; content?: WaReplyContent | null }) {
  if (input.content) {
    const split = splitReplyContent(input.content);
    return { text: split.text ?? '', content: split.content };
  }
  return { text: (input.text ?? '').trim(), content: null };
}

const jsonOrNull = (v: WaReplyContent | null) =>
  v ? (v as unknown as Prisma.InputJsonValue) : Prisma.DbNull;

/** A shortcut another reply has is refused by name (the unique index). */
function rethrow(err: unknown): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      throw new AppError(
        'Another saved reply already has this shortcut. Choose another.',
        409,
        'WA_CANNED_SHORTCUT_TAKEN'
      );
    }
    if (err.code === 'P2025') {
      throw new AppError('Saved reply not found', 404, 'WA_CANNED_NOT_FOUND');
    }
  }
  throw err;
}

export async function createCannedReply(data: {
  title: string;
  text?: string | null;
  content?: WaReplyContent | null;
  shortcut?: string | null;
  createdBy: string;
}) {
  await assertAutoMediaUsable(data.content, null);
  const cols = columns(data);
  try {
    const row = await prisma.waCannedReply.create({
      data: {
        title: data.title.trim(),
        text: cols.text,
        content: jsonOrNull(cols.content),
        shortcut: data.shortcut?.trim() || null,
        createdBy: data.createdBy,
      },
    });
    await syncAutoMediaOwner(owner(row.id), cols.content);
    return row;
  } catch (err) {
    rethrow(err);
  }
}

export async function updateCannedReply(
  id: string,
  data: {
    title?: string;
    text?: string | null;
    content?: WaReplyContent | null;
    shortcut?: string | null;
  }
) {
  const before = await prisma.waCannedReply.findUnique({ where: { id } });
  if (!before) throw new AppError('Saved reply not found', 404, 'WA_CANNED_NOT_FOUND');
  const touchesMessage = data.text !== undefined || data.content !== undefined;
  if (touchesMessage) await assertAutoMediaUsable(data.content, owner(id));
  const cols = touchesMessage ? columns(data) : null;
  try {
    const row = await prisma.waCannedReply.update({
      where: { id },
      data: {
        ...(data.title !== undefined ? { title: data.title.trim() } : {}),
        ...(cols ? { text: cols.text, content: jsonOrNull(cols.content) } : {}),
        ...(data.shortcut !== undefined ? { shortcut: data.shortcut?.trim() || null } : {}),
      },
    });
    if (cols) {
      await syncAutoMediaOwner(owner(id), cols.content, readReplyContent(before.content));
    }
    return row;
  } catch (err) {
    rethrow(err);
  }
}

export async function deleteCannedReply(id: string) {
  try {
    const row = await prisma.waCannedReply.delete({ where: { id } });
    await releaseAutoMediaOwner(owner(id));
    return row;
  } catch (err) {
    rethrow(err);
  }
}

/** A saved reply as the message it sends: its content, or its text. */
export function cannedReplyContent(row: { text: string; content: unknown }): WaReplyContent {
  return readReplyContent(row.content) ?? { type: 'text', text: row.text };
}

/**
 * Send a saved reply into a conversation as it is, by an agent: what the
 * composer does with a reply that is more than text (a photo, buttons, a
 * location), which cannot be dropped into the message box.
 */
export async function sendCannedReply(
  conversationId: string,
  id: string,
  actorUserId: string,
  contextWamid?: string | null
) {
  const row = await prisma.waCannedReply.findUnique({ where: { id } });
  if (!row) throw new AppError('Saved reply not found', 404, 'WA_CANNED_NOT_FOUND');
  return sendReplyContent(conversationId, cannedReplyContent(row), { actorUserId, contextWamid });
}
