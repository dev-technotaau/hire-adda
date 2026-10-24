/**
 * How a candidate applies to a job — one answer for every job view
 * ═══════════════════════════════════════════════════════════════════════
 *
 * `applyMethod` decides it:
 *   - IN_PLATFORM: apply on Hire Adda. The apply API accepts only these and
 *     refuses the rest (task 0.6), so nothing else may open the apply form.
 *   - EXTERNAL_URL: the employer's own site.
 *   - EMAIL: write to the employer (the address reaches signed-in candidates only).
 *   - WALK_IN: the walk-in details on the job page.
 *
 * A job from another source (an employer's ATS, a feed, a partner) is applied
 * to on the employer's site through /go/job/{id}, which logs the click and
 * checks the job is still open; its button carries the source's wording.
 *
 * Job views ask `resolveApplyAction` rather than checking the method
 * themselves, so no view can offer an apply the API would refuse.
 */

import { externalApplyHref, type ApplySurface } from '@/lib/external-jobs';

export type ApplyMethod = 'IN_PLATFORM' | 'EXTERNAL_URL' | 'EMAIL' | 'WALK_IN';

export interface ApplyTarget {
  id?: string;
  /** EXTERNAL: a job from another source */
  origin?: string | null;
  external?: { attribution?: { ctaLabel?: string | null } | null } | null;
  applyMethod?: string | null;
  externalApplyUrl?: string | null;
  contactEmail?: string | null;
  title?: string | null;
  isWalkIn?: boolean | null;
  walkInVenue?: string | null;
}

export type ApplyAction =
  | { kind: 'in_platform' }
  | { kind: 'external'; url: string; host: string }
  /** A job from another source, applied to through /go/job/{id} */
  | { kind: 'source'; href: string; label: string }
  | { kind: 'email'; email: string; href: string }
  | { kind: 'walk_in'; hasDetails: boolean }
  | { kind: 'unavailable'; reason: string };

/**
 * Where "Apply" on a public card takes a signed-in user: the candidate job
 * page, whose `?action=apply` opens the right apply flow for the job.
 */
export function candidateApplyHref(jobId: string): string {
  return `/candidate/jobs/${jobId}?action=apply`;
}

/** Anchor id of the walk-in details card on the candidate job page. */
export const WALK_IN_DETAILS_ID = 'walk-in-details';

/** An http(s) URL that is safe to open, or undefined (never `javascript:` or `data:`). */
export function safeHttpUrl(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** Whether Hire Adda itself takes this job's applications (apply form, quick apply). */
export function appliesOnPlatform(job: Pick<ApplyTarget, 'applyMethod' | 'origin'>): boolean {
  return job.origin !== 'EXTERNAL' && (job.applyMethod ?? 'IN_PLATFORM') === 'IN_PLATFORM';
}

export function resolveApplyAction(
  job: ApplyTarget,
  surface: ApplySurface = 'detail',
): ApplyAction {
  if (job.id && (job.external || job.origin === 'EXTERNAL')) {
    return {
      kind: 'source',
      href: externalApplyHref(job.id, surface),
      label: job.external?.attribution?.ctaLabel || "Apply on the employer's site",
    };
  }
  switch ((job.applyMethod ?? 'IN_PLATFORM') as ApplyMethod) {
    case 'IN_PLATFORM':
      return { kind: 'in_platform' };
    case 'EXTERNAL_URL': {
      const url = safeHttpUrl(job.externalApplyUrl);
      if (!url)
        return { kind: 'unavailable', reason: "The employer's application link is missing" };
      return { kind: 'external', url, host: new URL(url).hostname.replace(/^www\./, '') };
    }
    case 'EMAIL': {
      const email = job.contactEmail?.trim();
      if (!email)
        return { kind: 'unavailable', reason: 'Sign in to see where to send your application' };
      const subject = encodeURIComponent(`Application for ${job.title ?? 'your opening'}`);
      return { kind: 'email', email, href: `mailto:${email}?subject=${subject}` };
    }
    case 'WALK_IN':
      return { kind: 'walk_in', hasDetails: Boolean(job.isWalkIn && job.walkInVenue) };
    default:
      return { kind: 'unavailable', reason: 'This job does not take applications here' };
  }
}
