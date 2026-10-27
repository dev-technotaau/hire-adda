'use client';

import {
  AlertTriangle,
  Briefcase,
  CalendarClock,
  CheckCircle2,
  Circle,
  ClipboardList,
  EyeOff,
  FileText,
  ListOrdered,
  MessageSquare,
  Phone,
  Plus,
  Search,
  Send,
  Star,
  StickyNote,
  ThumbsUp,
  Upload,
  UserCheck,
  UserMinus,
  UserPlus,
  XCircle,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { AssistedEvent } from '@/services/assisted-hiring.service';
import { FEEDBACK_META, fmtDate, fmtDateTime, fmtShort } from './shared';

/**
 * A request's history, oldest first. Messages read as a conversation (our
 * side on the right); internal notes are marked for the team; everything
 * else is one line saying what happened, with the note that came with it.
 */

type Audience = 'employer' | 'staff';

const BRIEF_FIELD: Record<string, string> = {
  roleTitle: 'role',
  requirementText: 'description',
  preferredSkills: 'skills',
  preferredLocation: 'location',
  budgetRange: 'budget',
  noticePeriod: 'notice period',
  contactPhone: 'phone',
};

const FROM_LABEL: Record<string, string> = {
  HIRE_ADDA: 'a Hire Adda candidate',
  LIBRARY: 'from the CV library',
  MANUAL: 'entered by hand',
};

const ICON: Record<string, LucideIcon> = {
  REQUEST_OPENED: ClipboardList,
  CREATED: ClipboardList,
  BRIEF_SUBMITTED: FileText,
  BRIEF_UPDATED: FileText,
  CALL_PREFERENCES: CalendarClock,
  CLAIMED: UserCheck,
  ASSIGNED: UserCheck,
  UNASSIGNED: UserMinus,
  CALL_SCHEDULED: Phone,
  CALL_RESCHEDULED: Phone,
  CALL_HELD: Phone,
  CALL_NO_SHOW: Phone,
  SOURCING_STARTED: Search,
  PROFILE_ADDED: UserPlus,
  PROFILE_UPDATED: FileText,
  PROFILES_REORDERED: ListOrdered,
  CV_UPLOADED: Upload,
  PROFILE_REMOVED: UserMinus,
  DELIVERED: Send,
  MORE_REQUESTED: Plus,
  FEEDBACK: ThumbsUp,
  COMPLETED: CheckCircle2,
  RATED: Star,
  CANCELLED: XCircle,
  EXTENDED: CalendarClock,
  JOB_LINKED: Briefcase,
  JOB_UNLINKED: Briefcase,
  SLA_OVERDUE: AlertTriangle,
};

const str = (v: unknown) => (typeof v === 'string' ? v : null);
const num = (v: unknown) => (typeof v === 'number' ? v : null);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** What happened, in a sentence, and any details listed under it. */
function describe(e: AssistedEvent, audience: Audience): { text: string; details?: string[] } {
  const d = e.data ?? {};
  const who = e.actorName;
  switch (e.action) {
    case 'REQUEST_OPENED': {
      const days = num(d.validityDays);
      return { text: `Request opened${days ? `, valid for ${plural(days, 'day')}` : ''}` };
    }
    case 'CREATED': {
      const days = num(d.validityDays);
      const valid = days ? `, valid for ${plural(days, 'day')}` : '';
      return {
        text:
          audience === 'employer'
            ? `Hire Adda opened this request for your company${valid}`
            : `${who} opened this request by hand${valid}`,
      };
    }
    case 'BRIEF_SUBMITTED':
      return { text: `${who} sent the brief` };
    case 'BRIEF_UPDATED': {
      const fields = Array.isArray(d.fields)
        ? (d.fields as unknown[]).map((f) => BRIEF_FIELD[String(f)] ?? String(f))
        : [];
      return { text: `${who} updated the brief${fields.length ? `: ${fields.join(', ')}` : ''}` };
    }
    case 'CALL_PREFERENCES': {
      const times = Array.isArray(d.times) ? (d.times as unknown[]).map(String) : [];
      return {
        text: times.length
          ? `${who} suggested times for the call`
          : `${who} cleared their suggested times`,
        details: times.map((t) => fmtDateTime(t)),
      };
    }
    case 'CLAIMED':
      return {
        text: audience === 'employer' ? `${who} is your specialist` : `${who} took the request`,
      };
    case 'ASSIGNED': {
      const to = str(d.to) ?? 'a specialist';
      const from = str(d.from);
      return {
        text:
          audience === 'employer'
            ? `Your specialist is now ${to}`
            : `${who} assigned it to ${to}${from ? ` (was ${from})` : ''}`,
      };
    }
    case 'UNASSIGNED':
      return { text: `${who} unassigned ${str(d.from) ?? 'the specialist'}` };
    case 'CALL_SCHEDULED':
    case 'CALL_RESCHEDULED': {
      const at = str(d.callAt);
      const mins = num(d.durationMinutes);
      const verb = e.action === 'CALL_SCHEDULED' ? 'Call booked for' : 'Call moved to';
      return {
        text: at ? `${verb} ${fmtDateTime(at)}${mins ? ` (${mins} min)` : ''}` : verb,
      };
    }
    case 'CALL_HELD':
      return { text: 'Requirement call held' };
    case 'CALL_NO_SHOW':
      return {
        text:
          audience === 'employer'
            ? 'The call was missed: your specialist will book a new time'
            : `${who} recorded a no-show`,
      };
    case 'SOURCING_STARTED':
      return { text: 'Sourcing started' };
    case 'PROFILE_ADDED': {
      const from = FROM_LABEL[str(d.from) ?? ''];
      return {
        text: `${who} shortlisted ${str(d.candidateName) ?? 'a candidate'}${from ? ` (${from})` : ''}`,
      };
    }
    case 'PROFILE_UPDATED':
      return { text: `${who} edited ${str(d.candidateName) ?? 'a profile'}` };
    case 'PROFILES_REORDERED':
      return { text: `${who} reordered the shortlist` };
    case 'CV_UPLOADED':
      return { text: `${who} uploaded a CV${str(d.fileName) ? `: ${str(d.fileName)}` : ''}` };
    case 'PROFILE_REMOVED':
      return {
        text: `${who} removed ${str(d.candidateName) ?? 'a profile'} from the shortlist`,
      };
    case 'DELIVERED': {
      const count = num(d.count) ?? 0;
      const batch = num(d.batch) ?? 1;
      const names = Array.isArray(d.candidates) ? (d.candidates as unknown[]).map(String) : [];
      return {
        text: `${plural(count, 'profile')} delivered${batch > 1 ? ` (batch ${batch})` : ''}`,
        details: names.length ? [names.join(', ')] : undefined,
      };
    }
    case 'MORE_REQUESTED':
      return { text: `${who} asked for more profiles` };
    case 'FEEDBACK': {
      const name = str(d.candidateName) ?? 'a candidate';
      const status = str(d.status);
      const label = status ? FEEDBACK_META[status as keyof typeof FEEDBACK_META]?.label : null;
      return {
        text: label
          ? `${who} marked ${name} as ${label.toLowerCase()}`
          : `${who} cleared their feedback on ${name}`,
      };
    }
    case 'COMPLETED': {
      if (d.automatic) return { text: 'Completed automatically after delivery' };
      const rating = num(d.rating);
      if (e.actor === 'EMPLOYER') {
        return { text: `${who} closed the request${rating ? `, rating it ${rating}/5` : ''}` };
      }
      return { text: `${who} marked the request completed` };
    }
    case 'RATED':
      return { text: `${who} rated the service ${num(d.rating) ?? '?'}/5` };
    case 'CANCELLED':
      return { text: `Request cancelled${d.refunded ? ' after a full refund' : ''}` };
    case 'EXTENDED': {
      const days = num(d.days);
      const to = str(d.to);
      return {
        text: `Validity extended${days ? ` by ${plural(days, 'day')}` : ''}${to ? ` to ${fmtDate(to)}` : ''}`,
      };
    }
    case 'JOB_LINKED':
      return { text: `Job post linked: ${str(d.title) ?? 'a job'}` };
    case 'JOB_UNLINKED':
      return { text: `${who} unlinked the job post` };
    case 'SLA_OVERDUE':
      return { text: 'Validity ended before delivery' };
    default:
      return { text: e.action.toLowerCase().replace(/_/g, ' ') };
  }
}

export default function EventFeed({
  events,
  audience,
  emptyText = 'Nothing yet.',
}: {
  events: AssistedEvent[];
  audience: Audience;
  emptyText?: string;
}) {
  if (events.length === 0) {
    return <p className="py-6 text-center text-sm text-[var(--text-muted)]">{emptyText}</p>;
  }
  const ourSide = audience === 'employer' ? 'EMPLOYER' : 'STAFF';

  return (
    <ol className="space-y-3">
      {events.map((e) => {
        if (e.action === 'MESSAGE') {
          const ours = e.actor === ourSide;
          return (
            <li key={e.id} className={cn('flex', ours ? 'justify-end' : 'justify-start')}>
              <div
                className={cn(
                  'max-w-[85%] rounded-2xl px-4 py-2.5 text-sm shadow-sm',
                  ours
                    ? 'bg-primary rounded-br-sm text-white'
                    : 'rounded-bl-sm border border-[var(--border)] bg-[var(--bg-secondary)] text-[var(--text)]',
                )}
              >
                <p
                  className={cn(
                    'mb-0.5 flex items-center gap-1.5 text-xs font-medium',
                    ours ? 'text-white/80' : 'text-[var(--text-muted)]',
                  )}
                >
                  <MessageSquare className="h-3 w-3" />
                  {e.mine ? 'You' : e.actorName} · {fmtShort(e.createdAt)}
                </p>
                <p className="break-words whitespace-pre-wrap">{e.body}</p>
              </div>
            </li>
          );
        }

        if (e.action === 'NOTE') {
          return (
            <li
              key={e.id}
              className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
            >
              <p className="mb-0.5 flex items-center gap-1.5 text-xs font-medium text-amber-800">
                <StickyNote className="h-3 w-3" /> Internal note · {e.actorName} ·{' '}
                {fmtShort(e.createdAt)}
              </p>
              <p className="break-words whitespace-pre-wrap">{e.body}</p>
            </li>
          );
        }

        const { text, details } = describe(e, audience);
        const Icon = ICON[e.action] ?? Circle;
        const teamOnly = audience === 'staff' && e.visibleToEmployer === false;
        return (
          <li key={e.id} className="flex items-start gap-3">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--bg-tertiary)] text-[var(--text-muted)]">
              <Icon className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm text-[var(--text)]">
                {text}
                {teamOnly && (
                  <span className="ml-2 inline-flex items-center gap-1 align-middle text-xs text-[var(--text-muted)]">
                    <EyeOff className="h-3 w-3" /> team only
                  </span>
                )}
              </p>
              {details?.map((line, i) => (
                <p key={`${i}:${line}`} className="text-xs text-[var(--text-muted)]">
                  {line}
                </p>
              ))}
              {e.body && (
                <p className="mt-1 border-l-2 border-[var(--border)] pl-2 text-sm break-words whitespace-pre-wrap text-[var(--text-secondary)]">
                  {e.body}
                </p>
              )}
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">{fmtShort(e.createdAt)}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
