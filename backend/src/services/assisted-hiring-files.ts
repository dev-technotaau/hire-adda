import crypto from 'crypto';
import path from 'path';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { scanFile } from '../utils/file-scan';
import { cleanLine } from '../utils/rich-text';
import { putBufferToR2, downloadFileFromR2, deleteFileFromR2 } from './storage.service';

/**
 * CVs on Assisted Hiring shortlists
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A profile's CV comes from one of four places, in this order: a file the
 * team uploaded for it, a resume in the off-platform CV library, the Hire
 * Adda candidate's own resume, or (older profiles) an https link the team
 * typed. The first three are streamed by the API after the request's own
 * access check: the R2 bucket is also served publicly, so no key or file
 * URL ever reaches the employer (r2_bucket_is_public).
 *
 * Uploads are PDF or Word, up to 10 MB; the type is read from the bytes and
 * the shared upload scanner runs over the file. On the way out a CV can be
 * stamped with the Hire Adda mark (resume watermark toolkit) and a footer
 * naming the company it was shared with, so a forwarded copy is traceable.
 */

export const CV_FOLDER = 'assisted-hiring-cvs/private';
export const CV_MAX_BYTES = 10 * 1024 * 1024;

const MIME_PDF = 'application/pdf';
const MIME_DOC = 'application/msword';
const MIME_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

interface CvType {
  mime: string;
  ext: string;
}

const startsWith = (buf: Buffer, bytes: number[]) => bytes.every((b, i) => buf[i] === b);

/** What the file really is, from its bytes (and, for Word, its name). */
function sniffCv(buf: Buffer, fileName: string): CvType | null {
  const ext = path.extname(fileName).toLowerCase();
  if (startsWith(buf, [0x25, 0x50, 0x44, 0x46, 0x2d])) return { mime: MIME_PDF, ext: '.pdf' };
  if (startsWith(buf, [0x50, 0x4b, 0x03, 0x04]) && ext === '.docx') {
    return { mime: MIME_DOCX, ext: '.docx' };
  }
  if (startsWith(buf, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]) && ext === '.doc') {
    return { mime: MIME_DOC, ext: '.doc' };
  }
  return null;
}

/** A file name safe to show and to send back in Content-Disposition. */
export function safeCvName(original: string, ext: string): string {
  const unsafe = '\\/:*?"<>|';
  const cleaned = Array.from(cleanLine(path.basename(original || 'cv'), 120))
    .map((ch) => (ch.charCodeAt(0) < 32 || unsafe.includes(ch) ? '_' : ch))
    .join('')
    .replace(/\.+$/, '');
  const stem = cleaned.replace(/\.[^.]+$/, '') || 'cv';
  return `${stem}${ext}`;
}

function cvError(message: string): AppError {
  const err = new AppError(message, 400, 'VALIDATION_ERROR') as AppError & { details?: unknown };
  err.details = [{ field: 'file', message, code: 'custom' }];
  return err;
}

export interface UploadedCv {
  originalname: string;
  size: number;
  buffer: Buffer;
}

/** Check and store an uploaded CV. Returns where it went. */
export async function storeCv(
  file: UploadedCv | undefined
): Promise<{ key: string; fileName: string; mimeType: string; size: number }> {
  if (!file) throw cvError('Choose a CV to upload');
  if (file.size > CV_MAX_BYTES) throw cvError('The CV must be 10 MB or smaller');
  const type = sniffCv(file.buffer, file.originalname);
  if (!type) throw cvError('Upload the CV as a PDF or Word (.docx, .doc) file');
  const fileName = safeCvName(file.originalname, type.ext);
  const scan = scanFile(file.buffer, fileName, type.mime, CV_MAX_BYTES);
  if (!scan.safe) throw cvError(`${fileName}: ${scan.reason || 'the file was rejected'}`);
  const key = `${CV_FOLDER}/${crypto.randomUUID()}${type.ext}`;
  try {
    await putBufferToR2(file.buffer, key, type.mime);
  } catch (err) {
    logger.error(`Assisted hiring CV upload failed: ${(err as Error).message}`);
    throw new AppError(
      "The CV couldn't be uploaded right now. Please try again.",
      503,
      'CV_STORAGE_UNAVAILABLE'
    );
  }
  return { key, fileName, mimeType: type.mime, size: file.buffer.length };
}

/** Remove a stored CV (replaced or its profile removed); never throws. */
export async function discardCv(key: string | null | undefined): Promise<void> {
  if (!key || !key.startsWith(`${CV_FOLDER}/`)) return;
  await deleteFileFromR2(key).catch((err: unknown) =>
    logger.warn('Assisted hiring CV not deleted', {
      key,
      err: err instanceof Error ? err.message : err,
    })
  );
}

interface ProfileCvSource {
  id: string;
  candidateName: string;
  candidateUserId: string | null;
  resumeKey: string | null;
  resumeFileName: string | null;
  resumeMimeType: string | null;
  offPlatformResumeId: string | null;
  resumeUrl: string | null;
}

const mimeFromName = (name: string) => {
  const ext = path.extname(name).toLowerCase();
  return ext === '.pdf'
    ? MIME_PDF
    : ext === '.docx'
      ? MIME_DOCX
      : ext === '.doc'
        ? MIME_DOC
        : 'application/octet-stream';
};

/** Where this profile's CV can come from, without fetching it. */
export async function cvSourceOf(
  profile: ProfileCvSource
): Promise<'UPLOAD' | 'LIBRARY' | 'CANDIDATE' | 'LINK' | null> {
  if (profile.resumeKey) return 'UPLOAD';
  if (profile.offPlatformResumeId) {
    const row = await prisma.offPlatformResume.findUnique({
      where: { id: profile.offPlatformResumeId },
      select: { id: true },
    });
    if (row) return 'LIBRARY';
  }
  if (profile.candidateUserId) {
    const cand = await prisma.candidateProfile.findUnique({
      where: { userId: profile.candidateUserId },
      select: { resume: true, generatedResumeUrl: true },
    });
    if (cand?.resume || cand?.generatedResumeUrl) return 'CANDIDATE';
  }
  if (profile.resumeUrl && /^https:\/\//i.test(profile.resumeUrl)) return 'LINK';
  return null;
}

/** The CV's bytes from wherever it lives (not for LINK sources). */
async function loadCv(
  profile: ProfileCvSource
): Promise<{ buffer: Buffer; fileName: string; mimeType: string } | null> {
  const stem = profile.candidateName.replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'Candidate';
  if (profile.resumeKey) {
    const buffer = await downloadFileFromR2(profile.resumeKey);
    const fileName = profile.resumeFileName || `${stem} CV.pdf`;
    return { buffer, fileName, mimeType: profile.resumeMimeType || mimeFromName(fileName) };
  }
  if (profile.offPlatformResumeId) {
    const row = await prisma.offPlatformResume.findUnique({
      where: { id: profile.offPlatformResumeId },
      select: { r2Key: true, url: true, originalName: true, mimeType: true },
    });
    if (row) {
      const { fetchResumeBuffer } = await import('./resume-watermark.service');
      const buffer = row.r2Key
        ? await downloadFileFromR2(row.r2Key)
        : await fetchResumeBuffer(row.url);
      return { buffer, fileName: row.originalName || `${stem} CV.pdf`, mimeType: row.mimeType };
    }
  }
  if (profile.candidateUserId) {
    const cand = await prisma.candidateProfile.findUnique({
      where: { userId: profile.candidateUserId },
      select: { resume: true, generatedResumeUrl: true },
    });
    const url = cand?.resume || cand?.generatedResumeUrl;
    if (url) {
      const { fetchResumeBuffer } = await import('./resume-watermark.service');
      const buffer = await fetchResumeBuffer(url);
      const ext = path.extname(new URL(url, 'https://x').pathname).toLowerCase() || '.pdf';
      const fileName = `${stem} CV${ext}`;
      return { buffer, fileName, mimeType: mimeFromName(fileName) };
    }
  }
  return null;
}

/** Plain ASCII for the PDF's standard font (which only covers WinAnsi). */
const ascii = (s: string) =>
  s
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** A small footer on every page: who it was shared with, and when. */
async function stampFooter(pdf: Buffer, text: string): Promise<Buffer> {
  const doc = await PDFDocument.load(pdf, { ignoreEncryption: true });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const size = 7.5;
  for (const page of doc.getPages()) {
    const { width } = page.getSize();
    const w = font.widthOfTextAtSize(text, size);
    page.drawText(text, {
      x: Math.max(12, (width - w) / 2),
      y: 10,
      size,
      font,
      color: rgb(0.42, 0.45, 0.5),
    });
  }
  return Buffer.from(await doc.save());
}

/**
 * The CV to hand out, watermarked when asked (PDF, or Word converted to
 * PDF). If stamping fails the original goes out rather than nothing: the
 * employer paid for the shortlist. Throws 404 when there's no file to send.
 */
export async function readProfileCv(
  profile: ProfileCvSource,
  opts: { watermark: boolean; sharedWith?: string | null; reference?: string | null }
): Promise<{ buffer: Buffer; fileName: string; mimeType: string }> {
  let file: { buffer: Buffer; fileName: string; mimeType: string } | null;
  try {
    file = await loadCv(profile);
  } catch (err) {
    logger.warn(`Assisted hiring CV read failed (${profile.id}): ${(err as Error).message}`);
    throw new AppError("The CV couldn't be loaded right now", 503, 'CV_UNAVAILABLE');
  }
  if (!file) throw new AppError('There is no CV file for this profile', 404, 'CV_NOT_FOUND');
  if (!opts.watermark) return file;
  if (![MIME_PDF, MIME_DOCX].includes(file.mimeType)) return file;
  try {
    const { watermarkResume } = await import('./resume-watermark.service');
    const marked = await watermarkResume(file.buffer, file.mimeType, file.fileName, {
      enabled: true,
    });
    let buffer = marked.buffer;
    const footer = ascii(
      [
        opts.sharedWith ? `Shared by Hire Adda with ${opts.sharedWith}` : 'Shared by Hire Adda',
        opts.reference ?? null,
        new Date().toISOString().slice(0, 10),
      ]
        .filter(Boolean)
        .join(' · ')
        .replace(/·/g, '-')
    );
    if (footer) buffer = await stampFooter(buffer, footer);
    return {
      buffer,
      fileName: file.fileName.replace(/\.[^.]+$/, '') + '.pdf',
      mimeType: MIME_PDF,
    };
  } catch (err) {
    logger.warn(`Assisted hiring CV watermark failed (${profile.id}): ${(err as Error).message}`);
    return file;
  }
}
