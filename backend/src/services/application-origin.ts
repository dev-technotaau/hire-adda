/**
 * Who made a job application: the candidate, or the employer.
 *
 * A candidate applies themselves (job.service applyToJob writes no source).
 * An employer adds someone from the CV database to one of its jobs
 * (shortlist or select: EMPLOYER_SHORTLISTED, EMPLOYER_SELECTED), which costs
 * a CV unlock (cv-unlock.service unlockForPipeline) and is never the
 * candidate's own choice.
 *
 * Shared by candidate-visibility.ts (who an employer may be shown) and
 * cv-unlock.service.ts (whose contact it may see), which import each other,
 * so neither can own these without a circular import.
 */
import { JobStatus, type Prisma } from '@prisma/client';

/** Applications the employer made itself (job.service shortlist and select). */
export const EMPLOYER_MADE_SOURCES = ['EMPLOYER_SHORTLISTED', 'EMPLOYER_SELECTED'];

/** Applications the candidate made (no source, or one that isn't the employer's). */
export const CANDIDATE_MADE = {
  OR: [{ source: null }, { source: { notIn: EMPLOYER_MADE_SOURCES } }],
} satisfies Prisma.JobApplicationWhereInput;

/**
 * A candidate's own application to one of a company's jobs that is still
 * open (22 Nov 2026). While the job takes applications, the company sees the
 * applicant's contact with no CV unlock; once it closes, expires or is paused,
 * the contact is locked again unless the company unlocked them itself (a
 * CV_UNLOCK ledger row, which stays). Applications the employer made never
 * count: adding someone from the CV database is paid for with an unlock.
 */
export function openOwnApplicationWhere(
  companyWhere: Prisma.CompanyProfileWhereInput
): Prisma.JobApplicationWhereInput {
  return {
    ...CANDIDATE_MADE,
    job: { status: JobStatus.OPEN, company: companyWhere },
  };
}
