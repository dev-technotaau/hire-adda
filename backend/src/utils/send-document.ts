import type { Response } from 'express';

/**
 * Send a stored document as the response body, for the browser to show.
 *
 * Used instead of a signed R2 link for private documents (verification
 * evidence, company claim documents): the bucket is also served publicly at
 * R2_PUBLIC_URL and a presigned URL carries the object key, so whoever held
 * one could rebuild a permanent public address. The type is the one the
 * upload was checked against (file-scan matches it to the magic bytes).
 */
export function sendDocument(
  res: Response,
  file: { buffer: Buffer; fileName: string; mimeType: string },
  /** inline: shown in the browser's viewer; attachment: saved (an API client's download) */
  disposition: 'inline' | 'attachment' = 'inline'
): void {
  // Header values must be ASCII; the real name rides in filename* (RFC 5987)
  const ascii = file.fileName.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '');
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Content-Length', String(file.buffer.length));
  res.setHeader(
    'Content-Disposition',
    `${disposition}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`
  );
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.status(200).end(file.buffer);
}
