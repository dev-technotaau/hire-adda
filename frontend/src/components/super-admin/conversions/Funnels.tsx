'use client';

import { Loader2, TrendingDown } from 'lucide-react';
import { fmtNum, fmtPct } from '@/components/super-admin/resume-insights/Overview';
import { Panel } from '@/components/super-admin/search-insights/Overview';
import { cn } from '@/lib/utils';
import type { FunnelReport, FunnelSummary } from '@/types/conversions';
import { td, th } from './Overview';

const BAR = '#2a78d6';

function fmtDuration(seconds: number | null): string {
  if (seconds === null) return '—';
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.round((seconds / 3600) * 10) / 10}h`;
  return `${Math.round((seconds / 86400) * 10) / 10}d`;
}

/** Every funnel at a glance: pick one to see its steps */
export function FunnelList({
  funnels,
  selected,
  onSelect,
}: {
  funnels: FunnelSummary[];
  selected: string;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {funnels.map((f) => (
        <button
          key={f.id}
          type="button"
          onClick={() => onSelect(f.id)}
          aria-pressed={selected === f.id}
          className={cn(
            'rounded-xl border bg-white p-4 text-left transition-colors hover:border-[var(--primary)]',
            selected === f.id
              ? 'border-[var(--primary)] ring-1 ring-[var(--primary)]'
              : 'border-[var(--border)]',
          )}
        >
          <p className="text-sm font-semibold text-[var(--text)]">{f.label}</p>
          <p className="mt-1 text-2xl font-bold text-[var(--text)] tabular-nums">
            {fmtPct(f.completionRate)}
          </p>
          <p className="text-xs text-[var(--text-secondary)]">
            {fmtNum(f.completed)} of {fmtNum(f.started)} finished
            {f.previousRate !== null && ` · was ${fmtPct(f.previousRate)}`}
          </p>
          {f.biggestDropStep && (
            <p className="mt-2 inline-flex items-center gap-1 text-xs text-[var(--error)]">
              <TrendingDown className="h-3 w-3" aria-hidden="true" />
              Most leave before: {f.biggestDropStep}
            </p>
          )}
        </button>
      ))}
    </div>
  );
}

/** One funnel, step by step: how many reached each, where they left, how long it took */
export function FunnelDetail({ report, loading }: { report?: FunnelReport; loading: boolean }) {
  if (loading && !report) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-white py-12 text-sm text-[var(--text-muted)]">
        <Loader2 className="h-5 w-5 animate-spin" /> Counting…
      </div>
    );
  }
  if (!report) return null;
  const max = Math.max(1, report.started);

  return (
    <div className="space-y-6">
      <Panel
        title={`${report.label}: step by step`}
        note={`${report.description} A journey is a visit (one page load without consent); each step counts the journeys that reached it. Optional steps aren't shown to everyone.`}
      >
        {report.started === 0 ? (
          <p className="py-8 text-center text-sm text-[var(--text-muted)]">
            Nobody started this in the period.
          </p>
        ) : (
          <ol className="space-y-3">
            {report.steps.map((s, i) => (
              <li key={s.key}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                  <span className="font-medium text-[var(--text)]">
                    {i + 1}. {s.label}
                    {s.optional && (
                      <span className="ml-1.5 text-xs font-normal text-[var(--text-muted)]">
                        (optional)
                      </span>
                    )}
                  </span>
                  <span className="text-xs text-[var(--text-secondary)] tabular-nums">
                    {fmtNum(s.journeys)} · {fmtPct(s.fromStart)} of starts
                    {i > 0 &&
                      s.fromPrevious !== null &&
                      ` · ${fmtPct(s.fromPrevious)} of the step before`}
                    {i > 0 && ` · after ${fmtDuration(s.medianSeconds)}`}
                  </span>
                </div>
                <div className="mt-1 h-3 overflow-hidden rounded-r bg-[var(--bg-tertiary)]">
                  <div
                    className="h-full rounded-r"
                    style={{
                      width: `${Math.max(s.journeys ? 1 : 0, (s.journeys / max) * 100)}%`,
                      background: BAR,
                      opacity: s.optional ? 0.55 : 1,
                    }}
                  />
                </div>
                {s.leftHere > 0 && (
                  <p className="mt-1 inline-flex items-center gap-1 text-xs text-[var(--error)]">
                    <TrendingDown className="h-3 w-3" aria-hidden="true" />
                    {fmtNum(s.leftHere)} left at this step
                  </p>
                )}
              </li>
            ))}
          </ol>
        )}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="By device" note="Started and finished, by the device of the visit.">
          <BreakdownTable
            rows={report.byDevice.map((r) => ({ ...r, key: r.device }))}
            label="Device"
          />
        </Panel>
        <Panel title="By source" note="Started and finished, by where the visit came from.">
          <BreakdownTable
            rows={report.bySource.map((r) => ({ ...r, key: r.source }))}
            label="Source"
          />
        </Panel>
        {/* Freshers and experienced candidates apart (27 Nov 2026) */}
        {report.byStage && report.byStage.length > 0 && (
          <Panel
            title="By career stage"
            note="Started and finished, by the stage the candidate chose (“not chosen”: left before choosing)."
          >
            <BreakdownTable
              rows={report.byStage.map((r) => ({ ...r, key: r.stage }))}
              label="Stage"
            />
          </Panel>
        )}
      </div>
    </div>
  );
}

function BreakdownTable({
  rows,
  label,
}: {
  rows: { key: string; started: number; completed: number }[];
  label: string;
}) {
  if (!rows.length) {
    return <p className="py-4 text-center text-sm text-[var(--text-muted)]">Nothing yet.</p>;
  }
  return (
    <div className="-mx-4 overflow-x-auto sm:mx-0">
      <table className="w-full min-w-[360px]">
        <thead className="bg-[var(--bg-secondary)]">
          <tr>
            <th className={th}>{label}</th>
            <th className={`${th} text-right`}>Started</th>
            <th className={`${th} text-right`}>Finished</th>
            <th className={`${th} text-right`}>Rate</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-t border-[var(--border)]">
              <td className={`${td} capitalize`}>{r.key}</td>
              <td className={`${td} text-right tabular-nums`}>{fmtNum(r.started)}</td>
              <td className={`${td} text-right tabular-nums`}>{fmtNum(r.completed)}</td>
              <td className={`${td} text-right tabular-nums`}>
                {r.started ? fmtPct(r.completed / r.started) : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
