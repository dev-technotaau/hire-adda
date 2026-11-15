import { randomUUID } from 'crypto';
import path from 'path';
import type { Request, Response, NextFunction } from 'express';
import type { WaScheduledMessageStatus } from '@prisma/client';
import {
  scheduleMessage,
  listScheduled,
  listAllScheduled,
  cancelScheduled,
  discardScheduledMedia,
  SCHEDULED_MEDIA_PREFIX,
  type HeldFile,
  type ScheduledCarouselCard,
  type ScheduledTemplateParamsInput,
} from '../services/whatsapp-scheduled-message.service';
// The multipart/staged-key duality is exactly the one an immediate media send
// already solves, so the resolver is shared rather than reimplemented — a second
// copy would be a second place for the staging-key guard to drift.
import {
  discardStagedUpload,
  resolveMediaSource,
  type MediaSource,
  type OutboundMedia,
} from './whatsapp-inbox.controller';
import { copyR2Object, putBufferToR2 } from '../services/storage.service';
import { r2Client } from '../config/r2';
import { scanFile } from '../utils/file-scan';
import {
  MAX_MEDIA_BYTES,
  byteLabel,
  mediaKindForMime,
  metaLimitFor,
} from '../utils/wa-media-limits';
import { AppError } from '../middleware/error';

/** The files multer took off the request, by field name (`upload.fields`). */
type UploadedFields = Record<string, Express.Multer.File[] | undefined>;

/** A file the browser staged in R2, as a scheduled template names it. */
interface StagedRef {
  r2Key: string;
  mime?: string;
  filename?: string;
}

/** A scheduled template's values as they arrive: its files are still staged refs. */
type IncomingTemplateParams = Omit<ScheduledTemplateParamsInput, 'carouselCards'> & {
  headerFile?: StagedRef;
  carouselCards?: Array<Omit<ScheduledCarouselCard, 'file'> & { file?: StagedRef }>;
};

/**
 * Check one file and copy it into OUR bucket, where it waits for the send.
 *
 * Archived now and uploaded to Meta at dispatch time; see the note on
 * SCHEDULED_MEDIA_PREFIX for why a Meta media id taken here would expire out
 * from under a long-dated send. Checked now rather than at dispatch: a file
 * Meta will refuse should be refused while the operator is still looking at
 * the screen, not silently at 9am tomorrow.
 */
async function archiveFile(media: OutboundMedia): Promise<HeldFile> {
  const { head, size, mime, filename } = media;
  const scan = scanFile(head, filename, mime, MAX_MEDIA_BYTES, size);
  if (!scan.safe) {
    throw new AppError(scan.reason || 'File rejected by security scan', 400, 'WA_FILE_REJECTED');
  }
  const mediaKind = mediaKindForMime(mime, size);
  const limit = metaLimitFor(mediaKind);
  if (size > limit) {
    throw new AppError(
      `${mediaKind} files must be under ${byteLabel(limit)} (this one is ${byteLabel(size)})`,
      400,
      'WA_FILE_TOO_LARGE'
    );
  }
  const ext = path
    .extname(filename)
    .replace(/[^A-Za-z0-9.]/g, '')
    .slice(0, 12);
  const key = `${SCHEDULED_MEDIA_PREFIX}${randomUUID()}${ext}`;
  if (media.buffer) {
    await putBufferToR2(media.buffer, key, mime);
  } else {
    // Staged: R2 copies it across, and the bytes (up to 100 MB) never pass
    // through this process. They used to be downloaded whole and uploaded back.
    await copyR2Object(media.stagedKey as string, key);
  }
  return { key, mime, filename };
}

function requireStorage(): void {
  if (!r2Client) {
    throw new AppError(
      'Scheduling a file needs R2 storage, which is not configured on this deployment',
      503,
      'WA_SCHEDULED_MEDIA_UNAVAILABLE'
    );
  }
}

export const schedule = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  // The browser's staging objects, deleted however this request ends: the
  // durable copies are what the dispatcher reads, and a refused file has no
  // further use
  const stagedKeys: string[] = [];
  // Our durable copies, deleted again if the row is never written
  const archived: string[] = [];
  const files = (req.files ?? {}) as UploadedFields;
  const hold = async (src: MediaSource): Promise<HeldFile> => {
    requireStorage();
    const media = await resolveMediaSource(src);
    if (media.stagedKey) stagedKeys.push(media.stagedKey);
    const held = await archiveFile(media);
    archived.push(held.key);
    return held;
  };
  try {
    const kind = String(req.body.kind ?? 'text');

    // An attachment: the request's `file` part, or the key it staged
    let staged: { mediaKey: string; mediaMime: string; mediaFilename: string } | null = null;
    if (kind === 'media') {
      const held = await hold({
        file: files.file?.[0],
        r2Key: typeof req.body.r2Key === 'string' ? req.body.r2Key : undefined,
        mime: typeof req.body.mime === 'string' ? req.body.mime : undefined,
        filename: typeof req.body.filename === 'string' ? req.body.filename : undefined,
      });
      staged = { mediaKey: held.key, mediaMime: held.mime, mediaFilename: held.filename };
    }

    // A template: its header file and each carousel card's file, each a
    // multipart part (`headerFile`, `cardFile<n>`) or a key the browser staged.
    // One at a time, so a refusal never races a copy still in flight.
    let templateParams: ScheduledTemplateParamsInput | undefined;
    let headerFile: HeldFile | undefined;
    if (kind === 'template') {
      const raw = (req.body.templateParams ?? {}) as IncomingTemplateParams;
      const { headerFile: stagedHeader, carouselCards, ...rest } = raw;
      const headerPart = files.headerFile?.[0];
      if (headerPart || stagedHeader) {
        headerFile = await hold({ file: headerPart, ...(stagedHeader ?? {}) });
      }
      let cards: ScheduledCarouselCard[] | undefined;
      if (carouselCards) {
        cards = [];
        for (const [i, card] of carouselCards.entries()) {
          const { file: stagedCard, ...cardRest } = card;
          const part = files[`cardFile${i}`]?.[0];
          cards.push(
            part || stagedCard
              ? { ...cardRest, file: await hold({ file: part, ...(stagedCard ?? {}) }) }
              : cardRest
          );
        }
      }
      templateParams = { ...rest, ...(cards ? { carouselCards: cards } : {}) };
    }

    const data = await scheduleMessage({
      ...req.body,
      ...(staged ?? {}),
      templateParams,
      headerFile,
      kind: kind as 'text' | 'template' | 'media',
      conversationId: String(req.params.id),
      sendAt: new Date(req.body.sendAt),
      createdBy: req.user!.id,
    });
    res.status(201).json({ success: true, data });
  } catch (e) {
    // The row is what makes the objects reachable. A refusal after an upload (a
    // closed 24h window, a bad sendAt, a template still missing a value, a later
    // card's file refused) would otherwise leave the customer's files in a
    // bucket nothing ever looks at again.
    await Promise.all(archived.map((k) => discardScheduledMedia(k)));
    next(e);
  } finally {
    for (const key of stagedKeys) discardStagedUpload(key);
  }
};

export const list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    res.json({ success: true, data: await listScheduled(String(req.params.id)) });
  } catch (e) {
    next(e);
  }
};

/**
 * `GET /whatsapp/scheduled` — every scheduled message, across conversations.
 *
 * The conversation-scoped list above only ever answered "what is pending on THIS
 * thread"; nothing answered "what is about to go out at all".
 */
export const listAll = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { status, from, to, page, limit } = req.query;
    const data = await listAllScheduled({
      status: (status as WaScheduledMessageStatus) || undefined,
      from: from ? new Date(String(from)) : undefined,
      to: to ? new Date(String(to)) : undefined,
      page: page ? parseInt(page as string, 10) : undefined,
      limit: limit ? parseInt(limit as string, 10) : undefined,
    });
    res.json({ success: true, data });
  } catch (e) {
    next(e);
  }
};

export const cancel = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    // Scoped to the conversation in the URL: a msgId from another thread 404s
    // rather than being cancelled under this conversation's audit entry.
    const data = await cancelScheduled(String(req.params.msgId), String(req.params.id));
    res.json({ success: true, data });
  } catch (e) {
    next(e);
  }
};
