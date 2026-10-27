'use client';

import Link from 'next/link';
import { BadgeCheck, Building2, ExternalLink, Users } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/lib/utils';
import type { PublicIdentityMatch } from '@/types/company-integrity';

/**
 * Companies already on Hire Adda that match the one being registered or
 * saved: their public name and page, their badge, what matched, and what the
 * person can do about each (ask to join its team, claim its page, say an
 * unclaimed page is theirs). Only what is public about a company is shown.
 */

const MATCHED_ON: Record<PublicIdentityMatch['matchedOn'][number], string> = {
  NAME: 'Same or similar name',
  DOMAIN: 'Same website',
  EMAIL_DOMAIN: 'Your email domain',
  LEGAL_ID: 'Same GSTIN / PAN / CIN',
};

const STATUS: Record<
  PublicIdentityMatch['status'],
  { label: string; variant: 'success' | 'info' | 'neutral' }
> = {
  VERIFIED: { label: 'Verified', variant: 'success' },
  REGISTERED: { label: 'Registered', variant: 'info' },
  UNCLAIMED: { label: 'Page from public job listings', variant: 'neutral' },
};

interface CompanyMatchListProps {
  matches: PublicIdentityMatch[];
  /** Offer "Ask to join this team" (the person has no company yet) */
  onJoin?: (match: PublicIdentityMatch) => void;
  /** The company chosen to join */
  joinSelectedId?: string | null;
  /** Offer "Claim this page" (only someone signed out can claim) */
  showClaim?: boolean;
  /** Unclaimed pages ticked as "this is our company" */
  linkedIds?: string[];
  onToggleLink?: (id: string) => void;
  className?: string;
}

export default function CompanyMatchList({
  matches,
  onJoin,
  joinSelectedId,
  showClaim,
  linkedIds,
  onToggleLink,
  className,
}: CompanyMatchListProps) {
  if (matches.length === 0) return null;
  return (
    <ul className={cn('space-y-2', className)}>
      {matches.map((m) => {
        const status = STATUS[m.status];
        const selected = joinSelectedId === m.id;
        const hidden = m.id.startsWith('hidden-');
        return (
          <li
            key={m.id}
            className={cn(
              'rounded-lg border p-3',
              selected ? 'border-primary bg-primary/5' : 'border-[var(--border)] bg-white',
            )}
          >
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-md bg-[var(--bg-secondary)]">
                {m.logo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={m.logo} alt="" className="h-full w-full object-contain" />
                ) : (
                  <Building2 className="h-4 w-4 text-[var(--text-muted)]" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium break-words text-[var(--text)]">
                    {m.companyName}
                  </span>
                  {m.status === 'VERIFIED' && (
                    <BadgeCheck className="h-4 w-4 text-emerald-600" aria-hidden />
                  )}
                  <Badge variant={status.variant} size="sm">
                    {status.label}
                  </Badge>
                </div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {m.matchedOn.map((r) => (
                    <span
                      key={r}
                      className="rounded bg-[var(--bg-tertiary)] px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)]"
                    >
                      {MATCHED_ON[r]}
                    </span>
                  ))}
                </div>
                {!hidden && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {onJoin && m.canJoin && (
                      <Button
                        type="button"
                        size="sm"
                        variant={selected ? 'primary' : 'outline'}
                        leftIcon={<Users className="h-4 w-4" />}
                        onClick={() => onJoin(m)}
                      >
                        {selected ? 'Joining this team' : 'Ask to join this team'}
                      </Button>
                    )}
                    {showClaim && m.canClaim && m.slug && (
                      <Link
                        href={ROUTES.PUBLIC.COMPANY_CLAIM(m.slug)}
                        className="text-primary text-sm font-medium hover:underline"
                      >
                        {m.status === 'UNCLAIMED' ? 'Claim this page' : 'Claim this company'}
                      </Link>
                    )}
                    {m.slug && (
                      <Link
                        href={ROUTES.PUBLIC.COMPANY_PUBLIC(m.slug)}
                        target="_blank"
                        className="inline-flex items-center gap-1 text-sm text-[var(--text-secondary)] hover:text-[var(--text)]"
                      >
                        View page <ExternalLink className="h-3 w-3" />
                      </Link>
                    )}
                  </div>
                )}
                {onToggleLink && m.status === 'UNCLAIMED' && !hidden && (
                  <label className="mt-2 flex items-start gap-2 text-sm text-[var(--text-secondary)]">
                    <input
                      type="checkbox"
                      className="accent-primary mt-0.5 h-4 w-4"
                      checked={linkedIds?.includes(m.id) ?? false}
                      onChange={() => onToggleLink(m.id)}
                    />
                    This page is my company: link it to my account
                  </label>
                )}
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
