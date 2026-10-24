/**
 * External jobs on candidate-facing surfaces
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Jobs from another source (an employer's ATS, a feed, a partner, an
 * official notice) are shown with their source and applied to on the
 * employer's site, always through /go/job/{id}: it logs the click, checks
 * the job is still open, and keeps the employer's link out of our pages
 * (external-jobs-free-routes-scope.md §3.8–§3.9).
 */

import type { JobAttribution, SourceLogoInfo } from '@/types/job';

/** Where an apply click came from (the backend's outbound SURFACES). */
export type ApplySurface =
  | 'card'
  | 'detail'
  | 'alert_email'
  | 'digest'
  | 'recommendation'
  | 'company_page'
  | 'compare'
  | 'saved'
  | 'other';

interface ExternalLike {
  origin?: string | null;
  external?: unknown;
}

export function isExternalJob(job: ExternalLike | null | undefined): boolean {
  return Boolean(job && (job.origin === 'EXTERNAL' || job.external));
}

/** The licence-required logo of an external job's source, from a search hit or its page block. */
export function sourceLogoOf(job: {
  sourceLogo?: SourceLogoInfo | null;
  external?: { attribution?: JobAttribution | null } | null;
}): SourceLogoInfo | null {
  if (job.sourceLogo?.logoUrl) return job.sourceLogo;
  const a = job.external?.attribution;
  if (!a?.logoUrl) return null;
  return {
    logoUrl: a.logoUrl,
    linkUrl: a.linkUrl,
    rel: a.rel,
    minLogoPx: a.minLogoPx ?? null,
    sourceName: a.sourceName,
  };
}

/** "Apply" on an external job. */
export function externalApplyHref(jobId: string, surface: ApplySurface): string {
  return `/go/job/${jobId}?surface=${surface}`;
}

/** The attributes of a link that applies on the employer's site. */
export const EXTERNAL_APPLY_LINK_PROPS = {
  target: '_blank',
  rel: 'nofollow noopener',
} as const;

/** "2–5 yrs", or "Experience not given" when the source didn't say. */
export function experienceText(job: {
  experienceMin: number;
  experienceMax?: number | null;
  experienceKnown?: boolean;
  external?: { experienceKnown?: boolean } | null;
}): string {
  const known = job.external?.experienceKnown ?? job.experienceKnown ?? true;
  if (!known) return 'Experience not given';
  return `${job.experienceMin}-${job.experienceMax ?? job.experienceMin}+ yrs`;
}

/** Whether the job type is real (a source that gave none defaults to full time). */
export function jobTypeKnown(job: {
  jobTypeKnown?: boolean;
  external?: { jobTypeKnown?: boolean } | null;
}): boolean {
  return job.external?.jobTypeKnown ?? job.jobTypeKnown ?? true;
}
