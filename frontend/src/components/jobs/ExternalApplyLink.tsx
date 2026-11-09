'use client';

import { useState, type AnchorHTMLAttributes, type MouseEvent, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { analytics } from '@/lib/analytics/track';
import { useAuthStore } from '@/store/auth.store';
import ExternalApplyLeadModal from '@/components/jobs/ExternalApplyLeadModal';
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

/** Keeps the modal's clicks and keys from reaching whatever holds the link (a card). */
const isolate = (e: { stopPropagation: () => void }) => e.stopPropagation();

/**
 * "Apply" on a job from another source: through /go/job/{id} (which logs
 * the click and checks the job is still open), in a new tab, and counted
 * as `job_apply_click` and `job_apply_external` (external-jobs-integration
 * scope row 41).
 *
 * A guest first says who they are, in a small modal (ExternalApplyLeadModal,
 * 9 Nov 2026): name, email and, if they like, location. Then the same tab
 * opens as before. A signed-in candidate goes straight through: the backend
 * keeps their details from their account.
 */
export default function ExternalApplyLink({
  jobId,
  surface,
  source,
  onClick,
  children,
  ...rest
}: Props) {
  // The store, not useAuth(): that one re-checks the session per component,
  // and a search page has a link on every card
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const pathname = usePathname();
  const [asking, setAsking] = useState(false);
  const href = externalApplyHref(jobId, surface);

  /** A guest's click: ask first (not before the sign-in state has been read). */
  const askFirst = (e: MouseEvent<HTMLAnchorElement>) => {
    if (!isHydrated || isAuthenticated) return false;
    e.preventDefault();
    e.stopPropagation();
    setAsking(true);
    return true;
  };

  return (
    <>
      <a
        {...rest}
        href={href}
        {...EXTERNAL_APPLY_LINK_PROPS}
        onClick={(e) => {
          const props = {
            jobId,
            origin: 'EXTERNAL' as const,
            source: source ?? undefined,
            surface,
          };
          analytics.track({ name: 'job_apply_click', props });
          analytics.track({ name: 'job_apply_external', props });
          onClick?.(e);
          if (!e.defaultPrevented) askFirst(e);
        }}
        onAuxClick={(e) => {
          // A middle click would open the employer's site without asking
          if (e.button === 1) askFirst(e);
        }}
      >
        {children}
      </a>
      {asking && (
        // `contents`: no box of its own, so the card's layout is untouched
        <span className="contents" onClick={isolate} onKeyDown={isolate}>
          <ExternalApplyLeadModal
            returnTo={pathname ?? undefined}
            onClose={() => setAsking(false)}
            onContinue={() => {
              setAsking(false);
              // Inside the submit's click, so it opens like the link did
              window.open(href, EXTERNAL_APPLY_LINK_PROPS.target, 'noopener');
            }}
          />
        </span>
      )}
    </>
  );
}
