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
 */
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { deleteFileFromR2, extractR2KeyFromUrl } from './storage.service';

/**
 * What a new generated resume changes on the profile: the generated resume,
 * and the profile resume too when it is the generated one (the candidate chose
 * it: useGeneratedResume), so it never points at the file the old one was.
 */
export function regeneratedProfileData(
  profile: { resume: string | null; generatedResumeUrl: string | null },
  url: string,
  at: Date
): {
  generatedResumeUrl: string;
  generatedResumeAt: Date;
  resume?: string;
  resumeUploadedAt?: Date;
} {
  const follows =
    Boolean(profile.generatedResumeUrl) && profile.resume === profile.generatedResumeUrl;
  return {
    generatedResumeUrl: url,
    generatedResumeAt: at,
    ...(follows ? { resume: url, resumeUploadedAt: at } : {}),
  };
}

/**
 * Delete a resume file the candidate's profile has let go of, unless something
 * still points at it: one of their applications (it was sent with them), or
 * their profile (as its resume, generated resume or one of its other resumes).
 * Called after the profile is updated. Never throws: a file that stays is only
 * stored for longer.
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
    const [sent, profile] = await Promise.all([
      prisma.jobApplication.count({ where: { candidateId, resumeSnapshot: url } }),
      prisma.candidateProfile.findUnique({
        where: { id: candidateId },
        select: { resume: true, generatedResumeUrl: true, additionalResumes: true },
      }),
    ]);
    if (sent > 0 || (profile && stillOnProfile(profile, url))) return 'kept';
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
  const extra = Array.isArray(profile.additionalResumes) ? profile.additionalResumes : [];
  return extra.some(
    (e) => Boolean(e) && typeof e === 'object' && (e as { url?: unknown }).url === url
  );
}
