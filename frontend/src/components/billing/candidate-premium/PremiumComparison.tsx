import Link from 'next/link';
import { Check, Crown, Minus } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  CANDIDATE_PREMIUM_CODE,
  PREMIUM_COMPARISON,
  PREMIUM_COMPARISON_ID,
  type ComparisonRow,
} from './catalog';

/**
 * Free beside Candidate Premium (20 Nov 2026): every candidate feature, what
 * the free plan gives and what Premium adds, in groups (catalog.ts
 * PREMIUM_COMPARISON, from what the code does). A real table, so screen
 * readers read it as one; the Premium column carries the brand tint.
 */

function Cell({ value, premium }: { value: ComparisonRow['free']; premium?: boolean }) {
  if (value === true) {
    return (
      <span
        className={cn(
          'inline-flex h-6 w-6 items-center justify-center rounded-full',
          premium ? 'bg-violet-600 text-white' : 'bg-emerald-50 text-emerald-600',
        )}
      >
        <Check className="h-3.5 w-3.5" strokeWidth={3} aria-label="Included" />
      </span>
    );
  }
  if (value === false) {
    return <Minus className="mx-auto h-4 w-4 text-[var(--text-muted)]" aria-label="Not included" />;
  }
  return (
    <span
      className={cn(
        'text-xs font-semibold sm:text-sm',
        premium ? 'text-violet-700' : 'text-[var(--text-secondary)]',
      )}
    >
      {value}
    </span>
  );
}

export default function PremiumComparison({
  id = PREMIUM_COMPARISON_ID,
  className,
  withCta = true,
}: {
  id?: string;
  className?: string;
  /** "Get Premium" under the table */
  withCta?: boolean;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={cn('scroll-mt-24 bg-white px-4 py-16 sm:px-6 lg:px-8', className)}
    >
      <div className="mx-auto max-w-4xl">
        <div className="mx-auto max-w-2xl text-center">
          <h2
            id={`${id}-title`}
            className="text-2xl font-bold tracking-tight text-[var(--text)] sm:text-3xl"
          >
            Free and Premium, side by side
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
            Everything you get free stays free. Premium adds the coaching, the speed and the
            priority.
          </p>
        </div>

        {/* Phones: each feature, then Free and Premium under it (a three-column
            table leaves the feature a sliver of width below 640px) */}
        <div className="mt-8 space-y-6 sm:hidden">
          {PREMIUM_COMPARISON.map((group) => (
            <section key={group.group} aria-label={group.group}>
              <h3 className="mb-2 text-xs font-bold tracking-wider text-violet-700 uppercase">
                {group.group}
              </h3>
              <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-2xl border border-[var(--border)] bg-white shadow-sm">
                {group.rows.map((row) => (
                  <li key={row.label} className="px-4 py-3">
                    <p className="text-sm text-[var(--text)]">{row.label}</p>
                    <dl className="mt-2 grid grid-cols-2 gap-2">
                      <div className="flex min-w-0 flex-col items-start gap-1 rounded-lg bg-[var(--bg-secondary)] px-2.5 py-2">
                        <dt className="text-[11px] font-semibold text-[var(--text-muted)]">Free</dt>
                        <dd>
                          <Cell value={row.free} />
                        </dd>
                      </div>
                      <div className="flex min-w-0 flex-col items-start gap-1 rounded-lg bg-violet-50 px-2.5 py-2">
                        <dt className="inline-flex items-center gap-1 text-[11px] font-semibold text-violet-700">
                          <Crown className="h-3 w-3" aria-hidden="true" /> Premium
                        </dt>
                        <dd>
                          <Cell value={row.premium} premium />
                        </dd>
                      </div>
                    </dl>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <div className="mt-10 hidden overflow-hidden rounded-2xl border border-[var(--border)] shadow-sm sm:block">
          <table className="w-full table-fixed border-collapse text-left">
            <caption className="sr-only">The free plan and Candidate Premium compared</caption>
            <colgroup>
              <col />
              <col className="w-24 sm:w-36" />
              <col className="w-28 sm:w-44" />
            </colgroup>
            <thead>
              <tr className="bg-[var(--bg-secondary)]">
                <th
                  scope="col"
                  className="px-4 py-3 text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase sm:px-6"
                >
                  Feature
                </th>
                <th
                  scope="col"
                  className="px-2 py-3 text-center text-sm font-semibold text-[var(--text)]"
                >
                  Free
                </th>
                <th
                  scope="col"
                  className="bg-violet-600 px-2 py-3 text-center text-sm font-semibold text-white"
                >
                  <span className="inline-flex items-center gap-1">
                    <Crown className="h-3.5 w-3.5" aria-hidden="true" /> Premium
                  </span>
                </th>
              </tr>
            </thead>
            {PREMIUM_COMPARISON.map((group) => (
              <tbody key={group.group}>
                <tr>
                  <th
                    scope="colgroup"
                    colSpan={3}
                    className="border-t border-[var(--border)] bg-white px-4 pt-5 pb-2 text-xs font-bold tracking-wider text-violet-700 uppercase sm:px-6"
                  >
                    {group.group}
                  </th>
                </tr>
                {group.rows.map((row) => (
                  <tr key={row.label} className="border-t border-[var(--border)]/60">
                    <th
                      scope="row"
                      className="px-4 py-3 text-sm font-normal text-[var(--text)] sm:px-6"
                    >
                      {row.label}
                    </th>
                    <td className="px-2 py-3 text-center align-middle">
                      <Cell value={row.free} />
                    </td>
                    <td className="bg-violet-50/60 px-2 py-3 text-center align-middle">
                      <Cell value={row.premium} premium />
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>

        {withCta && (
          <div className="mt-8 text-center">
            <Link
              href={`/billing/checkout/${encodeURIComponent(CANDIDATE_PREMIUM_CODE)}`}
              className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-6 py-3 text-sm font-semibold text-white shadow-md transition-colors hover:bg-violet-700"
            >
              <Crown className="h-4 w-4" aria-hidden="true" /> Get Premium for ₹199
            </Link>
            <p className="mt-2 text-xs text-[var(--text-muted)]">30 days · GST inclusive</p>
          </div>
        )}
      </div>
    </section>
  );
}
