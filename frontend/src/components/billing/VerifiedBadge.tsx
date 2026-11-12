'use client';

import Link from 'next/link';
import { BadgeCheck, Clock, ShieldCheck } from 'lucide-react';
import { cn } from '@/lib/utils';
import Tooltip from '@/components/ui/Tooltip';
import { useUpgradeModal } from '@/components/billing/UpgradeModal';
import { useCandidateBadge } from '@/hooks/use-candidate-badge';
import { BADGE_WAITING_COPY, CANDIDATE_BADGE_FEATURE, ID_CHECK_HREF } from '@/lib/candidate-badge';

interface Props {
  /**
   * The signed-in candidate's own profile: the badge when it shows, else
   * what it waits on (their ID check, or Candidate Premium).
   */
  isOwnProfile?: boolean;
  /**
   * Someone else's profile (an employer's view): the API's
   * `hasVerifiedBadge`, Candidate Premium on an ID check that stands.
   * Nothing renders without it.
   */
  isVerified?: boolean;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZES = {
  sm: { icon: 14, badge: 'px-1.5 py-0.5 text-[10px]', gap: 'gap-1' },
  md: { icon: 16, badge: 'px-2 py-0.5 text-[11px]', gap: 'gap-1.5' },
  lg: { icon: 18, badge: 'px-2.5 py-1 text-xs', gap: 'gap-1.5' },
};

/**
 * Candidate Premium's Verified badge (lib/candidate-badge.ts). It shows only
 * with the plan AND an ID check that stands, so it always means "Hire Adda
 * checked this person's government ID".
 *
 *   - Shown → solid badge with a check and "Verified".
 *   - Own profile, on Premium, ID not verified yet → a link to the ID check
 *     saying what the badge waits on.
 *   - Own profile, not on Premium → a pill that opens the Premium offer.
 *   - Someone else's profile without it → nothing (only a positive signal).
 */
export default function VerifiedBadge({
  isOwnProfile = false,
  isVerified,
  size = 'md',
  className,
}: Props) {
  const own = useCandidateBadge();
  const upgrade = useUpgradeModal();
  const sizing = SIZES[size];
  const shows = isOwnProfile ? own.showsBadge : Boolean(isVerified);

  if (shows) {
    // Solid brand-primary background + white text in both light and dark
    // modes (a light-blue chip washed out under dark mode).
    return (
      <Tooltip
        content={
          isOwnProfile
            ? 'Your ID is verified and you are on Candidate Premium: employers see this badge'
            : 'Verified: Hire Adda checked this candidate’s government ID'
        }
      >
        <span
          className={cn(
            'inline-flex items-center rounded-full font-semibold',
            'bg-[var(--primary)] text-white shadow-[var(--primary)]/25 shadow-sm',
            sizing.badge,
            sizing.gap,
            className,
          )}
        >
          <BadgeCheck size={sizing.icon} className="text-white" strokeWidth={2.5} />
          Verified
        </span>
      </Tooltip>
    );
  }

  // Someone else's profile, or still loading: only a positive signal
  if (!isOwnProfile || !own.isCandidate || own.isLoading) return null;

  // On Premium: the badge waits on the ID check (verifying is free)
  if (own.premium) {
    const waiting = own.idCheck === 'verified' ? null : BADGE_WAITING_COPY[own.idCheck];
    if (!waiting) return null;
    const label =
      own.idCheck === 'in_review'
        ? 'Badge after ID check'
        : own.idCheck === 'changes_requested'
          ? 'Update ID check'
          : 'Verify ID for badge';
    return (
      <Tooltip content={waiting.body}>
        <Link
          href={own.idCheck === 'none' ? ID_CHECK_HREF : '/candidate/verification'}
          className={cn(
            'inline-flex items-center rounded-full border font-semibold',
            'border-[var(--primary)]/40 bg-[var(--primary)]/10 text-[var(--primary)]',
            'transition-colors hover:bg-[var(--primary)]/20',
            sizing.badge,
            sizing.gap,
            className,
          )}
        >
          {own.idCheck === 'in_review' ? (
            <Clock size={sizing.icon} strokeWidth={2.5} />
          ) : (
            <ShieldCheck size={sizing.icon} strokeWidth={2.5} />
          )}
          {label}
        </Link>
      </Tooltip>
    );
  }

  // Not on Premium: the badge comes with it, once the ID is verified
  return (
    <>
      <Tooltip
        content={
          own.idCheck === 'verified'
            ? 'Your ID is verified. With Candidate Premium, employers also see the Verified badge on your profile.'
            : 'The Verified badge comes with Candidate Premium and shows once your ID is verified (verifying is free).'
        }
      >
        <button
          type="button"
          onClick={() => upgrade.open({ feature: CANDIDATE_BADGE_FEATURE })}
          // Solid brand-orange gradient + white text: high contrast, and
          // it reads as an action rather than a passive chip
          className={cn(
            'group inline-flex items-center rounded-full font-semibold',
            'bg-gradient-to-r from-[var(--secondary)] to-[var(--secondary-dark)] text-white',
            'shadow-[var(--secondary)]/30 shadow-md',
            'transition-all hover:scale-105 hover:shadow-[var(--secondary)]/40 hover:shadow-lg',
            'focus:ring-2 focus:ring-[var(--secondary)]/40 focus:ring-offset-1 focus:outline-none',
            sizing.badge,
            sizing.gap,
            className,
          )}
        >
          <ShieldCheck
            size={sizing.icon}
            className="text-white transition-transform group-hover:rotate-[-8deg]"
            strokeWidth={2.5}
          />
          Get Verified badge
        </button>
      </Tooltip>
      {upgrade.modal}
    </>
  );
}
