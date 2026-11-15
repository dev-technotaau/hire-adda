'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AlarmClock, Clock, Inbox, MonitorDot, ShieldAlert, Users } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import { cn } from '@/lib/utils';
import { OPEN_CONV_PARAM } from '@/lib/wa-open-conv';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaAgentStatus, WaSlaState } from '@/types/whatsapp';

/** Where a chat opens in the inbox */
const INBOX_PATH = '/super-admin/whatsapp';

const DOT: Record<WaAgentStatus, string> = {
  ONLINE: 'bg-emerald-500',
  AWAY: 'bg-amber-500',
  OFFLINE: 'bg-gray-400',
};
const STATUS_LABEL: Record<WaAgentStatus, string> = {
  ONLINE: 'Online',
  AWAY: 'Away',
  OFFLINE: 'Offline',
};

/** "1h 05m", "4m 30s" */
function duration(seconds: number): string {
  if (seconds <= 0) return '0s';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

function SlaBadge({ sla }: { sla: WaSlaState }) {
  if (sla === 'breach') {
    return (
      <Badge variant="error" size="sm">
        Overdue
      </Badge>
    );
  }
  if (sla === 'warn') {
    return (
      <Badge variant="warning" size="sm">
        Due soon
      </Badge>
    );
  }
  return null;
}

function Tile({
  label,
  value,
  icon: Icon,
  tone = 'neutral',
}: {
  label: string;
  value: string | number;
  icon: typeof Inbox;
  tone?: 'neutral' | 'warn' | 'bad';
}) {
  return (
    <div
      className={cn(
        'rounded-xl border bg-white p-4',
        tone === 'bad'
          ? 'border-red-200'
          : tone === 'warn'
            ? 'border-amber-200'
            : 'border-[var(--border)]',
      )}
    >
      <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]">
        <Icon className="h-3.5 w-3.5" aria-hidden="true" /> {label}
      </p>
      <p
        className={cn(
          'mt-1 text-3xl font-bold tabular-nums',
          tone === 'bad'
            ? 'text-red-700'
            : tone === 'warn'
              ? 'text-amber-700'
              : 'text-[var(--text)]',
        )}
      >
        {value}
      </p>
    </div>
  );
}

/**
 * The live queue: chats waiting for a reply (with nobody on them, and with
 * someone), the longest wait, replies at risk or overdue, who is free to
 * answer, and the oldest waits. Refreshed every ten seconds.
 */
export default function WallboardBoard() {
  const { data, isLoading, isError, dataUpdatedAt } = useQuery({
    queryKey: ['wa-wallboard'],
    queryFn: () => svc.getWallboard(),
    refetchInterval: 10_000,
  });
  const w = data?.data;

  if (isLoading) return <p className="text-sm text-[var(--text-muted)]">Loading the queue…</p>;
  if (isError || !w) {
    return <p className="text-sm text-[var(--error)]">The queue could not be loaded.</p>;
  }
  const online = w.agents.filter((a) => a.status === 'ONLINE' && a.isActive).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-[var(--text)]">
            <MonitorDot className="h-6 w-6 text-emerald-600" aria-hidden="true" /> Wallboard
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            The WhatsApp queue now. Updated{' '}
            {new Date(dataUpdatedAt || w.at).toLocaleTimeString('en-IN', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })}
            .
          </p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Tile
          label="Waiting, nobody on it"
          value={w.waitingUnassigned}
          icon={Inbox}
          tone={w.waitingUnassigned > 0 ? 'warn' : 'neutral'}
        />
        <Tile label="Waiting, assigned" value={w.waitingAssigned} icon={Users} />
        <Tile
          label="Longest wait"
          value={duration(w.longestWaitSeconds)}
          icon={Clock}
          tone={w.slaBreached > 0 ? 'bad' : 'neutral'}
        />
        <Tile
          label="Reply due soon"
          value={w.slaAtRisk}
          icon={AlarmClock}
          tone={w.slaAtRisk > 0 ? 'warn' : 'neutral'}
        />
        <Tile
          label="Reply overdue"
          value={w.slaBreached}
          icon={ShieldAlert}
          tone={w.slaBreached > 0 ? 'bad' : 'neutral'}
        />
        <Tile label="Agents online" value={`${online} / ${w.agents.length}`} icon={Users} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="rounded-xl border border-[var(--border)] bg-white">
          <p className="border-b border-[var(--border)] px-4 py-3 text-sm font-semibold text-[var(--text)]">
            Longest waiting
          </p>
          {w.oldest.length === 0 ? (
            <p className="p-4 text-sm text-[var(--text-muted)]">Nobody is waiting for a reply.</p>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {w.oldest.map((c) => (
                <li
                  key={c.conversationId}
                  className="flex flex-wrap items-center gap-2 px-4 py-2.5"
                >
                  <Link
                    href={`${INBOX_PATH}?${OPEN_CONV_PARAM}=${encodeURIComponent(c.conversationId)}`}
                    className="min-w-0 flex-1 truncate text-sm font-medium text-[var(--text)] hover:underline"
                  >
                    {c.contactName}
                  </Link>
                  <SlaBadge sla={c.sla} />
                  <span className="text-xs text-[var(--text-muted)]">
                    {c.assignee ?? 'Nobody yet'}
                  </span>
                  <span className="w-20 text-right text-sm font-semibold text-[var(--text)] tabular-nums">
                    {duration(c.waitingSeconds)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="space-y-4">
          <div className="rounded-xl border border-[var(--border)] bg-white">
            <p className="border-b border-[var(--border)] px-4 py-3 text-sm font-semibold text-[var(--text)]">
              Agents
            </p>
            <ul className="divide-y divide-[var(--border)]">
              {w.agents.map((a) => (
                <li key={a.id} className="flex items-center gap-2 px-4 py-2.5">
                  <span
                    className={cn('h-2 w-2 shrink-0 rounded-full', DOT[a.status])}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1 truncate text-sm text-[var(--text)]">
                    {a.name}
                    {a.isManager && (
                      <span className="ml-1 text-[11px] text-[var(--text-muted)]">manager</span>
                    )}
                  </span>
                  <span className="text-xs text-[var(--text-muted)]">
                    {a.isActive ? STATUS_LABEL[a.status] : 'Out of routing'}
                  </span>
                  <span className="w-14 text-right text-xs text-[var(--text-secondary)] tabular-nums">
                    {a.openChats}
                    {a.maxOpenChats > 0 ? ` / ${a.maxOpenChats}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Tile label="Open chats" value={w.openChats} icon={Inbox} />
            <Tile label="Resolved, last 24h" value={w.last24h.resolved} icon={Inbox} />
            <Tile label="Messages in, last 24h" value={w.last24h.inbound} icon={Inbox} />
            <Tile
              label="Average reply time"
              value={
                w.last24h.avgResponseSeconds == null ? '—' : duration(w.last24h.avgResponseSeconds)
              }
              icon={Clock}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
