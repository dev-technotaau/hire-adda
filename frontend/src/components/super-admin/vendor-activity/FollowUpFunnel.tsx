'use client';

import Link from 'next/link';
import Tooltip from '@/components/ui/Tooltip';
import type { SaFollowUpFunnel } from '@/services/super-admin-vendors.service';
import { FOLLOW_UP_HINTS, FOLLOW_UP_LABELS, FOLLOW_UP_STATES, activityHref } from './labels';

/**
 * The hire follow-up ("Did you hire through them?") of a set of accepted
 * requests as numbers (22 Nov 2026): accepted → asked → answered and the hire
 * rate, then each state's count. With `scope`, each state links to the
 * activity page's requests filtered to it (for one vendor or one employer);
 * without it the counts are plain text (a viewer without `vendors.leads`).
 */
export default function FollowUpFunnel({
  funnel,
  scope,
  compact = false,
}: {
  funnel: SaFollowUpFunnel;
  /** The activity page filters for these requests, e.g. `{ vendor: id }` */
  scope?: Record<string, string>;
  /** One line of totals, without the per-state counts */
  compact?: boolean;
}) {
  const rate = funnel.hireRate == null ? '—' : `${Math.round(funnel.hireRate * 100)}%`;

  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Total
          label="Accepted"
          value={funnel.accepted}
          hint="Requests the vendor accepted: the ones followed up."
        />
        <Total
          label="Asked"
          value={funnel.asked}
          hint="Asked “Did you hire through them?” at least once (or answered before being asked)."
        />
        <Total label="Answered" value={funnel.answered} hint="A hired or not-hired answer." />
        <Total
          label="Hire rate"
          value={rate}
          hint="Hires out of hired-or-not answers (hires staff removed are left out)."
        />
      </dl>

      {!compact && (
        <ul className="flex flex-wrap gap-2">
          {FOLLOW_UP_STATES.map((state) => {
            const count = funnel.counts[state] ?? 0;
            const body = (
              <>
                <span className="text-[var(--text-secondary)]">{FOLLOW_UP_LABELS[state]}</span>
                <span className="font-semibold text-[var(--text)] tabular-nums">{count}</span>
              </>
            );
            const chip =
              'inline-flex items-center gap-2 rounded-full border border-[var(--border)] px-3 py-1 text-xs';
            return (
              <li key={state}>
                <Tooltip content={FOLLOW_UP_HINTS[state]}>
                  {scope && count > 0 ? (
                    <Link
                      href={activityHref('requests', { ...scope, followUp: state })}
                      className={`${chip} hover:border-[var(--primary)] hover:bg-[var(--bg-secondary)]`}
                    >
                      {body}
                    </Link>
                  ) : (
                    <span className={chip}>{body}</span>
                  )}
                </Tooltip>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Total({ label, value, hint }: { label: string; value: number | string; hint: string }) {
  return (
    <div className="rounded-lg border border-[var(--border)] p-3">
      <Tooltip content={hint}>
        <dt className="text-xs tracking-wider text-[var(--text-muted)] uppercase">{label}</dt>
      </Tooltip>
      <dd className="mt-1 text-xl font-bold text-[var(--text)] tabular-nums">{value}</dd>
    </div>
  );
}
