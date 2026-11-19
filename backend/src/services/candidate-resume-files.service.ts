/**
 * A candidate's resume files, for staff (9 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every resume a candidate has on Hire Adda, listed on their page in the
 * console (Users → a candidate → Resumes), each one viewable in the browser
 * and downloadable:
 * - the profile resume (what employers and applications get), uploaded or a
 *   generated one the candidate chose;
 * - other resumes they keep on their profile;
 * - the last resume generated with the resume builder (and its template).
 *
 * The files are read through the server (never handed out as storage links:
 * the bucket serves any key it is asked for), with
 * `users.candidates.profile.resume`. Each view or download is a staff read in
 * the audit trail (audit/reads.ts: ADMIN_FILE_DOWNLOADED). A Word file is
 * shown as a PDF when viewed, and downloaded as it is.
 */
import crypto from 'crypto';
import path from 'path';
import { Role } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError, NotFoundError } from '../exceptions';
import { RESUME_TEMPLATES } from '../config/resume-templates';
import { convertDocxToPdf, fetchResumeBuffer } from './resume-watermark.service';
import { StorageFileMissingError } from './storage.service';
import { candidateResumeActivity, lastGeneratedTemplate } from './resume-insights.service';

export type ResumeFileKind = 'profile' | 'additional' | 'generated';

export interface CandidateResumeFile {
  /** Stable for the same file (a hash of where it is kept) */
  id: string;
  kind: ResumeFileKind;
  name: string;
  mimeType: string;
  size: number | null;
  addedAt: string | null;
  /** The resume employers and applications get */
  isProfileResume: boolean;
  /** Made with the resume builder */
  generated: boolean;
  /** For a generated resume: the template it was made in (when known) */
  template: string | null;
  /** Opens in the browser: a PDF, or a Word file shown as one */
  viewable: boolean;
}

const MIME = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
} as const;

const fileId = (url: string) => crypto.createHash('sha256').update(url).digest('hex').slice(0, 16);

function mimeOf(name: string | null | undefined, stored: string | null | undefined): string {
  if (stored) return stored;
  const ext = path
    .extname(name ?? '')
    .toLowerCase()
    .replace('.', '');
  return ext === 'docx' ? MIME.docx : ext === 'doc' ? MIME.doc : MIME.pdf;
}

const viewable = (mime: string) => mime === MIME.pdf || mime === MIME.docx;

const templateName = (id: string | null) =>
  id ? (RESUME_TEMPLATES.find((t) => t.id === id)?.name ?? id) : null;

type FileWithUrl = CandidateResumeFile & { url: string };

/** The candidate's files, the profile resume first. */
async function filesOf(userId: string): Promise<{ files: FileWithUrl[]; name: string }> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      role: true,
      firstName: true,
      lastName: true,
      candidateProfile: {
        select: {
          resume: true,
          resumeOriginalName: true,
          resumeMimeType: true,
          resumeSize: true,
          resumeUploadedAt: true,
          additionalResumes: true,
          generatedResumeUrl: true,
          generatedResumeAt: true,
        },
      },
    },
  });
  if (!user || user.role !== Role.CANDIDATE) throw new NotFoundError('Candidate not found');
  const name = [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || 'candidate';
  const p = user.candidateProfile;
  if (!p) return { files: [], name };

  const template = p.generatedResumeUrl ? templateName(await lastGeneratedTemplate(userId)) : null;
  const files: FileWithUrl[] = [];
  const seen = new Set<string>();
  const add = (f: Omit<FileWithUrl, 'id' | 'viewable'>) => {
    if (seen.has(f.url)) return;
    seen.add(f.url);
    files.push({ ...f, id: fileId(f.url), viewable: viewable(f.mimeType) });
  };

  if (p.resume) {
    const isGenerated = p.resume === p.generatedResumeUrl;
    add({
      url: p.resume,
      kind: 'profile',
      name: p.resumeOriginalName || 'Resume',
      mimeType: mimeOf(p.resumeOriginalName, p.resumeMimeType),
      size: p.resumeSize ?? null,
      addedAt: p.resumeUploadedAt?.toISOString() ?? null,
      isProfileResume: true,
      generated: isGenerated,
      template: isGenerated ? template : null,
    });
  }

  const extra = Array.isArray(p.additionalResumes) ? p.additionalResumes : [];
  for (const raw of extra) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const e = raw as Record<string, unknown>;
    const url = typeof e.url === 'string' ? e.url : null;
    if (!url) continue;
    const fileName =
      (typeof e.originalName === 'string' && e.originalName) ||
      (typeof e.name === 'string' && e.name) ||
      'Resume';
    add({
      url,
      kind: 'additional',
      name: fileName,
      mimeType: mimeOf(fileName, null),
      size: null,
      addedAt: typeof e.uploadedAt === 'string' ? e.uploadedAt : null,
      isProfileResume: false,
      generated: url === p.generatedResumeUrl,
      template: url === p.generatedResumeUrl ? template : null,
    });
  }

  if (p.generatedResumeUrl) {
    add({
      url: p.generatedResumeUrl,
      kind: 'generated',
      name: `Generated resume${template ? ` (${template})` : ''}.pdf`,
      mimeType: MIME.pdf,
      size: null,
      addedAt: p.generatedResumeAt?.toISOString() ?? null,
      isProfileResume: false,
      generated: true,
      template,
    });
  }
  return { files, name };
}

/** The candidate's resume files and what they did with the resume tools. */
export async function listCandidateResumes(userId: string) {
  const { files } = await filesOf(userId);
  const activity = await candidateResumeActivity(userId);
  return { files: files.map(({ url: _url, ...f }) => f), activity };
}

/** A name a download can carry (letters in any script kept). */
const safeName = (s: string) =>
  Array.from(s, (ch) => (ch.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(ch) ? ' ' : ch))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'resume';

/**
 * Why a stored resume couldn't be read, as the console says it: a file no
 * longer in storage is a 404 (deleted when it was replaced, before 19 Nov
 * 2026: resume-file-retention.ts), storage failing a 502. The cause is logged
 * either way; it used to be dropped.
 */
function unreadableResume(
  err: unknown,
  where: Record<string, string>,
  message: { missing: string; failed: string }
): AppError {
  if (err instanceof StorageFileMissingError) {
    logger.warn('A resume file is missing from storage', where);
    return new AppError(message.missing, 404, 'RESUME_FILE_MISSING');
  }
  logger.warn('A resume file could not be read from storage', {
    ...where,
    err: err instanceof Error ? err.message : String(err),
  });
  return new AppError(message.failed, 502, 'RESUME_FETCH_FAILED');
}

/**
 * One file, read through the server. `asPdf`: a Word file converted to a PDF,
 * to view it in the browser (a PDF is sent as it is).
 */
export async function readCandidateResume(
  userId: string,
  id: string,
  opts: { asPdf?: boolean } = {}
): Promise<{ buffer: Buffer; mimeType: string; filename: string }> {
  const { files, name } = await filesOf(userId);
  const file = files.find((f) => f.id === id);
  if (!file) throw new NotFoundError('That resume is no longer on the profile');

  let buffer: Buffer;
  try {
    buffer = await fetchResumeBuffer(file.url);
  } catch (err) {
    throw unreadableResume(
      err,
      { userId, fileId: id, kind: file.kind },
      {
        missing: 'This resume file is no longer in storage: the candidate may have replaced it.',
        failed: 'The resume file could not be read from storage.',
      }
    );
  }

  const base = safeName(`${name} - ${file.name.replace(/\.(pdf|docx?)$/i, '')}`);
  if (opts.asPdf && file.mimeType === MIME.docx) {
    return { buffer: await convertDocxToPdf(buffer), mimeType: MIME.pdf, filename: `${base}.pdf` };
  }
  const ext = file.mimeType === MIME.docx ? 'docx' : file.mimeType === MIME.doc ? 'doc' : 'pdf';
  return { buffer, mimeType: file.mimeType, filename: `${base}.${ext}` };
}

/** What a file is, from its first bytes (a stored link doesn't say). */
function sniffMime(buffer: Buffer): string {
  if (buffer.subarray(0, 4).toString('latin1') === '%PDF') return MIME.pdf;
  // A .docx is a ZIP container; an old .doc is an OLE compound file
  if (buffer[0] === 0x50 && buffer[1] === 0x4b) return MIME.docx;
  if (buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0) {
    return MIME.doc;
  }
  return MIME.pdf;
}

/**
 * The resume sent with an application, kept as it was when they applied
 * (it can differ from the candidate's profile resume today). `asPdf`: a Word
 * file converted, to view it in the browser.
 */
export async function readApplicationResume(
  applicationId: string,
  opts: { asPdf?: boolean } = {}
): Promise<{ buffer: Buffer; mimeType: string; filename: string }> {
  const app = await prisma.jobApplication.findUnique({
    where: { id: applicationId },
    select: {
      resumeSnapshot: true,
      job: { select: { title: true } },
      candidate: { select: { user: { select: { firstName: true, lastName: true } } } },
    },
  });
  if (!app) throw new NotFoundError('Application not found');
  if (!app.resumeSnapshot) throw new NotFoundError('No resume came with this application');

  let buffer: Buffer;
  try {
    buffer = await fetchResumeBuffer(app.resumeSnapshot);
  } catch (err) {
    throw unreadableResume(
      err,
      { applicationId },
      {
        missing: 'The resume sent with this application is no longer in storage.',
        failed: 'The resume sent with this application could not be read from storage.',
      }
    );
  }
  const mimeType = sniffMime(buffer);
  const who =
    [app.candidate.user.firstName, app.candidate.user.lastName].filter(Boolean).join(' ').trim() ||
    'candidate';
  const base = safeName(`${who} - ${app.job.title}`);
  if (opts.asPdf && mimeType === MIME.docx) {
    return { buffer: await convertDocxToPdf(buffer), mimeType: MIME.pdf, filename: `${base}.pdf` };
  }
  const ext = mimeType === MIME.docx ? 'docx' : mimeType === MIME.doc ? 'doc' : 'pdf';
  return { buffer, mimeType, filename: `${base}.${ext}` };
}
