'use client';

import { BadgeCheck, Fingerprint } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Tooltip from '@/components/ui/Tooltip';
import type { VerifiedEmployment } from '@/types/candidate';

/** "Jan 2022 – Mar 2025", what the candidate gave */
export function employmentPeriod(e: VerifiedEmployment): string | null {
  if (e.from && e.to) return `${e.from} – ${e.to}`;
  return e.from ? `From ${e.from}` : e.to ? `Until ${e.to}` : null;
}

/** How a job's employment was verified, for employers */
export const employmentProof = (e: VerifiedEmployment): string =>
  e.confirmedByEmployer ? 'Confirmed by the company' : 'Documents checked by Hire Adda';

function employmentTooltip(e: VerifiedEmployment): string {
  return [
    `Employment verified${e.companyName ? ` at ${e.companyName}` : ''}`,
    e.designation,
    employmentPeriod(e),
    employmentProof(e),
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * On an employer's candidate card: what the candidate's verifications show
 * (backend candidate-trust.ts). "ID verified", unless the Verified badge,
 * which says it, is already on the card, and each verified job. Chips only,
 * for a row that already wraps; nothing without verifications.
 */
export default function CandidateTrustChips({
  idVerified,
  hasVerifiedBadge,
  verifiedEmployments = [],
  compact = false,
  max = 2,
}: {
  idVerified?: boolean;
  hasVerifiedBadge?: boolean;
  verifiedEmployments?: VerifiedEmployment[];
  /** The list row's small chips */
  compact?: boolean;
  /** Jobs shown before "+N more" */
  max?: number;
}) {
  const showId = Boolean(idVerified) && !hasVerifiedBadge;
  if (!showId && verifiedEmployments.length === 0) return null;
  const shown = verifiedEmployments.slice(0, max);
  const more = verifiedEmployments.length - shown.length;

  if (compact) {
    const chip =
      'inline-flex max-w-[12rem] items-center gap-0.5 truncate rounded bg-emerald-50 px-1.5 py-0.5 text-[9px] font-medium text-emerald-700';
    return (
      <>
        {showId && (
          <Tooltip content="Hire Adda checked this candidate’s government ID">
            <span className={chip}>ID verified</span>
          </Tooltip>
        )}
        {shown.map((e, i) => (
          <Tooltip key={i} content={employmentTooltip(e)}>
            <span className={chip}>✓ {e.companyName ?? 'Job'} verified</span>
          </Tooltip>
        ))}
        {more > 0 && <span className={chip}>+{more} verified</span>}
      </>
    );
  }

  return (
    <>
      {showId && (
        <Tooltip content="Hire Adda checked this candidate’s government ID">
          <span>
            <Badge variant="success" size="sm">
              <Fingerprint className="mr-1 h-3 w-3" />
              ID verified
            </Badge>
          </span>
        </Tooltip>
      )}
      {shown.map((e, i) => (
        <Tooltip key={i} content={employmentTooltip(e)}>
          <span className="max-w-full">
            <Badge variant="success" size="sm" className="max-w-[16rem] truncate">
              <BadgeCheck className="mr-1 h-3 w-3 shrink-0" />
              {e.companyName ? `Employment verified at ${e.companyName}` : 'Employment verified'}
            </Badge>
          </span>
        </Tooltip>
      ))}
      {more > 0 && (
        <Badge variant="success" size="sm">
          +{more} more verified
        </Badge>
      )}
    </>
  );
}
