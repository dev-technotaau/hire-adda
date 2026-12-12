'use client';

/**
 * Live (11 Dec 2026): the last hour minute by minute, by feature, and the
 * newest events, refreshed every 15 seconds while the tab is open (pause it
 * to read). Events reach the API in batches every 10 seconds from each
 * website server, so the newest minute fills in as they arrive.
 */
import { Pause, Play } from 'lucide-react';
import Button from '@/components/ui/Button';
import { Kpi, Panel, StatusPill, TrendChart, fmtNum } from '@/components/super-admin/visits/viz';
import type { AgentChannel, AgentEventRow, AgentLive } from '@/types/ai-agents';
import {
  CHANNELS,
  CHANNEL_COLOUR,
  CHANNEL_LABEL,
  doorLabel,
  fmtDuration,
  kindLabel,
  outcomeLabel,
  outcomeTone,
  reasonLabel,
} from './labels';

/** What an event was about, in a few words */
export function eventSubject(e: AgentEventRow): string {
  if (e.channel === 'search') return e.question ?? doorLabel(e.door);
  if (e.channel === 'markdown') return e.path ?? '—';
  if (e.channel === 'mcp') return [e.method, e.tool].filter(Boolean).join(' · ') || '—';
  return doorLabel(e.door);
}

const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

export default function Live({
  data,
  paused,
  onTogglePause,
  updatedAt,
}: {
  data: AgentLive;
  paused: boolean;
  onTogglePause: () => void;
  updatedAt: number;
}) {
  const busiest = CHANNELS.reduce(
    (best, c) => {
      const n = data.series.points.reduce((s, p) => s + Number(p[c] ?? 0), 0);
      return n > best.n ? { c, n } : best;
    },
    { c: null as AgentChannel | null, n: 0 },
  );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
        <span role="status" aria-live="polite">
          {paused ? 'Paused' : 'Refreshing every 15 seconds'} · updated{' '}
          {new Date(updatedAt).toLocaleTimeString('en-IN')}
        </span>
        <Button
          variant="outline"
          size="sm"
          onClick={onTogglePause}
          leftIcon={
            paused ? (
              <Play className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Pause className="h-4 w-4" aria-hidden="true" />
            )
          }
        >
          {paused ? 'Resume' : 'Pause'}
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Kpi label="Last hour" value={fmtNum(data.lastHour)} sub="every feature" />
        <Kpi label="Last 5 minutes" value={fmtNum(data.lastFiveMinutes)} />
        <Kpi
          label="Busiest feature"
          value={busiest.c ? CHANNEL_LABEL[busiest.c] : '—'}
          sub={busiest.c ? `${fmtNum(busiest.n)} in the hour` : 'nothing yet'}
        />
      </div>
      <Panel title="The last hour" note="Minute by minute, India time">
        <TrendChart
          data={data.series.points.map((p) => ({ ...p, label: String(p.bucket) }))}
          xKey="label"
          height={220}
          series={CHANNELS.map((c) => ({
            key: c,
            name: CHANNEL_LABEL[c],
            colour: CHANNEL_COLOUR[c],
          }))}
        />
      </Panel>
      <Panel title="Newest events" note="The last 30, newest first">
        {data.latest.length === 0 ? (
          <p className="py-8 text-center text-sm text-[var(--text-muted)]">
            Nothing in the last hour.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {data.latest.map((e) => (
              <li key={e.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2 text-sm">
                <span className="w-20 shrink-0 text-xs text-[var(--text-muted)] tabular-nums">
                  {timeOf(e.at)}
                </span>
                <span className="w-36 shrink-0 text-xs font-medium text-[var(--text-secondary)]">
                  {CHANNEL_LABEL[e.channel]}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[var(--text)]">{eventSubject(e)}</span>
                  <span className="text-xs text-[var(--text-muted)]">
                    {e.agent} · {kindLabel(e.agentKind)}
                    {e.reason ? ` · ${reasonLabel(e.reason)}` : ''}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <StatusPill tone={outcomeTone(e.outcome)}>{outcomeLabel(e.outcome)}</StatusPill>
                  <span className="w-14 text-right text-xs text-[var(--text-muted)] tabular-nums">
                    {fmtDuration(e.durationMs)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
