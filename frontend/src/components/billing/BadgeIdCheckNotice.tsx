'use client';

import Link from 'next/link';
import { BadgeCheck, Clock, ShieldCheck } from 'lucide-react';
import Button from '@/components/ui/Button';
import { cn } from '@/lib/utils';
import { useCandidateBadge } from '@/hooks/use-candidate-badge';
import { BADGE_WAITING_COPY, ID_CHECK_HREF } from '@/lib/candidate-badge';

/**
 * For a candidate on Candidate Premium whose Verified badge waits on their
 * ID check (lib/candidate-badge.ts): what it waits on, and the way there.
 * Nothing for anyone else; with `showWhenLive`, a short line once the badge
 * shows.
 */
export default function BadgeIdCheckNotice({
  className,
  showWhenLive = false,
  assumePremium = false,
}: {
  className?: string;
  showWhenLive?: boolean;
  /**
   * The plan was just bought (the order page): Premium counts before the
   * live snapshot catches up
   */
  assumePremium?: boolean;
}) {
  const own = useCandidateBadge();
  const premium = own.premium || (assumePremium && own.isCandidate);
  const badge = {
    ...own,
    showsBadge: premium && own.idCheck === 'verified',
    needsIdCheck: premium && !own.isLoading && own.idCheck !== 'verified',
  };

  if (badge.showsBadge) {
    if (!showWhenLive) return null;
    return (
      <p
        className={cn(
          'flex items-start gap-2 rounded-lg bg-[var(--success-light)] p-3 text-sm text-[var(--success-dark)]',
          className,
        )}
      >
        <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0" />
        Your ID is verified, so your Verified badge is showing to employers.
      </p>
    );
  }

  if (!badge.needsIdCheck || badge.idCheck === 'verified') return null;
  const copy = BADGE_WAITING_COPY[badge.idCheck];
  const Icon = badge.idCheck === 'in_review' ? Clock : ShieldCheck;

  return (
    <div
      className={cn(
        'flex flex-col gap-3 rounded-xl border border-[var(--primary)]/30 bg-[var(--primary)]/5 p-4 sm:flex-row sm:items-center sm:justify-between',
        className,
      )}
    >
      <div className="flex min-w-0 items-start gap-3">
        <Icon className="mt-0.5 h-5 w-5 shrink-0 text-[var(--primary)]" />
        <div className="min-w-0">
          <p className="font-semibold text-[var(--text)]">{copy.title}</p>
          <p className="mt-0.5 text-sm text-[var(--text-secondary)]">{copy.body}</p>
        </div>
      </div>
      <Link
        href={badge.idCheck === 'none' ? ID_CHECK_HREF : '/candidate/verification'}
        className="shrink-0"
      >
        <Button size="sm">{copy.cta}</Button>
      </Link>
    </div>
  );
}
