'use client';

import { TrendingDown } from 'lucide-react';
import { fmtNum, fmtPct } from '@/components/super-admin/resume-insights/Overview';
import { Panel } from '@/components/super-admin/search-insights/Overview';
import type { ActivationReport } from '@/types/conversions';

const BAR = '#2a78d6';

/**
 * What the period's new accounts went on to do, by role: confirm their
 * email, set up a profile or company, apply or post a job, pay, come back.
 * From the accounts themselves, so it doesn't depend on cookie consent.
 */
export default function Activation({ data }: { data: ActivationReport }) {
  return (
    <div className="space-y-6">
      <p className="rounded-xl border border-[var(--border)] bg-white p-4 text-sm text-[var(--text-secondary)]">
        The accounts made in the period, by the date they signed up, and how far each got since.
        Counted from the accounts themselves, not from tracking, so every account is included
        whatever its cookie choice. For the step inside sign-up or onboarding where people stop, see
        Funnels &amp; drop-off.
      </p>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {data.roles.map((r) => {
          const start = r.steps[0]?.count ?? 0;
          const main = r.steps.filter((s) => s.key !== 'returned');
          const returned = r.steps.find((s) => s.key === 'returned');
          return (
            <Panel
              key={r.role}
              title={`${r.label}: ${fmtNum(start)} new ${start === 1 ? 'account' : 'accounts'}`}
              note="Each step counts the accounts that got at least that far."
            >
              {start === 0 ? (
                <p className="py-6 text-center text-sm text-[var(--text-muted)]">
                  No accounts made in the period.
                </p>
              ) : (
                <ol className="space-y-3">
                  {main.map((s, i) => {
                    const lost = i > 0 ? main[i - 1].count - s.count : 0;
                    return (
                      <li key={s.key}>
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                          <span className="font-medium text-[var(--text)]">{s.label}</span>
                          <span className="text-xs text-[var(--text-secondary)] tabular-nums">
                            {fmtNum(s.count)} · {fmtPct(s.fromStart)} of new accounts
                            {/* Paying doesn't need an application first: never "150% of the step before" */}
                            {i > 0 &&
                              s.fromPrevious !== null &&
                              s.fromPrevious <= 1 &&
                              ` · ${fmtPct(s.fromPrevious)} of the step before`}
                          </span>
                        </div>
                        <div className="mt-1 h-3 overflow-hidden rounded-r bg-[var(--bg-tertiary)]">
                          <div
                            className="h-full rounded-r"
                            style={{
                              width: `${Math.max(s.count ? 1 : 0, (s.count / start) * 100)}%`,
                              background: BAR,
                            }}
                          />
                        </div>
                        {lost > 0 && (
                          <p className="text-error mt-1 inline-flex items-center gap-1 text-xs">
                            <TrendingDown className="h-3 w-3" aria-hidden="true" />
                            {fmtNum(lost)} stopped before this
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ol>
              )}
              {returned && start > 0 && (
                <p className="mt-4 border-t border-[var(--border)] pt-3 text-sm text-[var(--text-secondary)]">
                  Came back on a later day:{' '}
                  <span className="font-medium text-[var(--text)] tabular-nums">
                    {fmtNum(returned.count)} ({fmtPct(returned.fromStart)})
                  </span>
                </p>
              )}
            </Panel>
          );
        })}
      </div>
    </div>
  );
}
