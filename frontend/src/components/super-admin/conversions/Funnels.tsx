'use client';

import { useContext } from 'react';
import { Loader2, TrendingDown } from 'lucide-react';
import { fmtNum, fmtPct } from '@/components/super-admin/resume-insights/Overview';
import { Panel } from '@/components/super-admin/search-insights/Overview';
import { DEVICE_LABEL } from '@/components/super-admin/visits/labels';
import { Comparable, fmtCount } from '@/components/super-admin/visits/viz';
import { cn } from '@/lib/utils';
import type { FunnelReport, FunnelSummary } from '@/types/conversions';
import { td, th } from './Overview';

/** A step's bar: those who went on (the length of the next bar), those who left, those who put it off */
const WENT_ON = '#2a78d6';
const LEFT = '#efa7a0';
const PUT_OFF = '#b8b7b0';

/** "28s", "4m", "1.5h", "2d" */
export function fmtDuration(seconds: number | null): string {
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
  const comparable = useContext(Comparable);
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
            {comparable &&
              f.previousRate !== null &&
              ` · ${fmtPct(f.previousRate)} in the period before`}
          </p>
          {f.biggestDrop && (
            <p className="text-error mt-2 flex items-start gap-1 text-xs">
              <TrendingDown className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
              <span>
                Most leave at: {f.biggestDrop.step} ({fmtNum(f.biggestDrop.left)} of{' '}
                {fmtNum(f.biggestDrop.of)})
              </span>
            </p>
          )}
        </button>
      ))}
    </div>
  );
}

function Key({ colour, children }: { colour: string; children: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-2.5 w-2.5 rounded-sm" style={{ background: colour }} aria-hidden="true" />
      {children}
    </span>
  );
}

/** One funnel, step by step: how many got there, how many left there and how many went on */
export function FunnelDetail({ report, loading }: { report?: FunnelReport; loading: boolean }) {
  if (loading && !report) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-white py-12 text-sm text-[var(--text-muted)]">
        <Loader2 className="h-5 w-5 animate-spin" /> Counting…
      </div>
    );
  }
  if (!report) return null;
  const { steps, started } = report;
  const part = (n: number) => ({ width: `${n ? Math.max(0.5, (n / started) * 100) : 0}%` });

  return (
    <div className="space-y-6">
      <Panel
        title={`${report.label}: step by step`}
        note={`${report.description} ${report.byPerson ? 'Each person counts once, even over several visits.' : 'Each visit counts once.'}`}
      >
        {started === 0 ? (
          <p className="py-8 text-center text-sm text-[var(--text-muted)]">
            Nobody started this in the period.
          </p>
        ) : (
          <>
            <div className="mb-4 space-y-2 rounded-lg bg-[var(--bg-secondary)] p-3 text-xs text-[var(--text-secondary)]">
              <p>
                Each row is everyone who got at least that far. Take away those who stopped there,
                and you have the next row.
              </p>
              <p className="flex flex-wrap gap-x-4 gap-y-1">
                <Key colour={WENT_ON}>Went on</Key>
                <Key colour={LEFT}>Left at this step</Key>
                {steps.some((s) => s.skippedHere > 0) && (
                  <Key colour={PUT_OFF}>Chose “Skip for now”</Key>
                )}
              </p>
            </div>
            <ol className="space-y-4">
              {steps.map((s, i) => {
                const next = steps[i + 1];
                const wentOn = next ? next.journeys : s.journeys;
                return (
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
                        <span className="text-sm font-semibold text-[var(--text)]">
                          {fmtNum(s.journeys)}
                        </span>{' '}
                        {next ? 'got here' : 'finished'} · {fmtPct(s.fromStart)}
                      </span>
                    </div>
                    <div
                      className="mt-1 flex h-3 gap-0.5 overflow-hidden rounded-r bg-[var(--bg-tertiary)]"
                      aria-hidden="true"
                    >
                      <div style={{ ...part(wentOn), background: WENT_ON }} />
                      {s.leftHere > 0 && <div style={{ ...part(s.leftHere), background: LEFT }} />}
                      {s.skippedHere > 0 && (
                        <div style={{ ...part(s.skippedHere), background: PUT_OFF }} />
                      )}
                    </div>
                    <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-[var(--text-secondary)] tabular-nums">
                      {s.leftHere > 0 && (
                        <span className="text-error inline-flex items-center gap-1 font-medium">
                          <TrendingDown className="h-3 w-3" aria-hidden="true" />
                          {fmtNum(s.leftHere)} left here
                        </span>
                      )}
                      {s.skippedHere > 0 && (
                        <span>{fmtNum(s.skippedHere)} chose “Skip for now”</span>
                      )}
                      {next && <span>{fmtNum(wentOn)} went on</span>}
                      {i > 0 && s.medianSeconds !== null && (
                        <span className="text-[var(--text-muted)]">
                          usually {fmtDuration(s.medianSeconds)} after starting
                        </span>
                      )}
                      {s.optional && s.shownTo < s.journeys && (
                        <span className="text-[var(--text-muted)]">
                          {s.shownTo
                            ? `shown to ${fmtNum(s.shownTo)} of them, the others go straight past it`
                            : 'nobody needed this step'}
                        </span>
                      )}
                    </p>
                  </li>
                );
              })}
            </ol>
            {(report.idleVisits > 0 || report.byPerson) && (
              <div className="mt-4 space-y-1 border-t border-[var(--border)] pt-3 text-xs text-[var(--text-muted)]">
                {report.idleVisits > 0 && (
                  <p>
                    Not counted: {fmtCount(report.idleVisits, 'automated visit')}, in which nobody
                    clicked, typed or moved the mouse.
                  </p>
                )}
                {report.byPerson && (
                  <p>
                    Someone who declined cookies can’t be recognised on their next visit, so they
                    may count more than once.
                  </p>
                )}
              </div>
            )}
          </>
        )}
      </Panel>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel title="By device" note="Started and finished, by the device they began on.">
          <BreakdownTable
            rows={report.byDevice.map((r) => ({
              ...r,
              key: DEVICE_LABEL[r.device] ?? r.device,
            }))}
            label="Device"
          />
        </Panel>
        <Panel title="By source" note="Started and finished, by where they came from.">
          <BreakdownTable
            rows={report.bySource.map((r) => ({ ...r, key: r.source }))}
            label="Source"
          />
        </Panel>
        {/* Freshers and experienced candidates apart (27 Nov 2026) */}
        {report.byStage && report.byStage.length > 0 && (
          <Panel
            title="By career stage"
            note="Started and finished, by the stage the candidate chose (“Not chosen”: left before choosing)."
          >
            <BreakdownTable
              rows={report.byStage.map((r) => ({
                ...r,
                key: r.stage.charAt(0).toUpperCase() + r.stage.slice(1),
              }))}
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
              <td className={td}>{r.key}</td>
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
