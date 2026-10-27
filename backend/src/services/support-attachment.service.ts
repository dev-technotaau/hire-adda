import crypto from 'crypto';
import path from 'path';
import sharp from 'sharp';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { scanFile } from '../utils/file-scan';
import { cleanLine } from '../utils/rich-text';
import { putBufferToR2, downloadFileFromR2, deleteFileFromR2 } from './storage.service';

/**
 * Files sent with help desk tickets and replies
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Screenshots, PDFs, logs, short screen recordings. The type is read from
 * the file's own bytes (the browser's claim is ignored), the result must be
 * on the list below, and the shared upload scanner (utils/file-scan) runs
 * over it. JPEG, PNG and WebP are re-encoded, which drops EXIF metadata
 * (a phone photo carries its GPS position).
 *
 * The R2 bucket is also served publicly, so these keys are never sent to a
 * client: the API streams the bytes after the ticket's own access check
 * (r2_bucket_is_public). Request bodies stop at 20 MB on the way in
 * (frontend ingress, internal nginx), hence the totals below.
 */

export const ATTACHMENT_FOLDER = 'support-attachments/private';

export interface AttachmentLimits {
  maxFiles: number;
  maxFileBytes: number;
  maxTotalBytes: number;
}

export const ATTACHMENT_LIMITS: AttachmentLimits = {
  maxFiles: 5,
  maxFileBytes: 10 * 1024 * 1024,
  maxTotalBytes: 18 * 1024 * 1024,
};

/** Guests send from a public form: fewer and smaller files, no video. */
export const GUEST_ATTACHMENT_LIMITS: AttachmentLimits = {
  maxFiles: 3,
  maxFileBytes: 5 * 1024 * 1024,
  maxTotalBytes: 12 * 1024 * 1024,
};

interface KnownType {
  mime: string;
  ext: string;
  image?: boolean;
  video?: boolean;
}

const TYPES: Record<string, KnownType> = {
  png: { mime: 'image/png', ext: '.png', image: true },
  jpeg: { mime: 'image/jpeg', ext: '.jpg', image: true },
  webp: { mime: 'image/webp', ext: '.webp', image: true },
  gif: { mime: 'image/gif', ext: '.gif', image: true },
  pdf: { mime: 'application/pdf', ext: '.pdf' },
  txt: { mime: 'text/plain', ext: '.txt' },
  csv: { mime: 'text/csv', ext: '.csv' },
  docx: {
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ext: '.docx',
  },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: '.xlsx' },
  doc: { mime: 'application/msword', ext: '.doc' },
  xls: { mime: 'application/vnd.ms-excel', ext: '.xls' },
  mp4: { mime: 'video/mp4', ext: '.mp4', video: true },
  webm: { mime: 'video/webm', ext: '.webm', video: true },
};

/** MIME types the upload control accepts (the bytes decide in the end). */
export const ACCEPTED_MIME_TYPES = Object.values(TYPES).map((t) => t.mime);

const startsWith = (buf: Buffer, bytes: number[], offset = 0) =>
  bytes.every((b, i) => buf[offset + i] === b);

/** Looks like text: no NUL bytes and mostly printable in the first 8 KB. */
function looksLikeText(buf: Buffer): boolean {
  const sample = buf.subarray(0, Math.min(buf.length, 8192));
  let control = 0;
  for (const b of sample) {
    if (b === 0) return false;
    if (b < 9 || (b > 13 && b < 32)) control++;
  }
  return control / Math.max(sample.length, 1) < 0.02;
}

/** What the file really is, from its bytes and (for text and Office) its name. */
function sniff(buf: Buffer, fileName: string): KnownType | null {
  const ext = path.extname(fileName).toLowerCase();
  if (startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return TYPES.png;
  if (startsWith(buf, [0xff, 0xd8, 0xff])) return TYPES.jpeg;
  if (startsWith(buf, [0x47, 0x49, 0x46, 0x38])) return TYPES.gif;
  if (startsWith(buf, [0x52, 0x49, 0x46, 0x46]) && buf.subarray(8, 12).toString() === 'WEBP') {
    return TYPES.webp;
  }
  if (startsWith(buf, [0x25, 0x50, 0x44, 0x46, 0x2d])) return TYPES.pdf;
  if (buf.subarray(4, 8).toString() === 'ftyp') return TYPES.mp4;
  if (startsWith(buf, [0x1a, 0x45, 0xdf, 0xa3])) return TYPES.webm;
  if (startsWith(buf, [0x50, 0x4b, 0x03, 0x04])) {
    // Office Open XML is a zip: trust the name only between the two we accept
    if (ext === '.docx') return TYPES.docx;
    if (ext === '.xlsx') return TYPES.xlsx;
    return null;
  }
  if (startsWith(buf, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    if (ext === '.doc') return TYPES.doc;
    if (ext === '.xls') return TYPES.xls;
    return null;
  }
  if (looksLikeText(buf)) return ext === '.csv' ? TYPES.csv : TYPES.txt;
  return null;
}

/** A file name safe to show and to send back in Content-Disposition. */
function safeFileName(original: string, type: KnownType): string {
  const unsafe = '\\/:*?"<>|';
  const base = Array.from(cleanLine(path.basename(original || 'attachment'), 120))
    .map((ch) => (ch.charCodeAt(0) < 32 || unsafe.includes(ch) ? '_' : ch))
    .join('')
    .replace(/\.+$/, '');
  const stem = base.replace(/\.[^.]+$/, '') || 'attachment';
  return `${stem}${type.ext}`;
}

export interface UploadedFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export interface PreparedAttachment {
  fileName: string;
  mimeType: string;
  size: number;
  sha256: string;
  storageKey: string;
  kind: 'SCREENSHOT' | 'FILE';
}

function attachmentError(message: string): AppError {
  const err = new AppError(message, 400, 'VALIDATION_ERROR') as AppError & { details?: unknown };
  err.details = [{ field: 'attachments', message, code: 'custom' }];
  return err;
}

const mb = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`;

async function reencode(buf: Buffer, type: KnownType): Promise<Buffer> {
  const img = sharp(buf, { failOn: 'error', limitInputPixels: 80_000_000 }).rotate();
  if (type === TYPES.jpeg) return img.jpeg({ quality: 90, mozjpeg: true }).toBuffer();
  if (type === TYPES.png) return img.png({ compressionLevel: 9 }).toBuffer();
  return img.webp({ quality: 90 }).toBuffer();
}

/**
 * Check, clean and store the files of one message. Nothing is stored unless
 * every file passes. `kinds` marks screenshots (captured or pasted) apart
 * from other files, in upload order.
 */
export async function storeAttachments(
  files: UploadedFile[] | undefined,
  opts: { limits: AttachmentLimits; kinds?: string[]; allowVideo?: boolean }
): Promise<PreparedAttachment[]> {
  const list = files ?? [];
  if (list.length === 0) return [];
  const { limits } = opts;
  if (list.length > limits.maxFiles) {
    throw attachmentError(`Attach up to ${limits.maxFiles} files`);
  }
  const total = list.reduce((sum, f) => sum + f.size, 0);
  if (total > limits.maxTotalBytes) {
    throw attachmentError(`Attachments can be ${mb(limits.maxTotalBytes)} in total`);
  }

  const prepared: Array<PreparedAttachment & { buffer: Buffer }> = [];
  for (const [i, file] of list.entries()) {
    if (file.size > limits.maxFileBytes) {
      throw attachmentError(
        `${cleanLine(file.originalname, 80)} is over ${mb(limits.maxFileBytes)}`
      );
    }
    const type = sniff(file.buffer, file.originalname);
    if (!type || (type.video && !opts.allowVideo)) {
      throw attachmentError(
        `${cleanLine(file.originalname, 80)} isn't a supported file. Send images, PDFs, text, Word or Excel files${opts.allowVideo ? ' or short MP4/WebM videos' : ''}.`
      );
    }
    let buffer = file.buffer;
    if (type === TYPES.jpeg || type === TYPES.png || type === TYPES.webp) {
      try {
        buffer = await reencode(buffer, type);
      } catch {
        throw attachmentError(`${cleanLine(file.originalname, 80)} couldn't be read as an image`);
      }
    }
    const fileName = safeFileName(file.originalname, type);
    const scan = scanFile(buffer, fileName, type.mime, limits.maxFileBytes);
    if (!scan.safe) {
      throw attachmentError(`${fileName}: ${scan.reason || 'the file was rejected'}`);
    }
    const kind = opts.kinds?.[i] === 'SCREENSHOT' && type.image ? 'SCREENSHOT' : 'FILE';
    prepared.push({
      fileName,
      mimeType: type.mime,
      size: buffer.length,
      sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
      storageKey: `${ATTACHMENT_FOLDER}/${crypto.randomUUID()}${type.ext}`,
      kind,
      buffer,
    });
  }

  const stored: string[] = [];
  try {
    for (const p of prepared) {
      await putBufferToR2(p.buffer, p.storageKey, p.mimeType);
      stored.push(p.storageKey);
    }
  } catch (err) {
    await Promise.all(stored.map((key) => deleteFileFromR2(key).catch(() => {})));
    logger.error(`Support attachment upload failed: ${(err as Error).message}`);
    throw new AppError(
      "Your files couldn't be uploaded right now. Please try again, or send the message without them.",
      503,
      'ATTACHMENT_STORAGE_UNAVAILABLE'
    );
  }
  return prepared.map(({ buffer: _b, ...rest }) => rest);
}

/** Remove stored files when the message they belonged to couldn't be saved. */
export async function discardAttachments(items: PreparedAttachment[]): Promise<void> {
  await Promise.all(items.map((a) => deleteFileFromR2(a.storageKey).catch(() => {})));
}

/** Rows for TicketAttachment.createMany. */
export function attachmentRows(
  items: PreparedAttachment[],
  ctx: {
    ticketId: string;
    messageId: string | null;
    uploaderType: 'USER' | 'GUEST' | 'ADMIN' | 'EMAIL';
    uploadedById: string | null;
    isInternal: boolean;
  }
) {
  return items.map((a) => ({
    ticketId: ctx.ticketId,
    messageId: ctx.messageId,
    uploaderType: ctx.uploaderType,
    uploadedById: ctx.uploadedById,
    kind: a.kind,
    fileName: a.fileName,
    mimeType: a.mimeType,
    size: a.size,
    sha256: a.sha256,
    storageKey: a.storageKey,
    isInternal: ctx.isInternal,
  }));
}

/** What clients see of an attachment: never the storage key. */
export function publicAttachment(a: {
  id: string;
  messageId: string | null;
  kind: string;
  fileName: string;
  mimeType: string;
  size: number;
  isInternal: boolean;
  createdAt: Date;
}) {
  return {
    id: a.id,
    messageId: a.messageId,
    kind: a.kind,
    fileName: a.fileName,
    mimeType: a.mimeType,
    size: a.size,
    isInternal: a.isInternal,
    isImage: a.mimeType.startsWith('image/'),
    createdAt: a.createdAt,
  };
}

/**
 * The bytes of one attachment, or a small preview of an image. The caller
 * has already checked access to the ticket; internal-note files need staff.
 */
export async function readAttachment(
  ticketId: string,
  attachmentId: string,
  opts: { staff: boolean; thumbnail?: boolean }
): Promise<{ buffer: Buffer; fileName: string; mimeType: string }> {
  const row = await prisma.ticketAttachment.findFirst({
    where: { id: attachmentId, ticketId },
    select: { storageKey: true, fileName: true, mimeType: true, isInternal: true },
  });
  if (!row || (row.isInternal && !opts.staff)) {
    throw new AppError('Attachment not found', 404, 'ATTACHMENT_NOT_FOUND');
  }
  let buffer: Buffer;
  try {
    buffer = await downloadFileFromR2(row.storageKey);
  } catch (err) {
    logger.warn(`Support attachment read failed (${attachmentId}): ${(err as Error).message}`);
    throw new AppError("The file couldn't be loaded right now", 503, 'ATTACHMENT_UNAVAILABLE');
  }
  if (opts.thumbnail && row.mimeType.startsWith('image/') && row.mimeType !== 'image/gif') {
    try {
      const thumb = await sharp(buffer)
        .resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer();
      return {
        buffer: thumb,
        fileName: row.fileName.replace(/\.[^.]+$/, '.webp'),
        mimeType: 'image/webp',
      };
    } catch {
      /* fall back to the original */
    }
  }
  return { buffer, fileName: row.fileName, mimeType: row.mimeType };
}
