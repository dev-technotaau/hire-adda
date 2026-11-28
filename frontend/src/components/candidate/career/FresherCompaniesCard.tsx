'use client';

/**
 * "Companies hiring freshers near you" on a fresher's dashboard (27 Nov 2026;
 * docs/candidate-career-stage/STAGE-FEATURES.md F3): the companies with the
 * most open fresher jobs in their city (in their role when enough do), each
 * with its count of openings and a follow button. Turns a vague search into a
 * target list.
 */

import { useState } from 'react';
import Link from 'next/link';
import { Building2, Check, Plus } from 'lucide-react';
import Card from '@/components/ui/Card';
import Avatar from '@/components/ui/Avatar';
import { ROUTES } from '@/constants/routes';
import { companyFollowService } from '@/services/company-follow.service';
import { showToast } from '@/components/ui/Toast';
import type { StageInsights } from '@/types/stage-insights';
import { profileLinkFor } from './ProfileStrength';

type Company = NonNullable<StageInsights['companies']>['list'][number];

function FollowButton({ company }: { company: Company }) {
  const [following, setFollowing] = useState(company.following);
  const [busy, setBusy] = useState(false);
  async function toggle() {
    setBusy(true);
    try {
      const ref = company.slug ?? company.id;
      const status = following
        ? await companyFollowService.unfollow(ref)
        : await companyFollowService.follow(ref);
      setFollowing(status.isFollowing);
      if (status.isFollowing)
        showToast.success(`Following ${company.name}: you'll hear of new jobs`);
    } catch {
      showToast.error('Could not update. Try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <button
      type="button"
      onClick={toggle}
      disabled={busy}
      aria-pressed={following}
      className={
        following
          ? 'inline-flex cursor-pointer items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 disabled:opacity-60'
          : 'border-primary/30 text-primary hover:bg-primary inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors hover:text-white disabled:opacity-60'
      }
    >
      {following ? (
        <>
          <Check className="h-3.5 w-3.5" aria-hidden="true" /> Following
        </>
      ) : (
        <>
          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Follow
        </>
      )}
    </button>
  );
}

export default function FresherCompaniesCard({ insights }: { insights: StageInsights }) {
  if (insights.stage !== 'FRESHER' || insights.enabled?.fresherCompanies === false) return null;
  if (!insights.city) {
    return (
      <Card>
        <div className="flex items-start gap-3">
          <div className="bg-secondary-light flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
            <Building2 className="text-secondary h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h3 className="font-semibold text-[var(--text)]">Companies hiring freshers near you</h3>
            <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
              <Link
                href={profileLinkFor({ section: 'personal' })}
                className="text-primary font-medium hover:underline"
              >
                Add your city
              </Link>{' '}
              to see which companies have the most fresher jobs there.
            </p>
          </div>
        </div>
      </Card>
    );
  }
  const list = insights.companies?.list ?? [];
  return (
    <Card>
      <div className="flex items-start gap-3">
        <div className="bg-secondary-light flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
          <Building2 className="text-secondary h-4 w-4" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h3 className="font-semibold text-[var(--text)]">
            Companies hiring freshers in {insights.city}
          </h3>
          <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
            {list.length === 0
              ? `No company has open fresher jobs in ${insights.city} right now.`
              : insights.companies?.roleMatched && insights.role
                ? `Most open fresher jobs in ${insights.role}. Follow one to hear of new jobs first.`
                : 'Most open fresher jobs, all roles. Follow one to hear of new jobs first.'}
          </p>
        </div>
      </div>
      {list.length > 0 && (
        <ul className="mt-4 divide-y divide-[var(--border)]">
          {list.map((c) => (
            <li key={c.id} className="flex items-center gap-3 py-2.5">
              <Avatar src={c.logo} firstName={c.name} size="sm" alt="" />
              <div className="min-w-0 flex-1">
                {c.slug ? (
                  <Link
                    href={ROUTES.PUBLIC.COMPANY_PUBLIC(c.slug)}
                    className="hover:text-primary block truncate text-sm font-medium text-[var(--text)]"
                  >
                    {c.name}
                  </Link>
                ) : (
                  <p className="truncate text-sm font-medium text-[var(--text)]">{c.name}</p>
                )}
                <p className="text-xs text-[var(--text-muted)]">
                  {c.openings} fresher job{c.openings === 1 ? '' : 's'}
                </p>
              </div>
              <FollowButton company={c} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
