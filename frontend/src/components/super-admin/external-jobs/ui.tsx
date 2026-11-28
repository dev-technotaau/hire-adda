'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Search } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Badge from '@/components/ui/Badge';
import Pagination from '@/components/ui/Pagination';
import Select from '@/components/ui/Select';
import Spinner from '@/components/ui/Spinner';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog, type ConfirmOptions } from '@/components/ui/dialog-service';
import { ROUTES } from '@/constants/routes';
import { usePermissions } from '@/hooks/use-permissions';
import { useListHref } from '@/hooks/use-url-state';
import { htmlToText } from '@/lib/html-text';
import { cn, formatRelativeDate } from '@/lib/utils';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type { HealthLight, RecordState } from '@/types/external-jobs';
import Tooltip from '@/components/ui/Tooltip';

/**
 * Shared pieces of the External Jobs console (§3.10): the page frame,
 * status badges, health lights, tables, filters, formatting, and one hook
 * for every action button (confirm → call → toast → refresh).
 */

/** Every console query key starts with this, so an action can refresh them all. */
export const XJ = 'xj';

// ── Formatting ───────────────────────────────────────────────────────────

export function fmtNum(n: number | null | undefined): string {
  return n === null || n === undefined ? '—' : n.toLocaleString('en-IN');
}

export function fmtPct(n: number | null | undefined): string {
  return n === null || n === undefined ? '—' : `${n}%`;
}

export function fmtDateTime(v: string | null | undefined): string {
  return v ? new Date(v).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
}

export function fmtDate(v: string | null | undefined): string {
  return v ? new Date(v).toLocaleDateString('en-IN', { dateStyle: 'medium' }) : '—';
}

export function fmtAgo(v: string | null | undefined): string {
  return v ? formatRelativeDate(v) : '—';
}

export function fmtDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return '—';
  if (ms < 1000) return `${ms} ms`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} m ${s % 60} s`;
  return `${Math.floor(m / 60)} h ${m % 60} m`;
}

export function fmtBytes(n: number | null | undefined): string {
  if (!n) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

/** An SLA timer: "5 h 10 m left" or "overdue by 2 h". */
export function fmtMsLeft(ms: number): string {
  const abs = Math.abs(ms);
  const h = Math.floor(abs / 3_600_000);
  const m = Math.floor((abs % 3_600_000) / 60_000);
  const text = h >= 48 ? `${Math.floor(h / 24)} d ${h % 24} h` : h > 0 ? `${h} h ${m} m` : `${m} m`;
  return ms >= 0 ? `${text} left` : `overdue by ${text}`;
}

/** "HIDDEN_TEMP" → "Hidden temp". */
export function humanise(value: string): string {
  const s = value.replace(/[_-]+/g, ' ').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export const RECORD_STATE_LABEL: Record<RecordState, string> = {
  STAGED: 'Staged',
  QUARANTINED: 'Quarantined',
  HELD: 'Held',
  REJECTED: 'Rejected',
  ACTIVE: 'Live',
  HIDDEN_TEMP: 'Soft-hidden',
  DUPLICATE: 'Duplicate',
  SUPPRESSED: 'Suppressed',
  CLOSED: 'Closed',
  PURGED: 'Purged',
};

export function errMsg(e: unknown, fallback = 'Something went wrong'): string {
  if (e && typeof e === 'object' && 'message' in e) {
    const m = (e as { message: unknown }).message;
    if (typeof m === 'string' && m) return m;
  }
  return fallback;
}

// ── Badges and lights ────────────────────────────────────────────────────

type Variant = 'success' | 'warning' | 'error' | 'info' | 'neutral' | 'secondary' | 'accent';

const VARIANT: Record<string, Variant> = {
  // engine, sources, routes, boards
  RUNNING: 'info',
  STOPPED: 'error',
  ACTIVE: 'success',
  PAUSED: 'warning',
  DRAFT: 'neutral',
  TESTING: 'info',
  HIDDEN: 'warning',
  PURGING: 'error',
  REMOVED: 'neutral',
  CANDIDATE: 'info',
  NOTICE_PERIOD: 'secondary',
  OPTED_OUT: 'error',
  DEAD: 'neutral',
  // runs
  QUEUED: 'neutral',
  SUCCEEDED: 'success',
  PARTIAL: 'warning',
  SUSPECT: 'warning',
  FAILED: 'error',
  CANCELLED: 'neutral',
  ABORTED: 'error',
  // records
  STAGED: 'info',
  QUARANTINED: 'warning',
  HELD: 'secondary',
  REJECTED: 'error',
  HIDDEN_TEMP: 'warning',
  DUPLICATE: 'neutral',
  SUPPRESSED: 'neutral',
  CLOSED: 'neutral',
  PURGED: 'neutral',
  // requests, reports, flags
  OPEN: 'warning',
  ACTIONED: 'success',
  DISMISSED: 'neutral',
  PENDING_CONFIRMATION: 'neutral',
  ENTERED: 'success',
  // clusters
  NEEDS_REVIEW: 'warning',
  AUTO_RESOLVED: 'success',
  REVIEWED: 'success',
  DISSOLVED: 'neutral',
  // notices
  PENDING: 'neutral',
  SENT: 'info',
  DELIVERED: 'success',
  BOUNCED: 'error',
  CONSENTED: 'success',
  SUPERSEDED: 'neutral',
  // changes, bulk jobs, matches, companies
  APPLIED: 'info',
  REVERTED: 'warning',
  LOCKED: 'secondary',
  DONE: 'success',
  MERGED: 'success',
  OWNED: 'success',
  UNCLAIMED: 'warning',
  CLAIM_PENDING: 'info',
};

/** A status value as a coloured pill. */
export function StatusBadge({
  value,
  label,
}: {
  value: string | null | undefined;
  label?: string;
}) {
  if (!value) return <span className="text-[var(--text-muted)]">—</span>;
  const text =
    label ??
    (value in RECORD_STATE_LABEL ? RECORD_STATE_LABEL[value as RecordState] : humanise(value));
  return (
    <Badge variant={VARIANT[value] ?? 'neutral'} size="sm" className="whitespace-nowrap">
      {text}
    </Badge>
  );
}

const LIGHT: Record<HealthLight, string> = {
  green: 'bg-emerald-500',
  amber: 'bg-amber-500',
  red: 'bg-red-500',
  grey: 'bg-gray-300',
};

export function HealthDot({ light, title }: { light: HealthLight; title?: string }) {
  return (
    <Tooltip content={title ?? light} inline className="shrink-0">
      <span
        className={cn('inline-block h-2.5 w-2.5 rounded-full', LIGHT[light])}
        aria-label={title ?? light}
      />
    </Tooltip>
  );
}

// ── Page frame and layout ────────────────────────────────────────────────

export function XjPage({
  title,
  description,
  permission,
  anyPermission,
  actions,
  back,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  permission?: string;
  anyPermission?: string[];
  actions?: ReactNode;
  back?: { href: string; label: string };
  children: ReactNode;
}) {
  // Back to the list as it was left in this tab: its search, filters and page
  const backHref = useListHref(back?.href ?? '');
  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={permission}
      requiredAnyPermission={anyPermission}
    >
      <div className="space-y-5">
        {back && (
          <Link
            href={backHref}
            className="inline-flex items-center gap-1 text-sm text-[var(--text-secondary)] hover:text-[var(--text)]"
          >
            <ArrowLeft className="h-4 w-4" /> {back.label}
          </Link>
        )}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold break-words text-[var(--text)]">{title}</h1>
            {description && (
              <div className="mt-1 max-w-3xl text-sm text-[var(--text-secondary)]">
                {description}
              </div>
            )}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
        {children}
      </div>
    </DashboardLayout>
  );
}

export function Section({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn('rounded-xl border border-[var(--border)] bg-white', className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
          <div className="min-w-0">
            {title && <h2 className="text-sm font-semibold text-[var(--text)]">{title}</h2>}
            {description && (
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{description}</p>
            )}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={cn('p-4', bodyClassName)}>{children}</div>
    </section>
  );
}

export function Kpi({
  label,
  value,
  hint,
  tone,
  href,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: 'warning' | 'error' | 'success';
  href?: string;
}) {
  const body = (
    <div
      className={cn(
        'h-full rounded-xl border bg-white p-4',
        tone === 'error'
          ? 'border-red-200'
          : tone === 'warning'
            ? 'border-amber-200'
            : tone === 'success'
              ? 'border-emerald-200'
              : 'border-[var(--border)]',
        href && 'transition-colors hover:bg-[var(--bg-secondary)]',
      )}
    >
      <div className="text-xs font-medium text-[var(--text-secondary)]">{label}</div>
      <div
        className={cn(
          'mt-1 text-2xl font-bold',
          tone === 'error'
            ? 'text-red-600'
            : tone === 'warning'
              ? 'text-amber-600'
              : 'text-[var(--text)]',
        )}
      >
        {value}
      </div>
      {hint && <div className="mt-1 text-xs text-[var(--text-muted)]">{hint}</div>}
    </div>
  );
  return href ? (
    <Link href={href} className="block h-full">
      {body}
    </Link>
  ) : (
    body
  );
}

/** Label / value pairs in a responsive grid. */
export function KV({
  items,
  cols = 3,
}: {
  items: Array<[ReactNode, ReactNode]>;
  cols?: 2 | 3 | 4;
}) {
  return (
    <dl
      className={cn(
        'grid gap-x-6 gap-y-3 text-sm',
        cols === 2
          ? 'sm:grid-cols-2'
          : cols === 4
            ? 'sm:grid-cols-2 lg:grid-cols-4'
            : 'sm:grid-cols-2 lg:grid-cols-3',
      )}
    >
      {items.map(([k, v], i) => (
        <div key={i} className="min-w-0">
          <dt className="text-xs text-[var(--text-secondary)]">{k}</dt>
          <dd className="mt-0.5 break-words text-[var(--text)]">{v ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Notice({
  tone = 'info',
  children,
}: {
  tone?: 'info' | 'warning' | 'error' | 'success';
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        'rounded-lg border px-4 py-3 text-sm',
        tone === 'error' && 'border-red-200 bg-red-50 text-red-800',
        tone === 'warning' && 'border-amber-200 bg-amber-50 text-amber-900',
        tone === 'success' && 'border-emerald-200 bg-emerald-50 text-emerald-900',
        tone === 'info' && 'border-blue-200 bg-blue-50 text-blue-900',
      )}
    >
      {children}
    </div>
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-12 text-sm text-[var(--text-muted)]">
      <Spinner size="sm" /> {label}
    </div>
  );
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <Notice tone="error">
      {errMsg(error, 'Could not load this page')}
      {onRetry && (
        <button type="button" onClick={onRetry} className="ml-2 font-medium underline">
          Try again
        </button>
      )}
    </Notice>
  );
}

// ── Tables ───────────────────────────────────────────────────────────────

export const T = {
  wrap: 'overflow-x-auto rounded-xl border border-[var(--border)] bg-white',
  table: 'w-full text-sm',
  head: 'border-b border-[var(--border)] bg-[var(--bg-secondary)] text-left text-xs text-[var(--text-secondary)] uppercase',
  th: 'px-3 py-2.5 font-medium whitespace-nowrap',
  row: 'border-b border-[var(--border)] last:border-0 hover:bg-[var(--bg-secondary)]',
  td: 'px-3 py-2.5 align-top',
  link: 'font-medium text-primary hover:underline',
};

/** The same look for a `DataTable`: spread it into the table's props. */
export const T_DATA_TABLE = {
  className: T.wrap,
  tableClassName: T.table,
  headClassName: T.head,
  rowClassName: T.row,
} as const;

/** The loading, error and empty rows of a table. Returns null when there are rows. */
export function TableState({
  colSpan,
  loading,
  error,
  empty,
  emptyText = 'Nothing here yet.',
}: {
  colSpan: number;
  loading?: boolean;
  error?: unknown;
  empty?: boolean;
  emptyText?: ReactNode;
}) {
  if (loading) {
    return (
      <tr>
        <td colSpan={colSpan}>
          <Loading />
        </td>
      </tr>
    );
  }
  if (error) {
    return (
      <tr>
        <td colSpan={colSpan} className="px-4 py-6 text-center text-sm text-red-600">
          {errMsg(error, 'Could not load')}
        </td>
      </tr>
    );
  }
  if (empty) {
    return (
      <tr>
        <td colSpan={colSpan} className="px-4 py-10 text-center text-sm text-[var(--text-muted)]">
          {emptyText}
        </td>
      </tr>
    );
  }
  return null;
}

export function Pager({
  page,
  pages,
  total,
  limit,
  onPage,
  onLimit,
}: {
  page: number;
  pages: number;
  total: number;
  limit: number;
  onPage: (p: number) => void;
  onLimit?: (l: number) => void;
}) {
  if (total === 0) return null;
  return (
    <Pagination
      currentPage={page}
      totalPages={Math.max(1, pages)}
      onPageChange={onPage}
      totalItems={total}
      pageSize={limit}
      onPageSizeChange={onLimit}
      pageSizeOptions={PAGER_SIZES}
      className="mt-3"
    />
  );
}

/** The page sizes Pager offers; a page size kept in the address must be one of these. */
export const PAGER_SIZES = [25, 50, 100, 200];

// ── Filters ──────────────────────────────────────────────────────────────

export function useDebounced<T>(value: T, ms = 350): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function SearchBox({
  value,
  onChange,
  placeholder = 'Search…',
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    // Full width on a phone; never wider than its row
    <div className={cn('relative max-w-full max-sm:w-full', className)}>
      <Search className="pointer-events-none absolute top-2.5 left-2.5 h-4 w-4 text-[var(--text-muted)]" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-9 w-full rounded-lg border border-[var(--border)] bg-white pr-3 pl-8 text-sm"
      />
    </div>
  );
}

/** A filter dropdown where an empty value means "all". */
export function FilterSelect({
  value,
  onChange,
  options,
  placeholder,
  className,
  searchable,
}: {
  value: string;
  onChange: (v: string) => void;
  options: Array<{ value: string; label: string }>;
  placeholder: string;
  className?: string;
  searchable?: boolean;
}) {
  return (
    // On a phone it stretches to fill its line of a wrapping filter row
    <div className={cn('w-48 max-w-full max-sm:grow', className)}>
      <Select
        size="sm"
        value={value}
        onChange={onChange}
        options={options}
        placeholder={placeholder}
        clearable
        searchable={searchable ?? options.length > 8}
      />
    </div>
  );
}

/** Enum values as dropdown options, with readable labels. */
export function enumOptions<V extends string>(
  values: readonly V[],
  labels?: Partial<Record<V, string>>,
) {
  return values.map((v) => ({ value: v, label: labels?.[v] ?? humanise(v) }));
}

/** Sources as filter options (shared and cached across the console). */
export function useSourceOptions(routeId?: string) {
  const { data } = useQuery({
    queryKey: [XJ, 'source-options'],
    queryFn: () => xjService.sources(),
    staleTime: 60_000,
  });
  return (data ?? [])
    .filter((s) => !routeId || s.routeId === routeId)
    .map((s) => ({ value: s.id, label: `${s.displayName} (${s.key})` }));
}

export function useRouteOptions() {
  const { data } = useQuery({
    queryKey: [XJ, 'route-options'],
    queryFn: () => xjService.routes(),
    staleTime: 60_000,
  });
  return (data ?? []).map((r) => ({ value: r.id, label: `${r.key} — ${r.name}` }));
}

// ── Actions ──────────────────────────────────────────────────────────────

interface ActOptions<R> {
  /** Ask first (a branded confirm dialog). */
  confirm?: ConfirmOptions;
  /** Toast on success (text, or built from the result). */
  success?: string | ((result: R) => string);
  /** Refresh every console query afterwards (default true). */
  refresh?: boolean;
}

/**
 * One way to run an action from a button: confirm, call, toast, refresh.
 * `busy` names the action in flight, so its button can show a spinner.
 */
export function useAct() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const act = useCallback(
    async <R,>(
      key: string,
      fn: () => Promise<R>,
      opts: ActOptions<R> = {},
    ): Promise<R | undefined> => {
      if (opts.confirm && !(await confirmDialog(opts.confirm))) return undefined;
      setBusy(key);
      try {
        const result = await fn();
        if (opts.success) {
          showToast.success(
            typeof opts.success === 'function' ? opts.success(result) : opts.success,
          );
        }
        if (opts.refresh !== false) await qc.invalidateQueries({ queryKey: [XJ] });
        return result;
      } catch (e) {
        showToast.error(errMsg(e));
        return undefined;
      } finally {
        setBusy(null);
      }
    },
    [qc],
  );
  return { act, busy };
}

/**
 * Follow a background bulk job a page started: when it ends, refresh the
 * records and say how it went (the Bulk jobs list keeps the history).
 */
export function useWatchBulkJob(): (jobId: string) => void {
  const qc = useQueryClient();
  const [jobId, setJobId] = useState<string | null>(null);
  useQuery({
    queryKey: [XJ, 'bulk-job', jobId],
    queryFn: async () => {
      const job = await xjService.bulkJob(jobId!);
      if (job.status !== 'QUEUED' && job.status !== 'RUNNING') {
        const counts = `${fmtNum(job.succeeded)} done${job.failed ? `, ${fmtNum(job.failed)} failed (the reasons are in Bulk jobs, below the warehouse list)` : ''}`;
        if (job.status === 'DONE') showToast.success(`Bulk ${job.action} finished: ${counts}`);
        else
          showToast.error(job.error ?? `Bulk ${job.action} ${job.status.toLowerCase()}: ${counts}`);
        setJobId(null);
        void qc.invalidateQueries({ queryKey: [XJ] });
      }
      return job;
    },
    enabled: Boolean(jobId),
    refetchInterval: (q) => {
      // Not allowed to read it, or it failed: the Bulk jobs list keeps the outcome.
      if (q.state.status === 'error') return false;
      const status = q.state.data?.status;
      return !status || status === 'QUEUED' || status === 'RUNNING' ? 3_000 : false;
    },
  });
  return setJobId;
}

/** The caller's console permissions (super-admins hold all of them). */
export function useCan() {
  const { can, isSuperAdmin } = usePermissions();
  return { can, isSuperAdmin };
}

// ── Values ───────────────────────────────────────────────────────────────

export function JsonBlock({ value, maxHeight = 420 }: { value: unknown; maxHeight?: number }) {
  return (
    <pre
      className="overflow-auto rounded-lg bg-[var(--bg-secondary)] p-3 font-mono text-xs leading-relaxed text-[var(--text)]"
      style={{ maxHeight }}
    >
      {value === undefined || value === null ? '—' : JSON.stringify(value, null, 2)}
    </pre>
  );
}

/** A value from a diff or a record, short enough for a table cell. */
export function ValueText({ value, max = 160 }: { value: unknown; max?: number }) {
  if (value === null || value === undefined || value === '') {
    return <span className="text-[var(--text-muted)]">—</span>;
  }
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  const plain = htmlToText(text);
  return (
    <Tooltip content={plain.length > max ? plain.slice(0, 2000) : undefined} inline>
      <span className="break-words">{plain.length > max ? `${plain.slice(0, max)}…` : plain}</span>
    </Tooltip>
  );
}

/** A field-level diff ({ field: { before, after } }) as a table. */
export function DiffTable({ diff }: { diff: Record<string, unknown> | null | undefined }) {
  const entries = Object.entries(diff ?? {});
  if (entries.length === 0)
    return <p className="text-sm text-[var(--text-muted)]">No field changes.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-left text-[var(--text-secondary)]">
            <th className="py-1 pr-3 font-medium">Field</th>
            <th className="py-1 pr-3 font-medium">Before</th>
            <th className="py-1 font-medium">After</th>
          </tr>
        </thead>
        <tbody>
          {entries.map(([field, raw]) => {
            const change =
              raw && typeof raw === 'object' && ('before' in raw || 'after' in raw)
                ? (raw as { before?: unknown; after?: unknown })
                : { after: raw };
            return (
              <tr key={field} className="border-t border-[var(--border)]">
                <td className="py-1.5 pr-3 font-mono whitespace-nowrap">{field}</td>
                <td className="py-1.5 pr-3 text-red-700">
                  <ValueText value={change.before} />
                </td>
                <td className="py-1.5 text-emerald-700">
                  <ValueText value={change.after} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** A form row: label, control, hint. */
export function Field({
  label,
  hint,
  children,
  className,
  as: Tag = 'label',
}: {
  label: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
  /**
   * `div` around an upload area (components/ui/FileUpload): inside a label every click on it
   * would also go to its hidden file input, opening the picker twice.
   */
  as?: 'label' | 'div';
}) {
  return (
    <Tag className={cn('block', className)}>
      <span className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-[var(--text-muted)]">{hint}</span>}
    </Tag>
  );
}

export const inputCls =
  'h-9 w-full rounded-lg border border-[var(--border)] bg-white px-3 text-sm disabled:bg-[var(--bg-secondary)] disabled:text-[var(--text-muted)]';

/**
 * A text or number field in a filter row, `width` wide (13 Nov 2026).
 * `inputCls` carries `w-full` for forms, and a width added to it as plain text
 * lost to it, so every filter field took a whole line. On a phone the field
 * stretches to fill its line, as FilterSelect does.
 */
export function filterInputCls(width: string): string {
  return cn(inputCls, width, 'max-w-full max-sm:grow');
}
export const textareaCls =
  'w-full rounded-lg border border-[var(--border)] bg-white px-3 py-2 text-sm disabled:bg-[var(--bg-secondary)]';

/** The "x of y selected" bar for a table with checkboxes and select-all-across-filter. */
export function SelectionBar({
  count,
  allMatching,
  total,
  allOnPage,
  onSelectAll,
  onClear,
  children,
}: {
  count: number;
  allMatching: boolean;
  total: number;
  allOnPage: boolean;
  onSelectAll: () => void;
  onClear: () => void;
  children: ReactNode;
}) {
  return (
    <div className="border-primary/30 bg-primary/5 sticky top-0 z-20 flex flex-wrap items-center gap-3 rounded-lg border px-4 py-2.5 shadow-sm">
      <span className="text-sm font-semibold text-[var(--text)]">
        {allMatching ? `All ${fmtNum(total)} matching selected` : `${fmtNum(count)} selected`}
      </span>
      {!allMatching && allOnPage && total > count && (
        <button
          type="button"
          onClick={onSelectAll}
          className="text-primary text-sm font-medium underline-offset-2 hover:underline"
        >
          Select all {fmtNum(total)} matching the filter
        </button>
      )}
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {children}
        <button
          type="button"
          onClick={onClear}
          className="text-sm text-[var(--text-secondary)] hover:text-[var(--text)]"
        >
          Clear
        </button>
      </div>
    </div>
  );
}

/** A plain checkbox for table rows. */
export function Check({
  checked,
  onChange,
  label,
  indeterminate,
  disabled,
}: {
  checked: boolean;
  onChange: (on: boolean) => void;
  label: string;
  indeterminate?: boolean;
  disabled?: boolean;
}) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={checked}
      disabled={disabled}
      ref={(el) => {
        if (el) el.indeterminate = Boolean(indeterminate) && !checked;
      }}
      onChange={(e) => onChange(e.target.checked)}
      className="accent-primary h-4 w-4 cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
    />
  );
}

/** Pill tabs driven by counts ("Staged 12"). */
export function CountTabs<K extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: Array<{ key: K; label: string; count?: number }>;
  value: K;
  onChange: (k: K) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1 rounded-lg bg-[var(--bg-tertiary)] p-1">
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          onClick={() => onChange(t.key)}
          className={cn(
            'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
            value === t.key
              ? 'bg-white text-[var(--text)] shadow-sm'
              : 'text-[var(--text-secondary)] hover:text-[var(--text)]',
          )}
        >
          {t.label}
          {t.count !== undefined && (
            <span className="ml-1.5 text-xs text-[var(--text-muted)]">{fmtNum(t.count)}</span>
          )}
        </button>
      ))}
    </div>
  );
}

/** Save a blob the browser received as a file. */
export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * The public page of a job. Without a slug it's the job's console page:
 * /jobs/{id} would be read as a search for the id.
 */
export function jobHref(slug: string | null | undefined, id: string): string {
  return slug ? `/jobs/${slug}` : ROUTES.SUPER_ADMIN.JOB_DETAIL(id);
}
