import type { Response } from 'express';
import { pipeline } from 'stream/promises';
import { AppError } from '../middleware/error';
import { getObjectStream, StorageFileMissingError } from '../services/storage.service';

/*
 * Stored files sent by the API itself (docs/r2-storage/PLAN.md §2.5): a
 * private file never reaches a browser as a storage link. The website asks
 * for these through its own proxy, so a file is served from hireadda.in's
 * origin, and the rules below keep an uploaded file from ever acting as a
 * page there:
 * - only PDFs, raster images, plain text and MP4/WebM video may be shown in
 *   place; any other type (HTML, SVG, Office files, archives) is always a
 *   download;
 * - nosniff, so a browser never guesses a type the file wasn't sent as;
 * - a sandboxing policy (no script, no requests), except on a PDF shown in
 *   place, because a sandbox stops the browser's own PDF viewer (that keeps
 *   the API's usual policy);
 * - never cached anywhere.
 */

/** Types a browser may show in place. Everything else downloads. */
const SHOWN_IN_PLACE = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
  'text/plain',
  // Support tickets take screen recordings; a video can't run script
  'video/mp4',
  'video/webm',
]);

/** The policy a file is sent with: no script, no requests, no forms, no plugins. */
const FILE_POLICY = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

export type Disposition = 'inline' | 'attachment';

/** The headers every stored file is sent with. */
export function setFileHeaders(
  res: Response,
  file: { fileName: string; mimeType: string },
  disposition: Disposition
): void {
  const type = file.mimeType.split(';')[0].trim().toLowerCase();
  const inline = disposition === 'inline' && SHOWN_IN_PLACE.has(type);
  // Header values must be ASCII; the real name rides in filename* (RFC 5987)
  const ascii = file.fileName.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '');
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader(
    'Content-Disposition',
    `${inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`
  );
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // A PDF shown in place keeps the API's own policy, which has no sandbox
  if (!(inline && type === 'application/pdf')) {
    res.setHeader('Content-Security-Policy', FILE_POLICY);
  }
}

/**
 * Send a stored document as the response body, for the browser to show.
 *
 * Used instead of a signed R2 link for private documents (verification
 * evidence, company claim documents): a signed link carries the object key,
 * and the file reaches whoever holds the link. The type is the one the
 * upload was checked against (file-scan matches it to the magic bytes).
 */
export function sendDocument(
  res: Response,
  file: { buffer: Buffer; fileName: string; mimeType: string },
  /** inline: shown in the browser's viewer (PDFs, images, text only); attachment: saved */
  disposition: Disposition = 'inline'
): void {
  setFileHeaders(res, file, disposition);
  res.setHeader('Content-Length', String(file.buffer.length));
  res.status(200).end(file.buffer);
}

/**
 * Stream a stored file by its key, without holding it in memory, with the
 * same headers as sendDocument. A file that is no longer in storage answers
 * 404. Served whole: documents are small, and a sealed one can't be read in
 * part (media keeps its own range streaming).
 */
export async function sendStoredFile(
  res: Response,
  file: { key: string; fileName: string; mimeType?: string | null },
  disposition: Disposition = 'inline'
): Promise<void> {
  let object: Awaited<ReturnType<typeof getObjectStream>>;
  try {
    object = await getObjectStream(file.key);
  } catch (error) {
    if (error instanceof StorageFileMissingError) {
      throw new AppError('This file is no longer available.', 404, 'FILE_MISSING');
    }
    throw error;
  }
  // The storage stream holds a connection until it is read or let go
  const letGo = () => (object.body as { destroy?: () => void }).destroy?.();
  // Answered meanwhile (the 30-second request timeout): nothing left to send
  if (res.headersSent) {
    letGo();
    return;
  }
  try {
    setFileHeaders(
      res,
      {
        fileName: file.fileName,
        mimeType: file.mimeType || object.contentType || 'application/octet-stream',
      },
      disposition
    );
    if (object.contentLength != null) {
      res.setHeader('Content-Length', String(object.contentLength));
    }
    res.status(200);
  } catch (error) {
    letGo();
    throw error;
  }
  try {
    await pipeline(object.body, res);
  } catch (error) {
    // Once bytes are on the wire there is no error page to send: end it, and
    // a client that went away is not an error at all
    if (!res.headersSent) throw error;
    res.destroy();
  }
}
