import { JobOrigin, type CompanyClaimStatus, type JobSeoMode, type Prisma } from '@prisma/client';
import { searchProfileFor, sourcePolicyOf, type ProfileInput } from './search-profile';

const DAY_MS = 86_400_000;

/**
 * External jobs on their own pages (free-routes §3.8, task 1.20)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * What the public job page and the candidate's job page show for a job from
 * a source: its attribution, the apply route through /go/job, the
 * soft-hidden notice, its SEO mode and canonical. The raw apply link stays
 * server-side (aggregator links are paid clicks, and every apply is logged).
 */

/** What a job read includes to build its external block. */
export const EXTERNAL_JOB_INCLUDE = {
  source: {
    select: {
      key: true,
      displayName: true,
      category: true,
      legalBasis: true,
      policy: true,
      route: { select: { defaults: true } },
    },
  },
  externalLink: {
    select: {
      id: true,
      pinned: true,
      pinWeight: true,
      sourceUrl: true,
      externalId: true,
      firstSeenAt: true,
      board: { select: { legalBasis: true } },
    },
  },
} satisfies Prisma.JobPostInclude;

type PageJob = Omit<ProfileInput, 'company' | 'externalLink'> & {
  id: string;
  origin: JobOrigin;
  status: string;
  seoMode: JobSeoMode;
  sourcePostedAt: Date | null;
  publishedAt: Date | null;
  createdAt: Date;
  /** A real deadline only (the rolling TTL never reaches JobPost) */
  expiresAt?: Date | null;
  experienceKnown: boolean;
  jobTypeKnown: boolean;
  company?: { companyName?: string | null; claimStatus?: CompanyClaimStatus | null } | null;
  externalLink?:
    | (NonNullable<ProfileInput['externalLink']> & {
        sourceUrl?: string | null;
        externalId?: string;
        firstSeenAt?: Date;
      })
    | null;
};

/**
 * Until when a job from another source is listed: its real deadline, else
 * the hard maximum age its source allows (JobPosting `validThrough` is
 * always set; free-routes §3.8). Null when the source's policy is unknown.
 */
function validThroughOf(job: PageJob): Date | null {
  if (job.expiresAt) return job.expiresAt;
  const policy = sourcePolicyOf(job);
  if (!policy) return null;
  const from =
    job.sourcePostedAt ?? job.externalLink?.firstSeenAt ?? job.publishedAt ?? job.createdAt;
  return new Date(from.getTime() + policy.expiry.hardMaxAgeDays * DAY_MS);
}

export type ExternalJobBlock = NonNullable<ReturnType<typeof externalJobBlock>>;

/** The external block of a job's page, or null for a native job. */
export function externalJobBlock(job: PageJob) {
  if (job.origin !== JobOrigin.EXTERNAL) return null;
  const profile = searchProfileFor(job);
  return {
    attribution: profile.attribution,
    sourceKey: profile.sourceKey,
    applyPath: `/go/job/${job.id}`,
    softHidden: job.status === 'PAUSED',
    seoMode: job.seoMode,
    // CANONICAL_SOURCE pages point search engines at the posting at its source.
    canonicalUrl: job.seoMode === 'CANONICAL_SOURCE' ? (job.externalLink?.sourceUrl ?? null) : null,
    postedAt: job.sourcePostedAt ?? job.publishedAt ?? job.createdAt,
    experienceKnown: job.experienceKnown,
    jobTypeKnown: job.jobTypeKnown,
    unclaimedCompany: job.company?.claimStatus === 'UNCLAIMED',
    /** JobPosting markup: the posting's id at its source, and until when it's listed */
    identifier: job.externalLink?.externalId ?? null,
    validThrough: validThroughOf(job),
  };
}
