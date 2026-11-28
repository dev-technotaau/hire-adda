/**
 * When a candidate's resume file may be deleted (19 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A job application keeps the resume it was sent with, but only as the file's
 * address (`JobApplication.resumeSnapshot`), not a copy. So a file the profile
 * no longer holds (replaced by an upload, by the generated resume, by a newer
 * generated one, or removed) is deleted only once nothing points at it: none of
 * the candidate's applications, and nothing left on their profile.
 *
 * On 18 Nov 2026 a regenerated resume deleted the file that the candidate's
 * profile resume and both their applications still pointed at: staff got a
 * 502, and employers a link to nothing.
 *
 * Since 26 Nov 2026 each resume version keeps its own PDF
 * (`ResumeDesign.generatedUrl`); a file one of them holds stays too.
 */
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { deleteFileFromR2, extractR2KeyFromUrl } from './storage.service';

/**
 * What a new PDF of a version changes on the profile: the generated resume
 * (the latest PDF of any version), and the profile resume when it was this
 * version's earlier PDF (`previous`), so it follows that version and never
 * points at a file about to go. A PDF of another version leaves the profile
 * resume alone: before 26 Nov 2026 any PDF became the profile resume when the
 * profile resume was the generated one.
 */
export function regeneratedProfileData(
  profile: { resume: string | null },
  url: string,
  at: Date,
  previous: string | null
): {
  generatedResumeUrl: string;
  generatedResumeAt: Date;
  resume?: string;
  resumeUploadedAt?: Date;
} {
  const follows = Boolean(previous) && profile.resume === previous;
  return {
    generatedResumeUrl: url,
    generatedResumeAt: at,
    ...(follows ? { resume: url, resumeUploadedAt: at } : {}),
  };
}

/**
 * The PDF a version had before its new one: its own, or for a version that
 * never had one, the generated resume no version holds (made before versions
 * kept their PDFs), which it takes over. Null without a version.
 */
export async function previousPdfOf(
  userId: string,
  designId: string | null,
  latest: string | null
): Promise<string | null> {
  if (!designId) return latest;
  const held = await prisma.resumeDesign.findMany({
    where: { userId, generatedUrl: { not: null } },
    select: { id: true, generatedUrl: true },
  });
  const own = held.find((d) => d.id === designId)?.generatedUrl;
  if (own) return own;
  return latest && !held.some((d) => d.generatedUrl === latest) ? latest : null;
}

/** The newest PDF a version holds, other than `except` (what "the generated resume" moves to) */
export async function newestVersionPdf(
  userId: string,
  except: string
): Promise<{ url: string; at: Date | null } | null> {
  const row = await prisma.resumeDesign.findFirst({
    where: { userId, generatedUrl: { not: null }, NOT: { generatedUrl: except } },
    orderBy: { lastGeneratedAt: { sort: 'desc', nulls: 'last' } },
    select: { generatedUrl: true, lastGeneratedAt: true },
  });
  return row?.generatedUrl ? { url: row.generatedUrl, at: row.lastGeneratedAt } : null;
}

/**
 * Delete a resume file the candidate's profile has let go of, unless something
 * still points at it: one of their applications (it was sent with them), their
 * profile (as its resume, generated resume or one of its other resumes), or
 * one of their resume versions (its PDF). Called after the profile is updated.
 * Never throws: a file that stays is only stored for longer.
 */
export async function deleteResumeFileUnlessSent(
  candidateId: string,
  url: string | null | undefined
): Promise<'deleted' | 'kept' | 'skipped'> {
  if (!url) return 'skipped';
  const key = extractR2KeyFromUrl(url);
  // A legacy file kept elsewhere (Cloudinary) was never deleted from here
  if (!key) return 'skipped';
  try {
    // A link is a random key (storage.service), so only this candidate's rows hold it
    const [sent, profile, versions] = await Promise.all([
      prisma.jobApplication.count({ where: { candidateId, resumeSnapshot: url } }),
      prisma.candidateProfile.findUnique({
        where: { id: candidateId },
        select: { resume: true, generatedResumeUrl: true, additionalResumes: true },
      }),
      prisma.resumeDesign.count({ where: { generatedUrl: url } }),
    ]);
    if (sent > 0 || versions > 0 || (profile && stillOnProfile(profile, url))) return 'kept';
    await deleteFileFromR2(key);
    return 'deleted';
  } catch (err) {
    logger.warn('A resume file the profile let go of was not deleted', {
      candidateId,
      err: err instanceof Error ? err.message : err,
    });
    return 'skipped';
  }
}

function stillOnProfile(
  profile: { resume: string | null; generatedResumeUrl: string | null; additionalResumes: unknown },
  url: string
): boolean {
  if (profile.resume === url || profile.generatedResumeUrl === url) return true;
  return additionalResumeUrls(profile.additionalResumes).includes(url);
}

/** The links of the profile's other resumes (`additionalResumes`: [{ url, … }]) */
function additionalResumeUrls(list: unknown): string[] {
  return (Array.isArray(list) ? list : [])
    .map((e) => (e && typeof e === 'object' ? (e as { url?: unknown }).url : undefined))
    .filter((u): u is string => typeof u === 'string' && u.length > 0);
}

/**
 * An account being deleted (26 Nov 2026): every resume file it has in
 * storage is deleted first. Its profile, applications and resume versions
 * cascade with the account and take the links with them, and a file whose
 * link is gone stays stored for good, reachable by anyone who kept the link
 * (the public bucket serves any key it is asked for). Before this, deleting
 * an account deleted its verification files but left every resume.
 *
 * The files: the profile resume, the generated one, the other resumes, the
 * PDF of each resume version, and the resume each application was sent with.
 * A file kept elsewhere (an old Cloudinary link) can't be deleted from here
 * and is skipped. Callers refuse the deletion when any file couldn't be
 * deleted, so it can be tried again. Logs counts, never the links.
 */
export async function deleteResumeFilesOf(
  userId: string
): Promise<{ deleted: number; failed: number; skipped: number }> {
  const [profile, designs] = await Promise.all([
    prisma.candidateProfile.findUnique({
      where: { userId },
      select: {
        id: true,
        resume: true,
        generatedResumeUrl: true,
        additionalResumes: true,
        applications: { select: { resumeSnapshot: true } },
      },
    }),
    prisma.resumeDesign.findMany({
      where: { userId, generatedUrl: { not: null } },
      select: { generatedUrl: true },
    }),
  ]);
  const urls = new Set<string>(
    [
      profile?.resume,
      profile?.generatedResumeUrl,
      ...additionalResumeUrls(profile?.additionalResumes),
      ...(profile?.applications ?? []).map((a) => a.resumeSnapshot),
      ...designs.map((d) => d.generatedUrl),
    ].filter((u): u is string => typeof u === 'string' && u.length > 0)
  );
  let deleted = 0;
  let failed = 0;
  let skipped = 0;
  for (const url of urls) {
    const key = extractR2KeyFromUrl(url);
    if (!key) {
      skipped++;
      continue;
    }
    try {
      await deleteFileFromR2(key);
      deleted++;
    } catch (err) {
      failed++;
      logger.warn('A resume file of a deleted account was not deleted', {
        userId,
        err: err instanceof Error ? err.message : err,
      });
    }
  }
  if (urls.size)
    logger.info('Resume files of a deleted account', { userId, deleted, failed, skipped });
  return { deleted, failed, skipped };
}
