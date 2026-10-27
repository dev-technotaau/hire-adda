'use client';

import {
  Ban,
  Crown,
  KeyRound,
  LogOut,
  MailPlus,
  MailX,
  PauseCircle,
  PlayCircle,
  RotateCcw,
  ShieldCheck,
  Undo2,
  UserCheck,
  UserMinus,
  UserPlus,
  UserX,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { permissionLabel, roleLabel } from '@/constants/team-permissions';

/** One history row, as the employer and super-admin APIs both give it. */
export interface FeedItem {
  id: string;
  action: string;
  createdAt: string;
  actor: { name: string; email?: string | null } | null;
  /** Hire Adda's support team did it */
  byPlatform?: boolean;
  target: { name: string; email?: string | null } | null;
  data: Record<string, unknown> | null;
}

type Tone = 'green' | 'red' | 'amber' | 'blue' | 'slate' | 'violet';

const LOOK: Record<string, { icon: LucideIcon; tone: Tone }> = {
  INVITE_SENT: { icon: MailPlus, tone: 'blue' },
  INVITE_RESENT: { icon: RotateCcw, tone: 'blue' },
  INVITE_UPDATED: { icon: KeyRound, tone: 'slate' },
  INVITE_REVOKED: { icon: MailX, tone: 'slate' },
  INVITE_ACCEPTED: { icon: UserCheck, tone: 'green' },
  INVITE_DECLINED: { icon: UserX, tone: 'red' },
  JOIN_REQUEST_APPROVED: { icon: UserPlus, tone: 'green' },
  JOIN_REQUEST_DECLINED: { icon: UserX, tone: 'red' },
  REQUESTER_BLOCKED: { icon: Ban, tone: 'red' },
  REQUESTER_UNBLOCKED: { icon: Undo2, tone: 'slate' },
  MEMBER_ACCESS_CHANGED: { icon: ShieldCheck, tone: 'violet' },
  MEMBER_SUSPENDED: { icon: PauseCircle, tone: 'amber' },
  MEMBER_REACTIVATED: { icon: PlayCircle, tone: 'green' },
  MEMBER_REMOVED: { icon: UserMinus, tone: 'red' },
  MEMBER_LEFT: { icon: LogOut, tone: 'slate' },
  OWNERSHIP_TRANSFERRED: { icon: Crown, tone: 'amber' },
  PLATFORM_BLOCK_LIFTED: { icon: Undo2, tone: 'slate' },
};

const TONE: Record<Tone, string> = {
  green: 'bg-emerald-100 text-emerald-700',
  red: 'bg-red-100 text-red-700',
  amber: 'bg-amber-100 text-amber-700',
  blue: 'bg-sky-100 text-sky-700',
  slate: 'bg-[var(--bg-tertiary)] text-[var(--text-secondary)]',
  violet: 'bg-violet-100 text-violet-700',
};

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const list = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];

/** What happened, as a sentence ("Asha invited priya@acme.in as a Recruiter"). */
export function describeTeamActivity(item: FeedItem): { text: string; detail: string | null } {
  const who = item.byPlatform ? "Hire Adda's support team" : (item.actor?.name ?? 'Someone');
  const whom = item.target?.name ?? 'someone';
  const d = item.data ?? {};
  const role = str(d.role);
  const reason = str(d.reason) ?? str(d.note);
  const as = role ? ` as ${/^[aeiou]/i.test(roleLabel(role)) ? 'an' : 'a'} ${roleLabel(role)}` : '';
  switch (item.action) {
    case 'INVITE_SENT':
      return {
        text: `${who} invited ${whom}${as}`,
        detail: str(d.title) ? `Job title: ${d.title}` : null,
      };
    case 'INVITE_RESENT':
      return { text: `${who} sent the invitation to ${whom} again`, detail: null };
    case 'INVITE_UPDATED':
      return { text: `${who} changed the invitation for ${whom}`, detail: changeDetail(d) };
    case 'INVITE_REVOKED':
      return { text: `${who} withdrew the invitation to ${whom}`, detail: reason };
    case 'INVITE_ACCEPTED':
      return { text: `${whom} accepted the invitation and joined${as}`, detail: null };
    case 'INVITE_DECLINED':
      return { text: `${whom} declined the invitation`, detail: reason };
    case 'JOIN_REQUEST_APPROVED':
      return { text: `${who} approved ${whom}'s request to join${as}`, detail: reason };
    case 'JOIN_REQUEST_DECLINED':
      return {
        text: `${who} declined ${whom}'s request to join${d.blocked ? ' and blocked them' : ''}`,
        detail: reason,
      };
    case 'REQUESTER_BLOCKED':
      return { text: `${who} blocked ${whom} from asking to join`, detail: reason };
    case 'REQUESTER_UNBLOCKED':
      return { text: `${who} lifted the block on ${whom}`, detail: reason };
    case 'MEMBER_ACCESS_CHANGED':
      return { text: `${who} changed ${whom}'s access`, detail: changeDetail(d) };
    case 'MEMBER_SUSPENDED':
      return { text: `${who} suspended ${whom}`, detail: reason };
    case 'MEMBER_REACTIVATED':
      return { text: `${who} reactivated ${whom}`, detail: reason };
    case 'MEMBER_REMOVED':
      return {
        text: `${who} removed ${whom} from the team${d.keptOff ? ' and keeps them off it' : ''}`,
        detail: reason,
      };
    case 'PLATFORM_BLOCK_LIFTED':
      return {
        text: `${who} lifted its block on ${whom}: they can be added to the team again`,
        detail: reason,
      };
    case 'MEMBER_LEFT':
      return { text: `${whom} left the team`, detail: reason };
    case 'OWNERSHIP_TRANSFERRED':
      return {
        text: item.byPlatform
          ? `${who} made ${whom} the company's owner`
          : `${who} handed the company over to ${whom}`,
        detail:
          [
            reason,
            d.previousOwnerKept === false ? 'The previous owner left the team.' : null,
            d.autopayStopped
              ? "Autopay on the previous owner's payment method was switched off."
              : null,
          ]
            .filter(Boolean)
            .join(' ') || null,
      };
    default:
      return { text: `${who}: ${item.action.replace(/_/g, ' ').toLowerCase()}`, detail: reason };
  }
}

function changeDetail(d: Record<string, unknown>): string | null {
  const parts: string[] = [];
  const prev = str(d.previousRole);
  const role = str(d.role);
  if (prev && role && prev !== role) parts.push(`${roleLabel(prev)} → ${roleLabel(role)}`);
  const added = list(d.added);
  const removed = list(d.removed);
  if (added.length) parts.push(`+ ${added.map(permissionLabel).join(', ')}`);
  if (removed.length) parts.push(`− ${removed.map(permissionLabel).join(', ')}`);
  if ('title' in d && d.title !== d.previousTitle) {
    parts.push(str(d.title) ? `Job title: ${d.title}` : 'Job title removed');
  }
  if (str(d.reason)) parts.push(`Reason: ${d.reason}`);
  return parts.join(' · ') || null;
}

const dayKey = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

/** The team's history, newest first, grouped by day. */
export default function TeamActivityFeed({
  items,
  showActorEmail = false,
}: {
  items: FeedItem[];
  /** Super-admin: name the admin behind the platform's changes */
  showActorEmail?: boolean;
}) {
  const days: Array<{ day: string; rows: FeedItem[] }> = [];
  for (const item of items) {
    const day = dayKey(item.createdAt);
    const last = days[days.length - 1];
    if (last && last.day === day) last.rows.push(item);
    else days.push({ day, rows: [item] });
  }
  return (
    <div className="space-y-6">
      {days.map((group) => (
        <section key={group.day}>
          <h3 className="mb-3 text-xs font-semibold tracking-wide text-[var(--text-muted)] uppercase">
            {group.day}
          </h3>
          <ol className="relative space-y-4 border-l border-[var(--border)] pl-6">
            {group.rows.map((item) => {
              const look = LOOK[item.action] ?? { icon: ShieldCheck, tone: 'slate' as Tone };
              const Icon = look.icon;
              const { text, detail } = describeTeamActivity(item);
              return (
                <li key={item.id} className="relative">
                  <span
                    className={cn(
                      'absolute top-0 -left-[35px] flex h-7 w-7 items-center justify-center rounded-full ring-4 ring-white',
                      TONE[look.tone],
                    )}
                    aria-hidden="true"
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <p className="text-sm text-[var(--text)]">
                    {text}
                    {item.byPlatform && (
                      <span className="ml-2 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800">
                        Hire Adda support
                      </span>
                    )}
                  </p>
                  {detail && (
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{detail}</p>
                  )}
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    {new Date(item.createdAt).toLocaleTimeString('en-IN', {
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                    {showActorEmail && item.actor?.email
                      ? ` · by ${item.actor.name} (${item.actor.email})`
                      : ''}
                  </p>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}
