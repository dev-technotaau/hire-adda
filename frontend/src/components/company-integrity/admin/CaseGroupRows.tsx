'use client';

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import {
  CaseStatusBadge,
  CompanyCell,
  SeverityBadge,
} from '@/components/company-integrity/admin/IntegrityBadges';
import { T, fmtAgo, fmtDateTime } from '@/components/super-admin/external-jobs/ui';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/lib/utils';
import {
  CASE_SOURCE_LABEL,
  reasonLabel,
  type CaseCompanyBrief,
  type CaseGroup,
  type CaseKind,
  type CaseRow,
  type CaseStatus,
  type Severity,
} from '@/types/company-integrity';

/**
 * Cases about the same companies are one row in the console (26 Dec 2026):
 * four sign-ups with one name used to fill the list with six. The row says
 * what the group comes to and unfolds to its cases, each decided on its own page.
 */

const SEVERITIES: Severity[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];
const STATUSES: CaseStatus[] = ['OPEN', 'RESOLVED', 'DISMISSED'];

export interface GroupSummary {
  /** The companies compared with the main one */
  others: CaseCompanyBrief[];
  kinds: CaseKind[];
  /** The highest */
  severity: Severity;
  reasons: string[];
  statuses: CaseStatus[];
  /** A verified company's owner said "not us" about one of them */
  notUs: boolean;
  /** When the newest case opened, and when one last changed */
  opened: string;
  updated: string;
}

const latest = (dates: string[]) =>
  dates.reduce((a, b) => (new Date(b).getTime() > new Date(a).getTime() ? b : a));

export function summaryOf(group: CaseGroup): GroupSummary {
  const { cases, main } = group;
  const others = new Map<string, CaseCompanyBrief>();
  for (const c of cases) {
    for (const company of [c.subject, c.matched]) {
      if (company && company.id !== main.id) others.set(company.id, company);
    }
  }
  return {
    others: [...others.values()],
    kinds: [...new Set(cases.map((c) => c.kind))],
    severity: SEVERITIES.find((s) => cases.some((c) => c.severity === s)) ?? 'LOW',
    reasons: [...new Set(cases.flatMap((c) => c.reasonCodes))],
    statuses: STATUSES.filter((s) => cases.some((c) => c.status === s)),
    notUs: cases.some((c) => c.ownerResponse === 'NOT_US'),
    opened: latest(cases.map((c) => c.createdAt)),
    updated: latest(cases.map((c) => c.updatedAt)),
  };
}

export function CaseLink({ row }: { row: CaseRow }) {
  return (
    <>
      <Link
        href={ROUTES.SUPER_ADMIN.COMPANY_INTEGRITY_CASE(row.id)}
        className={`${T.link} font-mono whitespace-nowrap`}
      >
        {row.reference}
      </Link>
      <div className="text-xs text-[var(--text-muted)]">
        {CASE_SOURCE_LABEL[row.source]} · {fmtDateTime(row.createdAt)}
      </div>
    </>
  );
}

/** "2 cases", which unfolds the row. */
export function GroupToggle({
  group,
  opened,
  open,
  onToggle,
}: {
  group: CaseGroup;
  /** When its newest case opened */
  opened: string;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={`cases-${group.id}`}
        className={`${T.link} tap-area inline-flex items-center gap-1 whitespace-nowrap`}
      >
        <ChevronRight
          className={cn('h-4 w-4 shrink-0 transition-transform', open && 'rotate-90')}
          aria-hidden
        />
        {group.total} cases
      </button>
      <div className="text-xs text-[var(--text-muted)]">Last one {fmtDateTime(opened)}</div>
    </>
  );
}

/** Who looks like the main company: the one, or how many and their names. */
export function GroupCompanies({ others, count }: { others: CaseCompanyBrief[]; count: number }) {
  if (others.length === 1) return <CompanyCell company={others[0]} />;
  const names = [...new Set(others.map((c) => c.companyName))];
  const shown = names.slice(0, 3);
  return (
    <div className="min-w-0">
      <div className="font-medium text-[var(--text)]">{count} companies</div>
      <div className="text-xs break-words text-[var(--text-secondary)]">
        {shown.join(', ')}
        {names.length > shown.length ? ` and ${names.length - shown.length} more names` : ''}
      </div>
    </div>
  );
}

export function Reasons({
  codes,
  notUs,
  max = 4,
}: {
  codes: string[];
  notUs: boolean;
  max?: number;
}) {
  return (
    <div className="flex max-w-xs flex-wrap gap-1">
      {codes.slice(0, max).map((c) => (
        <span
          key={c}
          className="rounded bg-[var(--bg-tertiary)] px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)]"
        >
          {reasonLabel(c)}
        </span>
      ))}
      {notUs && (
        <span className="rounded bg-red-50 px-1.5 py-0.5 text-[11px] text-red-700">
          Owner: not us
        </span>
      )}
    </div>
  );
}

/**
 * The unfolded row: every case of the group, a line each. It stays as wide as
 * the part of the table that shows (its wrapper is the `@container`), so on a
 * phone the lines wrap instead of running off with the columns.
 */
export function GroupCases({ group, colSpan }: { group: CaseGroup; colSpan: number }) {
  const more = group.total - group.cases.length;
  return (
    <tr
      className="border-b border-[var(--border)] bg-[var(--bg-secondary)]"
      id={`cases-${group.id}`}
    >
      <td colSpan={colSpan} className="p-0">
        <div className="sticky left-0 w-[100cqi] px-3 py-1 @2xl:pl-8">
          <ul className="divide-y divide-[var(--border)]">
            {group.cases.map((c) => (
              <li
                key={c.id}
                className="grid items-start gap-x-6 gap-y-1.5 py-2.5 text-sm @2xl:grid-cols-[13rem_minmax(0,1fr)_auto]"
              >
                <div>
                  <CaseLink row={c} />
                </div>
                <div className="min-w-0 space-y-1">
                  <p className="break-words text-[var(--text-secondary)]">
                    <span className="font-medium text-[var(--text)]">{c.subject.companyName}</span>
                    {c.matched && (
                      <>
                        {' '}
                        looks like{' '}
                        <span className="font-medium text-[var(--text)]">
                          {c.matched.companyName}
                        </span>
                      </>
                    )}
                  </p>
                  <Reasons codes={c.reasonCodes} notUs={c.ownerResponse === 'NOT_US'} />
                </div>
                <div className="flex flex-wrap items-center gap-1.5 @2xl:justify-end">
                  <SeverityBadge severity={c.severity} />
                  <CaseStatusBadge status={c.status} />
                  <span className="text-xs whitespace-nowrap text-[var(--text-muted)]">
                    {fmtAgo(c.updatedAt)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
          {more > 0 && (
            <p className="py-2 text-xs text-[var(--text-muted)]">
              And {more} more. Search for a company&apos;s name to see its own.
            </p>
          )}
        </div>
      </td>
    </tr>
  );
}
