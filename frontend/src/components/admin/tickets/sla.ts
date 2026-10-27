import type { SupportTicket } from '@/types/ticket';

/**
 * Service-level state of a ticket, for the queue and the ticket page.
 * The due dates come from the API (help desk settings); this only words
 * them: "Reply in 3h", "Reply 2h overdue", "Resolve in 2d".
 */

export type SlaTone = 'ok' | 'soon' | 'late' | 'met' | 'none';

export interface SlaInfo {
  label: string;
  tone: SlaTone;
  detail: string;
}

const ACTIVE = new Set(['OPEN', 'IN_PROGRESS', 'AWAITING_REPLY']);

/** "45m", "3h", "2d 4h" */
export function shortDuration(ms: number): string {
  const mins = Math.max(1, Math.round(Math.abs(ms) / 60_000));
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  const rest = hours % 24;
  return rest ? `${days}d ${rest}h` : `${days}d`;
}

export function slaInfo(t: SupportTicket, now = Date.now()): SlaInfo {
  if (!ACTIVE.has(t.status)) {
    if (t.firstResponseBreachedAt || t.resolutionBreachedAt) {
      return {
        label: 'Missed',
        tone: 'late',
        detail: 'A service-level target was missed on this ticket',
      };
    }
    return {
      label: t.firstResponseDueAt ? 'Met' : '—',
      tone: t.firstResponseDueAt ? 'met' : 'none',
      detail: '',
    };
  }
  if (!t.firstResponseAt && t.firstResponseDueAt) {
    const due = new Date(t.firstResponseDueAt).getTime();
    const left = due - now;
    if (left < 0) {
      return {
        label: `Reply ${shortDuration(left)} late`,
        tone: 'late',
        detail: `First reply was due ${new Date(due).toLocaleString()}`,
      };
    }
    return {
      label: `Reply in ${shortDuration(left)}`,
      tone: left < 2 * 60 * 60_000 ? 'soon' : 'ok',
      detail: `First reply due ${new Date(due).toLocaleString()}`,
    };
  }
  if (t.status === 'AWAITING_REPLY') {
    return {
      label: 'Waiting on requester',
      tone: 'none',
      detail: 'The clock pauses while we wait for the requester',
    };
  }
  if (t.resolutionDueAt) {
    const due = new Date(t.resolutionDueAt).getTime();
    const left = due - now;
    if (left < 0) {
      return {
        label: `Resolve ${shortDuration(left)} late`,
        tone: 'late',
        detail: `Resolution was due ${new Date(due).toLocaleString()}`,
      };
    }
    return {
      label: `Resolve in ${shortDuration(left)}`,
      tone: left < 4 * 60 * 60_000 ? 'soon' : 'ok',
      detail: `Resolution due ${new Date(due).toLocaleString()}`,
    };
  }
  return { label: '—', tone: 'none', detail: '' };
}

export const SLA_TONE_CLASS: Record<SlaTone, string> = {
  ok: 'text-[var(--success)] bg-[var(--success-light)]',
  soon: 'text-[var(--warning)] bg-[var(--warning-light)]',
  late: 'text-[var(--error)] bg-[var(--error-light)]',
  met: 'text-[var(--text-muted)] bg-[var(--bg-secondary)]',
  none: 'text-[var(--text-muted)] bg-[var(--bg-secondary)]',
};
