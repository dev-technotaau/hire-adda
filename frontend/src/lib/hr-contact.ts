/**
 * Frontend mirror of the candidate-contact rules in the backend's
 * recruiter-contact.service, so employer and admin pages can say what
 * candidates will see; the server decides for real.
 *
 *  · "Call HR / WhatsApp HR": the per-job switch takes effect only on walk-in,
 *    urgent or immediate, or entry-level (10th / 12th / Diploma) jobs that are
 *    not confidential.
 *  · Recruiter contact: a candidate sees it in their application from
 *    Shortlisted on.
 */
import type { ApplicationStatus, CreateJobRequest } from '@/types/job';

/** Application statuses at which the candidate sees the recruiter's contact. */
export const RECRUITER_CONTACT_STATUSES: readonly ApplicationStatus[] = [
  'SHORTLISTED',
  'SELECTED',
  'INTERVIEW_SCHEDULED',
  'OFFERED',
  'HIRED',
];

type HrContactJobFields = Pick<
  CreateJobRequest,
  'isWalkIn' | 'applyMethod' | 'urgencyLevel' | 'educationRequired' | 'isConfidential'
>;

/** Loose field types so both the form state and a fetched `Job` fit. */
type LooseHrContactJobFields = {
  [K in keyof HrContactJobFields]?: HrContactJobFields[K] | null;
};

const ENTRY_LEVEL_EDUCATION = new Set(['TENTH', 'TWELFTH', 'DIPLOMA']);

/** Walk-in, urgent or immediate, or entry-level: the jobs "Call HR" suits. */
export function isDirectHrEligible(job: LooseHrContactJobFields): boolean {
  return (
    job.isWalkIn === true ||
    job.applyMethod === 'WALK_IN' ||
    job.urgencyLevel === 'URGENT' ||
    job.urgencyLevel === 'IMMEDIATE' ||
    (job.educationRequired != null && ENTRY_LEVEL_EDUCATION.has(job.educationRequired))
  );
}

/** Why a switched-on "Call HR" would not show on this job, or null when it will. */
export function directHrBlocker(job: LooseHrContactJobFields): string | null {
  if (job.isConfidential) return 'it is never shown on confidential jobs.';
  if (!isDirectHrEligible(job)) {
    return 'it shows only on walk-in, urgent or entry-level (10th, 12th or Diploma) jobs.';
  }
  return null;
}
