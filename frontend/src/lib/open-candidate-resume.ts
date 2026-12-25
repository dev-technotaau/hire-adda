import { openDocumentInNewTab } from '@/lib/open-document';
import { candidateService, type ResumeChoice } from '@/services/candidate.service';
import { showToast } from '@/components/ui/Toast';
import type { ApiError } from '@/types/api';

/** What an employer's resume button says: the file isn't the bare original */
export const RESUME_FOOTER_NOTE =
  'It carries your company’s name and a reference at the foot of each page.';

/**
 * An employer opens a candidate's resume in a new tab, with the company's
 * footer on it (backend services/cv-trace.service). Which one, the server
 * decides (services/sent-resume.ts): the one sent with `applicationId`, else
 * the newest they sent this company, else their profile's. `version:
 * 'current'` asks for the profile's. What the server refuses is said in a
 * toast, e.g. "Unlock this candidate (1 CV unlock) to download their resume."
 */
export async function openCandidateResume(
  candidateUserId: string,
  which?: ResumeChoice,
): Promise<void> {
  try {
    await openDocumentInNewTab(() => candidateService.getResumeFile(candidateUserId, which));
  } catch (err) {
    showToast.error((err as ApiError)?.message || 'The resume couldn’t be downloaded');
  }
}
