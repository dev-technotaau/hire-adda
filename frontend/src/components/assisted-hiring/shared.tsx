'use client';

import {
  CheckCircle2,
  ClipboardList,
  FileText,
  Phone,
  Search,
  Send,
  Star,
  XCircle,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import { cn, formatDate } from '@/lib/utils';
import type {
  AssistedCall,
  AssistedHiringStatus,
  AssistedProfileFeedback,
  AssistedSummary,
} from '@/services/assisted-hiring.service';

/**
 * Pieces both sides of Assisted Hiring share: how a status reads, the dated
 * progress steps, the star rating and the employer's feedback on a profile.
 */

type BadgeVariant = 'success' | 'warning' | 'error' | 'info' | 'neutral' | 'secondary' | 'accent';

export const STATUS_META: Record<
  AssistedHiringStatus,
  { label: string; employerLabel: string; variant: BadgeVariant }
> = {
  PENDING: { label: 'Pending', employerLabel: 'Getting started', variant: 'neutral' },
  CALL_SCHEDULED: { label: 'Call booked', employerLabel: 'Call booked', variant: 'info' },
  IN_PROGRESS: { label: 'Sourcing', employerLabel: 'Finding candidates', variant: 'warning' },
  DELIVERED: { label: 'Delivered', employerLabel: 'Profiles delivered', variant: 'success' },
  COMPLETED: { label: 'Completed', employerLabel: 'Completed', variant: 'secondary' },
  CANCELLED: { label: 'Cancelled', employerLabel: 'Cancelled', variant: 'error' },
};

export const STATUS_OPTIONS = (Object.keys(STATUS_META) as AssistedHiringStatus[]).map((s) => ({
  value: s,
  label: STATUS_META[s].label,
}));

export function AssistedStatusBadge({
  status,
  audience = 'staff',
  size,
}: {
  status: AssistedHiringStatus;
  audience?: 'employer' | 'staff';
  size?: 'sm' | 'md';
}) {
  const meta = STATUS_META[status];
  return (
    <Badge variant={meta.variant} size={size}>
      {audience === 'employer' ? meta.employerLabel : meta.label}
    </Badge>
  );
}

export const fmtDate = (d: string | null | undefined) => (d ? formatDate(d, 'd MMM yyyy') : '—');
export const fmtDateTime = (d: string | null | undefined) =>
  d ? formatDate(d, "EEE, d MMM yyyy 'at' h:mm a") : '—';
export const fmtShort = (d: string | null | undefined) =>
  d ? formatDate(d, 'd MMM, h:mm a') : '—';

/** What happens next on a request, in a line, as the company reads it. */
export function employerNextStep(r: AssistedSummary): string {
  switch (r.status) {
    case 'PENDING':
      return r.briefSubmitted
        ? 'Your specialist will book the requirement call'
        : (r.rolesCount ?? 1) > 1
          ? `Send us the brief for each of your ${r.rolesCount} roles`
          : 'Send us the brief for the role';
    case 'CALL_SCHEDULED':
      return r.callScheduledAt ? `Call on ${fmtShort(r.callScheduledAt)}` : 'Call booked';
    case 'IN_PROGRESS':
      return r.deliveredCount > 0
        ? 'Your specialist is finding more candidates'
        : 'Your specialist is finding candidates';
    case 'DELIVERED':
      return `${r.deliveredCount} profile${r.deliveredCount === 1 ? '' : 's'} to review`;
    case 'COMPLETED':
      return `Completed ${fmtDate(r.completedAt)}`;
    case 'CANCELLED':
      return `Cancelled ${fmtDate(r.cancelledAt)}`;
  }
}

/**
 * A stored calendar day (midnight in India) as the date picker's
 * "2026-12-15" (27 Nov 2026: the ISO string's first ten characters are the
 * day before, in UTC, so every save moved the date back a day)
 */
export function dayInIndia(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  // en-CA writes a date as YYYY-MM-DD
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

/** "3 h", "2 d 4 h" for a number of hours (absolute value). */
export function hoursText(hours: number): string {
  const h = Math.abs(hours);
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  if (h < 48) return `${Math.round(h)} h`;
  const days = Math.floor(h / 24);
  const rest = Math.round(h - days * 24);
  return rest ? `${days} d ${rest} h` : `${days} d`;
}

/** A Google Calendar "add event" link for the call. */
export function googleCalendarLink(call: AssistedCall, title: string, details: string): string {
  const start = new Date(call.at);
  const end = new Date(start.getTime() + (call.durationMinutes ?? 30) * 60_000);
  const stamp = (d: Date) =>
    d
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}/, '');
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: title,
    dates: `${stamp(start)}/${stamp(end)}`,
    details: call.meetingLink ? `${details}\n\nJoin: ${call.meetingLink}` : details,
  });
  if (call.meetingLink) params.set('location', call.meetingLink);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

// ── Progress ──────────────────────────────────────────────────────────

export interface ProgressInput {
  status: AssistedHiringStatus;
  createdAt: string;
  briefAt: string | null;
  call: AssistedCall | null;
  sourcingStartedAt: string | null;
  deliveredAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  cancelReason?: string | null;
}

interface Step {
  key: string;
  label: string;
  icon: LucideIcon;
  /** When it happened */
  at: string | null;
  /** Shown under the label when not done */
  pending?: string;
}

/**
 * The request's steps with their dates. A step done out of order (sourcing
 * without a call) leaves the earlier one marked as skipped, not as done.
 */
export function ProgressSteps({
  input,
  audience,
}: {
  input: ProgressInput;
  audience: 'employer' | 'staff';
}) {
  if (input.status === 'CANCELLED') {
    return (
      <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
        <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <p className="font-medium">Cancelled {fmtDate(input.cancelledAt)}</p>
          {input.cancelReason && <p className="mt-0.5 whitespace-pre-wrap">{input.cancelReason}</p>}
        </div>
      </div>
    );
  }
  const call = input.call;
  const callAt = call?.outcome === 'HELD' ? (call.heldAt ?? call.at) : null;
  const steps: Step[] = [
    { key: 'opened', label: 'Request opened', icon: ClipboardList, at: input.createdAt },
    {
      key: 'brief',
      label: audience === 'employer' ? 'Your brief' : 'Brief received',
      icon: FileText,
      at: input.briefAt,
      pending: audience === 'employer' ? 'Fill in the brief' : 'Waiting for the employer',
    },
    {
      key: 'call',
      label: 'Requirement call',
      icon: Phone,
      at: callAt,
      pending:
        call?.outcome === 'NO_SHOW'
          ? 'Missed: to be rebooked'
          : call
            ? `Booked: ${fmtShort(call.at)}`
            : 'To be booked',
    },
    {
      key: 'sourcing',
      label: 'Sourcing',
      icon: Search,
      at: input.sourcingStartedAt,
      pending: 'Starts after the call',
    },
    { key: 'delivered', label: 'Profiles delivered', icon: Send, at: input.deliveredAt },
    { key: 'completed', label: 'Completed', icon: CheckCircle2, at: input.completedAt },
  ];
  const lastDone = steps.reduce((acc, s, i) => (s.at ? i : acc), -1);

  return (
    <ol className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {steps.map((s, i) => {
        const Icon = s.icon;
        const done = Boolean(s.at);
        const skipped = !done && i < lastDone;
        const current = !done && i === lastDone + 1;
        return (
          <li key={s.key} className="flex items-start gap-2">
            <span
              className={cn(
                'flex h-8 w-8 shrink-0 items-center justify-center rounded-full',
                done && 'bg-emerald-500 text-white',
                current && 'bg-primary text-white',
                !done && !current && 'bg-[var(--bg-tertiary)] text-[var(--text-muted)]',
              )}
            >
              <Icon className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span
                className={cn(
                  'block text-xs font-medium',
                  done || current ? 'text-[var(--text)]' : 'text-[var(--text-muted)]',
                )}
              >
                {s.label}
              </span>
              <span className="block text-xs text-[var(--text-muted)]">
                {done ? fmtDate(s.at) : skipped ? 'Skipped' : current ? (s.pending ?? 'Next') : ''}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

// ── Rating ────────────────────────────────────────────────────────────

export function StarRating({
  value,
  onChange,
  size = 'md',
}: {
  value: number;
  onChange?: (value: number) => void;
  size?: 'sm' | 'md';
}) {
  const cls = size === 'sm' ? 'h-4 w-4' : 'h-7 w-7';
  if (!onChange) {
    return (
      <span className="inline-flex items-center gap-0.5" aria-label={`${value} out of 5`}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Star
            key={n}
            className={cn(cls, n <= value ? 'fill-amber-400 text-amber-400' : 'text-slate-300')}
          />
        ))}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1" role="radiogroup" aria-label="Rating">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${n} star${n === 1 ? '' : 's'}`}
          onClick={() => onChange(n)}
          className="focus-visible:ring-primary rounded p-0.5 transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:outline-none"
        >
          <Star
            className={cn(cls, n <= value ? 'fill-amber-400 text-amber-400' : 'text-slate-300')}
          />
        </button>
      ))}
    </span>
  );
}

// ── The employer's feedback on a profile ──────────────────────────────

export const FEEDBACK_META: Record<
  AssistedProfileFeedback,
  { label: string; variant: BadgeVariant }
> = {
  INTERESTED: { label: 'Interested', variant: 'info' },
  NOT_A_FIT: { label: 'Not a fit', variant: 'neutral' },
  HIRED: { label: 'Hired', variant: 'success' },
};

export function FeedbackBadge({ status }: { status: AssistedProfileFeedback | null }) {
  if (!status) return null;
  const meta = FEEDBACK_META[status];
  return (
    <Badge variant={meta.variant} size="sm">
      {meta.label}
    </Badge>
  );
}

/** A labelled value in a details grid. */
export function Field({
  label,
  children,
  multiline,
  className,
}: {
  label: string;
  children: React.ReactNode;
  multiline?: boolean;
  className?: string;
}) {
  return (
    <div className={className}>
      <p className="text-xs font-medium tracking-wide text-[var(--text-muted)] uppercase">
        {label}
      </p>
      <div
        className={cn(
          'mt-1 text-sm break-words text-[var(--text)]',
          multiline && 'whitespace-pre-wrap',
        )}
      >
        {children}
      </div>
    </div>
  );
}
