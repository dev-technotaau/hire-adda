'use client';

import type { ReactNode } from 'react';
import { ExternalLink } from 'lucide-react';
import Card from '@/components/ui/Card';

/**
 * A staff data sheet (9 Nov 2026): every field of a record in labelled
 * groups, so a super admin sees all of it and sees what is missing. An empty
 * value reads "Not provided" instead of the row being left out.
 *
 * The cards built on it: CandidateDetailsCard, CompanyDetailsCard and
 * JobDetailsCard (the super admin's user and job pages).
 */

/** A value as shown; null, undefined, '' and [] read "Not provided". */
export type DetailValue = ReactNode;

export interface DetailRow {
  label: string;
  value: DetailValue;
  /** A longer text, across the whole card */
  wide?: boolean;
}

export interface DetailGroup {
  title: string;
  rows: DetailRow[];
  /** Shown under the group's title */
  note?: string;
}

export const isEmptyValue = (value: DetailValue) =>
  value === null ||
  value === undefined ||
  value === false ||
  (typeof value === 'string' && value.trim() === '') ||
  (Array.isArray(value) && value.length === 0);

export function NotProvided({ text = 'Not provided' }: { text?: string }) {
  return <span className="text-[var(--text-muted)] italic">{text}</span>;
}

export default function DetailsCard({
  title,
  icon,
  description,
  groups,
}: {
  title: string;
  icon?: ReactNode;
  description?: string;
  groups: DetailGroup[];
}) {
  return (
    <Card>
      <h3 className="flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
        {icon}
        {title}
      </h3>
      {description && <p className="mt-1 text-sm text-[var(--text-muted)]">{description}</p>}
      <div className="mt-4 space-y-6">
        {groups.map((group) => (
          <section key={group.title} aria-label={group.title}>
            <h4 className="border-b border-[var(--border)] pb-1.5 text-sm font-semibold text-[var(--text)]">
              {group.title}
            </h4>
            {group.note && <p className="mt-1.5 text-xs text-[var(--text-muted)]">{group.note}</p>}
            <dl className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2">
              {group.rows.map((row) => (
                <div key={row.label} className={`min-w-0 ${row.wide ? 'sm:col-span-2' : ''}`}>
                  <dt className="text-xs text-[var(--text-muted)]">{row.label}</dt>
                  <dd className="mt-0.5 text-sm break-words whitespace-pre-line text-[var(--text)]">
                    {isEmptyValue(row.value) ? <NotProvided /> : row.value}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Card>
  );
}

// ── Value helpers: each returns null for an empty value ─────────────────────

/** A date (and time) in Indian English; null when missing or unreadable. */
export function detailDate(value: string | Date | null | undefined, withTime = false) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString(
    'en-IN',
    withTime
      ? {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
          timeZone: 'Asia/Kolkata',
        }
      : { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' },
  );
}

/** A code shown by its label (the code itself when the list doesn't know it). */
export function detailLabel(labels: Record<string, string>, value: string | null | undefined) {
  if (!value) return null;
  return (
    labels[value] ??
    value
      .replace(/_/g, ' ')
      .toLowerCase()
      .replace(/^\w/, (c) => c.toUpperCase())
  );
}

/** A list joined with commas, each item by its label when a list is given. */
export function detailList(
  values: ReadonlyArray<string | null | undefined> | null | undefined,
  labels?: Record<string, string>,
) {
  const items = (values ?? []).filter((v): v is string => typeof v === 'string' && v.trim() !== '');
  if (items.length === 0) return null;
  return items.map((v) => (labels ? (detailLabel(labels, v) ?? v) : v)).join(', ');
}

/** Yes or No; null when the record doesn't say. */
export function detailYesNo(value: boolean | null | undefined) {
  return value === true ? 'Yes' : value === false ? 'No' : null;
}

/** A number with Indian digit grouping; null when missing. */
export function detailNumber(value: number | string | null | undefined, suffix = '') {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  return `${n.toLocaleString('en-IN')}${suffix}`;
}

/** An amount of money with its currency; null when missing. */
export function detailMoney(
  amount: number | string | null | undefined,
  currency: string | null | undefined,
) {
  if (amount === null || amount === undefined || amount === '') return null;
  const n = Number(amount);
  if (!Number.isFinite(n)) return String(amount);
  const code = (currency || 'INR').toUpperCase();
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: code,
      maximumFractionDigits: 0,
    }).format(n);
  } catch {
    return `${code} ${n.toLocaleString('en-IN')}`;
  }
}

/**
 * A link that opens in a new tab: only http(s) addresses (anything else, a
 * javascript: link included, shows as plain text). A bare domain gets https.
 */
export function DetailLink({ href, children }: { href: string; children?: ReactNode }) {
  const raw = href.trim();
  const url = /^https?:\/\//i.test(raw)
    ? raw
    : /^[\w-]+(\.[\w-]+)+(\/.*)?$/.test(raw)
      ? `https://${raw}`
      : null;
  if (!url) return <>{raw}</>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="text-primary inline-flex max-w-full items-center gap-1 break-all hover:underline"
    >
      {children ?? raw}
      <ExternalLink className="h-3 w-3 shrink-0" aria-hidden />
    </a>
  );
}

/** detailLink: a DetailLink, or null when there is no address. */
export function detailLink(href: string | null | undefined, text?: ReactNode) {
  if (!href || !href.trim()) return null;
  return <DetailLink href={href}>{text}</DetailLink>;
}
