import { JobStatus, type Prisma } from '@prisma/client';

/**
 * Which rows the search indices hold (moved here from search.service.ts on
 * 11 Nov 2026, so the suggestion lists count the same rows: a value used only
 * by a suspended account or a hidden company is offered to no one).
 */

/** Companies the directory lists: unclaimed profiles too, until the employer opts out. */
export const IN_DIRECTORY = {
  OR: [{ claimStatus: { not: 'UNCLAIMED' } }, { seoIndexable: true }],
} satisfies Prisma.CompanyProfileWhereInput;

/**
 * The candidates the index holds: live accounts only (9 Nov 2026). A
 * deactivated or suspended account, or one being deleted, is out of the CV database, as in
 * services/candidate-visibility.ts (LIVE_CANDIDATE, kept in step; not
 * imported, to keep this file's imports free of the services above it).
 */
export const INDEXED_CANDIDATE = {
  user: { isActive: true, isSuspended: false, deletionRequestedAt: null },
} satisfies Prisma.CandidateProfileWhereInput;

/** The jobs the index holds: open ones. */
export const INDEXED_JOB = { status: JobStatus.OPEN } satisfies Prisma.JobPostWhereInput;
