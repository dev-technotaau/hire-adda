import type { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/prisma';
import { r2Client } from '../config/r2';
import { AppError } from '../middleware/error';
import { SCAN_HEAD_BYTES, scanFile } from '../utils/file-scan';
import {
  MAX_MEDIA_BYTES,
  byteLabel,
  isAnimatedWebp,
  mediaKindForMime,
  metaLimitFor,
} from '../utils/wa-media-limits';
import { copyR2Object, putBufferToR2 } from '../services/storage.service';
import {
  autoMediaKeyFromId,
  newAutoMediaKey,
  streamAutoMedia,
} from '../services/whatsapp-auto-media.service';
import { listCannedReplies, sendCannedReply } from '../services/whatsapp-canned-reply.service';
import {
  listActiveFaqsForMenu,
  sendFaqAnswerTo,
  sendFaqMenuTo,
} from '../services/whatsapp-faq.service';
import { discardStagedUpload, resolveOutboundMedia } from './whatsapp-inbox.controller';

/**
 * Rich automatic replies (utils/wa-reply-content): the files they send, and the
 * composer's ways to send a saved reply or an FAQ by hand.
 */

/** The WAMID a send quotes, when the composer had the reply banner up. */
function quotedWamid(body: unknown): string | null {
  const v = (body as { contextWamid?: unknown } | null)?.contextWamid;
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

/**
 * Keep a file for an automatic reply: a photo for the welcome message, a PDF for
 * a saved reply, a video for a bot step. The same two transports and the same
 * checks as a file sent in a chat (multipart, or a key the browser staged in
 * R2; the security scan; Meta's limit for its kind), then copied into our
 * bucket where it waits, unowned, until the reply naming it is saved.
 *
 * Mounted under each editor's own path (/settings/media, /faqs/media,
 * /canned-replies/media, /keyword-rules/media, /bot-flows/media), so the
 * permission that edits those replies is the one that uploads for them.
 */
export const uploadAutoMedia = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  let stagedKey: string | null = null;
  try {
    if (!r2Client) {
      throw new AppError(
        'Files in automatic replies need R2 storage, which is not configured on this deployment',
        503,
        'WA_AUTO_MEDIA_UNAVAILABLE'
      );
    }
    const media = await resolveOutboundMedia(req);
    stagedKey = media.stagedKey;
    const { head, size, mime, filename } = media;
    const scan = scanFile(head.subarray(0, SCAN_HEAD_BYTES), filename, mime, MAX_MEDIA_BYTES, size);
    if (!scan.safe) {
      throw new AppError(scan.reason || 'File rejected by security scan', 400, 'WA_FILE_REJECTED');
    }
    const animated = mime === 'image/webp' && isAnimatedWebp(head);
    const kind = mediaKindForMime(mime, size, animated);
    const limit = metaLimitFor(kind, animated);
    if (size > limit) {
      throw new AppError(
        `${kind} files must be under ${byteLabel(limit)} (this one is ${byteLabel(size)})`,
        400,
        'WA_FILE_TOO_LARGE'
      );
    }
    const key = newAutoMediaKey(filename);
    if (media.buffer) {
      await putBufferToR2(media.buffer, key, mime);
    } else {
      // Staged: R2 copies it across, and the bytes never pass through here
      await copyR2Object(media.stagedKey as string, key);
    }
    const row = await prisma.waAutoMedia.create({
      data: { key, mime, filename, size, kind, createdBy: req.user?.id ?? null },
    });
    res.status(201).json({
      success: true,
      data: { key: row.key, mime: row.mime, filename: row.filename, size: row.size, kind },
    });
  } catch (e) {
    next(e);
  } finally {
    discardStagedUpload(stagedKey);
  }
};

/** One of our files, for an editor's preview (GET /auto-media/:id, the key's last part). */
export const getAutoMedia = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const key = autoMediaKeyFromId(String(req.params.id));
    if (!key) throw new AppError('File not found', 404, 'WA_AUTO_MEDIA_NOT_FOUND');
    await streamAutoMedia(key, res);
  } catch (e) {
    next(e);
  }
};

/** The saved replies, for the composer of a conversation (anyone who can read the inbox). */
export const listSavedRepliesForConversation = async (
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    res.json({ success: true, data: await listCannedReplies() });
  } catch (e) {
    next(e);
  }
};

/** The active FAQs, for the composer of a conversation. */
export const listFaqsForConversation = async (
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    res.json({ success: true, data: await listActiveFaqsForMenu() });
  } catch (e) {
    next(e);
  }
};

/** Send a saved reply as it is (a photo, buttons, a location: more than text). */
export const sendSavedReply = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const message = await sendCannedReply(
      String(req.params.id),
      String(req.params.replyId),
      req.user!.id,
      quotedWamid(req.body)
    );
    res.status(201).json({ success: true, data: message });
  } catch (e) {
    next(e);
  }
};

/** Send the FAQ menu into a chat by hand. */
export const sendFaqMenu = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const message = await sendFaqMenuTo(String(req.params.id), req.user!.id, quotedWamid(req.body));
    res.status(201).json({ success: true, data: message });
  } catch (e) {
    next(e);
  }
};

/** Send one FAQ's answer into a chat by hand. */
export const sendFaqAnswer = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const message = await sendFaqAnswerTo(
      String(req.params.id),
      String(req.params.faqId),
      req.user!.id,
      quotedWamid(req.body)
    );
    res.status(201).json({ success: true, data: message });
  } catch (e) {
    next(e);
  }
};
