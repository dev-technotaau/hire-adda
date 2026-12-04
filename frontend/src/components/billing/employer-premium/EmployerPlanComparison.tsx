import Link from 'next/link';
import { Check, Crown, Minus } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  EMPLOYER_COMPARISONS,
  type EmployerPlanLine,
  type PlanComparisonRow,
  type PlanComparisonTable,
} from './catalog';

/**
 * The employer plans side by side (20 Nov 2026): the job plans (Free,
 * Standard, Premium) and the CV database plans (Lite, Pro, Enterprise), what
 * each gives in matching and what comes with the plan (catalog.ts
 * EMPLOYER_COMPARISONS, from what the code does). Real tables, so screen
 * readers read each as one; the plan most take carries the brand tint.
 */

function Cell({
  value,
  highlight,
}: {
  value: PlanComparisonRow['values'][number];
  highlight: boolean;
}) {
  if (value === true) {
    return (
      <span
        className={cn(
          'inline-flex h-6 w-6 items-center justify-center rounded-full',
          highlight ? 'bg-blue-600 text-white' : 'bg-emerald-50 text-emerald-600',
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
        highlight ? 'text-blue-700' : 'text-[var(--text-secondary)]',
      )}
    >
      {value}
    </span>
  );
}

function ComparisonTable({ table, withCta }: { table: PlanComparisonTable; withCta: boolean }) {
  const id = `employer-compare-${table.id}`;
  return (
    <div id={id} className="scroll-mt-24">
      <div className="mx-auto max-w-2xl text-center">
        <h2
          id={`${id}-title`}
          className="text-2xl font-bold tracking-tight text-[var(--text)] sm:text-3xl"
        >
          {table.title}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
          {table.subtitle}
        </p>
      </div>
      {/* Phones: each feature, then the three plans under it (a four-column
          table leaves the feature a sliver of width below 640px) */}
      <div className="mt-8 space-y-6 sm:hidden">
        {table.groups.map((group) => (
          <section key={group.group} aria-label={group.group}>
            <h3 className="mb-2 text-xs font-bold tracking-wider text-blue-700 uppercase">
              {group.group}
            </h3>
            <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-2xl border border-[var(--border)] bg-white shadow-sm">
              {group.rows.map((row) => (
                <li key={row.label} className="px-3 py-3">
                  <p className="text-sm text-[var(--text)]">{row.label}</p>
                  {/* Three side by side; below 360px one under another, name beside value */}
                  <dl className="mt-2 grid grid-cols-3 gap-1.5 max-[360px]:grid-cols-1">
                    {row.values.map((value, i) => (
                      <div
                        key={table.columns[i]}
                        className={cn(
                          'flex min-w-0 flex-col items-start gap-1 rounded-lg px-1.5 py-2 max-[360px]:flex-row max-[360px]:items-center max-[360px]:justify-between max-[360px]:px-2.5',
                          i === table.highlight ? 'bg-blue-50' : 'bg-[var(--bg-secondary)]',
                        )}
                      >
                        <dt
                          className={cn(
                            'shrink-0 text-[11px] leading-tight font-semibold',
                            i === table.highlight ? 'text-blue-700' : 'text-[var(--text-muted)]',
                          )}
                        >
                          {table.columns[i]}
                        </dt>
                        <dd className="min-w-0 max-[360px]:text-right">
                          <Cell value={value} highlight={i === table.highlight} />
                        </dd>
                      </div>
                    ))}
                  </dl>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <div className="relative mt-8 hidden overflow-x-auto rounded-2xl border border-[var(--border)] shadow-sm sm:block">
        <table className="w-full min-w-[520px] table-fixed border-collapse text-left">
          <caption className="sr-only">{table.title}</caption>
          <colgroup>
            <col />
            <col className="w-24 sm:w-32" />
            <col className="w-24 sm:w-32" />
            <col className="w-28 sm:w-36" />
          </colgroup>
          <thead>
            <tr className="bg-[var(--bg-secondary)]">
              <th
                scope="col"
                className="px-4 py-3 text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase sm:px-6"
              >
                Feature
              </th>
              {table.columns.map((column, i) => (
                <th
                  key={column}
                  scope="col"
                  className={cn(
                    'px-2 py-3 text-center text-sm font-semibold',
                    i === table.highlight ? 'bg-blue-600 text-white' : 'text-[var(--text)]',
                  )}
                >
                  {i === table.highlight ? (
                    <span className="inline-flex items-center gap-1">
                      <Crown className="h-3.5 w-3.5" aria-hidden="true" /> {column}
                    </span>
                  ) : (
                    column
                  )}
                </th>
              ))}
            </tr>
          </thead>
          {table.groups.map((group) => (
            <tbody key={group.group}>
              <tr>
                <th
                  scope="colgroup"
                  colSpan={4}
                  className="border-t border-[var(--border)] bg-white px-4 pt-5 pb-2 text-xs font-bold tracking-wider text-blue-700 uppercase sm:px-6"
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
                  {row.values.map((value, i) => (
                    <td
                      key={i}
                      className={cn(
                        'px-2 py-3 text-center align-middle',
                        i === table.highlight && 'bg-blue-50/60',
                      )}
                    >
                      <Cell value={value} highlight={i === table.highlight} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      {withCta && (
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {table.codes.map((code, i) =>
            code ? (
              <Link
                key={code}
                href={`/billing/checkout/${encodeURIComponent(code)}`}
                className={cn(
                  'inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold shadow-sm transition-colors',
                  i === table.highlight
                    ? 'bg-blue-600 text-white hover:bg-blue-700'
                    : 'border border-[var(--border)] bg-white text-[var(--text)] hover:border-blue-300',
                )}
              >
                {i === table.highlight && <Crown className="h-4 w-4" aria-hidden="true" />}
                Get {table.columns[i]}
              </Link>
            ) : null,
          )}
        </div>
      )}
    </div>
  );
}

export default function EmployerPlanComparison({
  line,
  className,
  withCta = true,
}: {
  /** One line's table only; both by default */
  line?: EmployerPlanLine;
  className?: string;
  /** The plans' checkouts under each table */
  withCta?: boolean;
}) {
  const tables = line ? EMPLOYER_COMPARISONS.filter((t) => t.id === line) : EMPLOYER_COMPARISONS;
  return (
    <section
      aria-label="The employer plans compared"
      className={cn('bg-white px-4 py-16 sm:px-6 lg:px-8', className)}
    >
      <div className="mx-auto max-w-4xl space-y-16">
        {tables.map((table) => (
          <ComparisonTable key={table.id} table={table} withCta={withCta} />
        ))}
      </div>
    </section>
  );
}
