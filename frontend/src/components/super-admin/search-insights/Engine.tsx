'use client';

import { useState } from 'react';
import { Info } from 'lucide-react';
import { fmtNum } from '@/components/super-admin/resume-insights/Overview';
import type { EngineInsights, EngineQuery } from '@/types/search-insights';
import { Panel } from './Overview';

const fmtMs = (ms: number | null) =>
  ms === null ? '—' : ms < 1 ? '<1 ms' : `${Math.round(ms).toLocaleString('en-IN')} ms`;
const fmtBytes = (b: number | null) =>
  b === null
    ? '—'
    : b < 1024 * 1024
      ? `${Math.max(1, Math.round(b / 1024)).toLocaleString('en-IN')} KB`
      : `${(b / 1024 / 1024).toFixed(1)} MB`;
const fmtWhen = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '—';

/** The index an alias's versioned name stands for ("jobs_3f2a…" → jobs). */
const indexName = (name: string) => name.replace(/_[0-9a-f]{6,}$/i, '').replace(/-\d{8,}$/, '');

const th = 'px-3 py-2 text-left text-xs font-medium whitespace-nowrap text-[var(--text-secondary)]';
const td = 'px-3 py-2 text-sm text-[var(--text)] align-top';

function QueryRows({
  rows,
  measure,
}: {
  rows: EngineQuery[];
  measure: 'latency' | 'cpu' | 'memory';
}) {
  const [open, setOpen] = useState<number | null>(null);
  if (rows.length === 0) {
    return (
      <p className="py-8 text-center text-sm text-[var(--text-muted)]">
        No searches recorded in the last hour.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px]">
        <thead>
          <tr className="border-b border-[var(--border)]">
            <th className={th}>Index</th>
            <th className={`${th} text-right`}>
              {measure === 'latency' ? 'Time' : measure === 'cpu' ? 'CPU' : 'Memory'}
            </th>
            <th className={`${th} text-right`}>Times run</th>
            <th className={th}>Last at</th>
            <th className={th}>Query</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((q, i) => (
            <tr key={i} className="border-b border-[var(--border)] last:border-0">
              <td className={td}>{q.indices.map(indexName).join(', ') || '—'}</td>
              <td className={`${td} text-right tabular-nums`}>
                {measure === 'latency'
                  ? fmtMs(q.latencyMs)
                  : measure === 'cpu'
                    ? fmtMs(q.cpuMs)
                    : fmtBytes(q.memoryBytes)}
              </td>
              <td className={`${td} text-right tabular-nums`}>{fmtNum(q.count)}</td>
              <td className={`${td} whitespace-nowrap`}>{fmtWhen(q.at)}</td>
              <td className={td}>
                <button
                  type="button"
                  onClick={() => setOpen(open === i ? null : i)}
                  className="text-primary text-xs font-medium hover:underline"
                  aria-expanded={open === i}
                >
                  {open === i ? 'Hide' : 'Show'}
                </button>
                {open === i && (
                  <pre className="mt-2 max-h-64 max-w-[36rem] overflow-auto rounded-lg bg-[var(--bg-secondary)] p-2 text-[11px] break-all whitespace-pre-wrap text-[var(--text-secondary)]">
                    {q.source || '—'}
                  </pre>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** OpenSearch Query Insights: the engine's slowest and heaviest searches of the last hour. */
export default function EngineTab({ data }: { data: EngineInsights }) {
  if (!data.enabled) {
    return (
      <div className="flex items-start gap-2 rounded-xl border border-[var(--border)] bg-white p-5 text-sm text-[var(--text-secondary)]">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden />
        <p>
          The search engine’s own records (OpenSearch Query Insights) aren’t available. The backend
          turns them on when it starts; if this stays, the query-insights plugin is missing from the
          search cluster.
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <p className="text-xs text-[var(--text-muted)]">
        From the search engine itself, over the last hour: the searches that took longest, and those
        that used the most CPU and memory. Searches of the same shape are counted together (“Times
        run”). Use it to spot slow pages and heavy queries.
      </p>
      <Panel title="Slowest searches">
        <QueryRows rows={data.latency} measure="latency" />
      </Panel>
      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="Most CPU">
          <QueryRows rows={data.cpu} measure="cpu" />
        </Panel>
        <Panel title="Most memory">
          <QueryRows rows={data.memory} measure="memory" />
        </Panel>
      </div>
    </div>
  );
}
