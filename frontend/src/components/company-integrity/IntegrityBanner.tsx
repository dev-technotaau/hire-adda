'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Building2, Search, ShieldAlert, Users } from 'lucide-react';
import Button from '@/components/ui/Button';
import { showToast } from '@/components/ui/Toast';
import { ROUTES } from '@/constants/routes';
import { companyIdentityService } from '@/services/company-integrity.service';
import { useTeamContext } from '@/hooks/use-team-context';
import { roleWithArticle, type TeamRole } from '@/constants/team-permissions';
import type { ApiError } from '@/types/api';

/**
 * The employer's identity notices (company integrity), for the dashboard and
 * the pages where they matter:
 *
 *   status      the company is held for an identity check, or restricted
 *   alerts      a company that looks like this (verified) one registered
 *   unclaimed   a page made from public listings looks like this company
 *   membership  the account works in another company's team
 */

export const INTEGRITY_STATUS_KEY = ['company-identity', 'me'] as const;

type Part = 'status' | 'alerts' | 'unclaimed' | 'membership';

export default function IntegrityBanner({
  show = ['status', 'alerts', 'unclaimed', 'membership'],
}: {
  show?: Part[];
}) {
  const qc = useQueryClient();
  // A team member sees the company's status; answering alerts, linking pages
  // and verifying follow their role
  const team = useTeamContext();
  const [linking, setLinking] = useState<string | null>(null);
  const { data } = useQuery({
    queryKey: INTEGRITY_STATUS_KEY,
    queryFn: () => companyIdentityService.me(),
    staleTime: 60_000,
  });
  if (!data) return null;

  const items: React.ReactNode[] = [];
  const company = data.company;

  if (show.includes('status') && company?.integrityStatus === 'RESTRICTED') {
    items.push(
      <div
        key="restricted"
        className="flex gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
      >
        <Ban className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <p className="font-semibold">Your company is restricted</p>
          {company.integrityReason && <p className="mt-1">{company.integrityReason}</p>}
          <p className="mt-1">
            It is hidden from search and its jobs are paused. If you think this is a mistake,{' '}
            <a href="mailto:support@hireadda.in" className="font-medium underline">
              write to support@hireadda.in
            </a>
            .
          </p>
        </div>
      </div>,
    );
  }
  if (show.includes('status') && company?.integrityStatus === 'UNDER_REVIEW') {
    items.push(
      <div
        key="review"
        className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
      >
        <Search className="mt-0.5 h-5 w-5 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">We&apos;re checking your company&apos;s identity</p>
          <p className="mt-1">
            {company.integrityReason ??
              'Its name is like that of a company already verified on Hire Adda.'}{' '}
            Its jobs go live once we&apos;ve checked it
            {company.hidden || company.pausedJobs > 0
              ? `; until then ${[
                  company.hidden ? 'its page is hidden from search' : null,
                  company.pausedJobs > 0
                    ? `its ${company.pausedJobs} open job${company.pausedJobs === 1 ? ' is' : 's are'} paused`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' and ')}`
              : ''}
            . You can set up your profile in the meantime.
          </p>
          {team.can('company.verification') && (
            <div className="mt-2">
              <Link href={ROUTES.EMPLOYER.VERIFICATION} className="font-medium underline">
                Verify your company to speed it up
              </Link>
            </div>
          )}
        </div>
      </div>,
    );
  }
  if (show.includes('alerts') && data.pendingAlerts > 0 && team.can('company.edit')) {
    items.push(
      <div
        key="alerts"
        className="flex gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900"
      >
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <p className="font-semibold">
            {data.pendingAlerts === 1
              ? 'A new account looks like your company'
              : `${data.pendingAlerts} new accounts look like your company`}
          </p>
          <p className="mt-1">
            Tell us whether you know them.{' '}
            <Link
              href={`${ROUTES.EMPLOYER.VERIFICATION}#company-protection`}
              className="font-medium underline"
            >
              Review
            </Link>
          </p>
        </div>
      </div>,
    );
  }
  if (show.includes('unclaimed') && team.can('company.edit')) {
    for (const m of data.unclaimedMatches.filter((u) => !u.confirmed)) {
      items.push(
        <div
          key={m.id}
          className="flex flex-wrap items-start gap-3 rounded-xl border border-[var(--border)] bg-white p-4 text-sm"
        >
          <Building2 className="mt-0.5 h-5 w-5 shrink-0 text-[var(--text-muted)]" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-[var(--text)]">
              Is {m.company.companyName}&apos;s page on Hire Adda yours?
            </p>
            <p className="mt-1 text-[var(--text-secondary)]">
              We made it from public job listings. If it&apos;s your company, we&apos;ll move it,
              with its followers and reviews, into your profile.
              {m.company.slug && (
                <>
                  {' '}
                  <Link
                    href={ROUTES.PUBLIC.COMPANY_PUBLIC(m.company.slug)}
                    target="_blank"
                    className="text-primary hover:underline"
                  >
                    View the page
                  </Link>
                </>
              )}
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            isLoading={linking === m.id}
            onClick={async () => {
              setLinking(m.id);
              try {
                await companyIdentityService.confirmUnclaimedMatch(m.id);
                showToast.success("Thanks: we'll link it to your company");
                await qc.invalidateQueries({ queryKey: INTEGRITY_STATUS_KEY });
              } catch (err) {
                showToast.error((err as ApiError).message || 'Something went wrong');
              } finally {
                setLinking(null);
              }
            }}
          >
            Yes, it&apos;s ours
          </Button>
        </div>,
      );
    }
  }
  if (show.includes('membership') && data.membership && !company) {
    items.push(
      <div
        key="membership"
        className="flex gap-3 rounded-xl border border-[var(--border)] bg-white p-4 text-sm"
      >
        <Users className="mt-0.5 h-5 w-5 shrink-0 text-[var(--text-muted)]" />
        <p className="text-[var(--text-secondary)]">
          You&apos;re on{' '}
          <span className="font-medium text-[var(--text)]">
            {data.membership.company.companyName}
          </span>
          &apos;s team as {roleWithArticle(data.membership.role as TeamRole)}.{' '}
          <Link href={ROUTES.EMPLOYER.TEAM} className="text-primary hover:underline">
            Your team
          </Link>
        </p>
      </div>,
    );
  }
  if (items.length === 0) return null;
  return <div className="space-y-3">{items}</div>;
}
