'use client';

/**
 * "Pay for your role" on the candidate's dashboard (27 Nov 2026;
 * docs/candidate-career-stage/STAGE-FEATURES.md F5, H4): the middle half of
 * what open jobs at their stage pay in their role, always with its basis
 * ("from 140 jobs across India"), shown only where 20 or more jobs back it.
 * Premium's Pay insights add the same in their city and across India, by
 * company size, and where their own pay sits.
 */

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Crown, IndianRupee } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import { QUERY_KEYS } from '@/constants/config';
import { FUNCTIONAL_AREA_LABELS } from '@/constants/enums';
import { lpa, lpaRange } from '@/lib/job-pay';
import { candidateService } from '@/services/candidate.service';
import type { PayInsights, PayPosition } from '@/types/stage-insights';
import { profileLinkFor } from './ProfileStrength';

const POSITION: Record<PayPosition, string> = {
  BELOW: 'below the middle half',
  LOWER_MIDDLE: 'in the lower middle',
  UPPER_MIDDLE: 'in the upper middle',
  ABOVE: 'above the middle half',
};

/** "₹4–6 LPA from 140 entry-level Data Analyst jobs in Pune" */
export function payBasis(p: PayInsights): string | null {
  const b = p.benchmark;
  if (!b) return null;
  const what =
    b.scope === 'AREA_LEVEL'
      ? `${p.level} ${FUNCTIONAL_AREA_LABELS[b.area ?? ''] ?? 'similar'} jobs`
      : `${p.level} ${p.role ?? ''} jobs`.replace(/\s+/g, ' ');
  const where = b.scope === 'ROLE_LEVEL_CITY' && p.city ? `in ${p.city}` : 'across India';
  return `from ${b.jobs.toLocaleString('en-IN')} ${what} ${where}`;
}

export function usePayInsights() {
  return useQuery({
    queryKey: QUERY_KEYS.CANDIDATES.PAY_INSIGHTS,
    queryFn: () => candidateService.getPayInsights(),
    staleTime: 10 * 60_000,
    retry: false,
  });
}

export default function PayCard({ onUpgrade }: { onUpgrade: () => void }) {
  const { data } = usePayInsights();
  // Switched off for the site (Career Stage → Settings): nothing to show
  if (!data || data.enabled === false) return null;
  const b = data.benchmark;
  return (
    <Card>
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50">
          <IndianRupee className="h-4 w-4 text-emerald-700" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h3 className="font-semibold text-[var(--text)]">
            {data.stage === 'FRESHER' ? 'What freshers are paid' : 'Pay for your role'}
          </h3>
          {b ? (
            <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
              <span className="text-lg font-semibold text-[var(--text)]">
                {lpaRange(b.low, b.high)}
              </span>{' '}
              {payBasis(data)}, the middle half. Median {lpa(b.median)}.
            </p>
          ) : (
            <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
              Too few jobs {data.role ? `for ${data.role} ` : ''}show their pay yet to say what it
              is: a figure needs at least 20.
              {!data.role && (
                <>
                  {' '}
                  <Link
                    href={profileLinkFor({ section: 'preferences' })}
                    className="text-primary font-medium hover:underline"
                  >
                    Add the role you want
                  </Link>
                  .
                </>
              )}
            </p>
          )}
        </div>
      </div>

      {data.premium ? (
        <div className="mt-4 space-y-3 border-t border-[var(--border)] pt-3 text-sm">
          {data.premium.position && (
            <p className="text-[var(--text)]">
              Your {data.premium.position.basis === 'CURRENT' ? 'current pay' : 'expected pay'} of{' '}
              {lpa(data.premium.position.pay)} is{' '}
              <span className="font-semibold">{POSITION[data.premium.position.where]}</span> of
              these jobs.
            </p>
          )}
          {data.premium.byPlace.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-[var(--text-muted)]">By place</p>
              <ul className="mt-1 space-y-0.5">
                {data.premium.byPlace.map((p) => (
                  <li key={p.place} className="flex justify-between gap-3">
                    <span>{p.place}</span>
                    <span className="text-[var(--text-secondary)] tabular-nums">
                      {lpaRange(p.low, p.high)} · {p.jobs.toLocaleString('en-IN')} jobs
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {data.premium.bySize.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-[var(--text-muted)]">By company size</p>
              <ul className="mt-1 space-y-0.5">
                {data.premium.bySize.map((s) => (
                  <li key={s.size} className="flex justify-between gap-3">
                    <span>{s.size} employees</span>
                    <span className="text-[var(--text-secondary)] tabular-nums">
                      {lpaRange(s.low, s.high)} · {s.jobs.toLocaleString('en-IN')} jobs
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {!data.premium.position &&
            !data.premium.byPlace.length &&
            !data.premium.bySize.length && (
              <p className="text-xs text-[var(--text-muted)]">
                Not enough jobs show pay yet for the comparisons by place and size.
              </p>
            )}
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-3">
          <p className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
            <Crown className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
            Premium: the same by city and company size, and where your pay sits.
          </p>
          <Button size="sm" variant="outline" onClick={onUpgrade}>
            See Pay insights
          </Button>
        </div>
      )}
      <p className="mt-3 text-[11px] text-[var(--text-muted)]">
        From jobs that state their pay, made yearly; some read from their descriptions. Internships
        are left out.
      </p>
    </Card>
  );
}
