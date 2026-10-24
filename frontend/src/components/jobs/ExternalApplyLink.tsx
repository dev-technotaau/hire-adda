'use client';

import type { AnchorHTMLAttributes, ReactNode } from 'react';
import { analytics } from '@/lib/analytics/track';
import {
  EXTERNAL_APPLY_LINK_PROPS,
  externalApplyHref,
  type ApplySurface,
} from '@/lib/external-jobs';

interface Props extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href' | 'target' | 'rel'> {
  jobId: string;
  /** Where the click comes from (the /go/job surface) */
  surface: ApplySurface;
  /** The job's source, for analytics */
  source?: string | null;
  children: ReactNode;
}

/**
 * "Apply" on a job from another source: through /go/job/{id} (which logs
 * the click and checks the job is still open), in a new tab, and counted
 * as `job_apply_click` and `job_apply_external` (external-jobs-integration
 * scope row 41).
 */
export default function ExternalApplyLink({
  jobId,
  surface,
  source,
  onClick,
  children,
  ...rest
}: Props) {
  return (
    <a
      {...rest}
      href={externalApplyHref(jobId, surface)}
      {...EXTERNAL_APPLY_LINK_PROPS}
      onClick={(e) => {
        const props = { jobId, origin: 'EXTERNAL' as const, source: source ?? undefined, surface };
        analytics.track({ name: 'job_apply_click', props });
        analytics.track({ name: 'job_apply_external', props });
        onClick?.(e);
      }}
    >
      {children}
    </a>
  );
}
