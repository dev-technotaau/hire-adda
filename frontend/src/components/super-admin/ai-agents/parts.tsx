'use client';

/**
 * Pieces every tab of the AI agents dashboard shares (11 Dec 2026): a series
 * over the period as lines, the answers' times, the agents that asked most,
 * counts by a key, and the loading and failed states. Charts are the visitor
 * analytics' kit (visits/viz.tsx): a crosshair and tooltip, a legend from two
 * lines, the numbers as a table under each.
 */
import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import {
  BarList,
  Empty,
  TableFrame,
  TrendChart,
  VIZ,
  fmtNum,
  fmtWhen,
  td,
  tdNum,
  th,
  thNum,
  type Series,
} from '@/components/super-admin/visits/viz';
import type { AgentPeriod, KeyCount, Latency, SeriesData, TopAgent } from '@/types/ai-agents';
import { bucketLabel, fmtDuration, kindLabel } from './labels';

export function Loading() {
  return (
    <div
      className="flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-white py-16 text-sm text-[var(--text-muted)]"
      role="status"
    >
      <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Counting…
    </div>
  );
}

export function Failed() {
  return (
    <div
      className="rounded-xl border border-[var(--border)] bg-white p-6 text-sm text-[#a12828]"
      role="alert"
    >
      The report couldn’t be loaded. Refresh the page to try again.
    </div>
  );
}

/** Whether the period's hours cross more than one day (the axis then names the day too) */
export const spansDays = (period: AgentPeriod) =>
  new Date(period.to).getTime() - new Date(period.from).getTime() > 24 * 60 * 60 * 1000;

/**
 * Up to four keys of a series as lines. Each key keeps its own colour
 * (`colourOf`), whatever else is shown: the colour follows the thing.
 */
export function SeriesLines({
  series,
  period,
  keys,
  nameOf,
  colourOf,
  height = 260,
  format = fmtNum,
}: {
  series: SeriesData;
  period: AgentPeriod;
  /** The keys to draw (at most four); by default the four with the most */
  keys?: string[];
  nameOf: (key: string) => string;
  colourOf: (key: string) => string;
  height?: number;
  format?: (n: number) => string;
}) {
  const totals = new Map<string, number>();
  for (const p of series.points) {
    for (const k of series.keys) totals.set(k, (totals.get(k) ?? 0) + Number(p[k] ?? 0));
  }
  const shown = (
    keys ?? [...series.keys].sort((a, b) => (totals.get(b) ?? 0) - (totals.get(a) ?? 0))
  )
    .filter((k) => (totals.get(k) ?? 0) > 0)
    .slice(0, 4);
  if (shown.length === 0) return <Empty />;
  const manyDays = spansDays(period);
  const data = series.points.map((p) => ({
    ...p,
    label: bucketLabel(String(p.bucket), period.bucket, manyDays),
  }));
  const lines: Series[] = shown.map((k) => ({ key: k, name: nameOf(k), colour: colourOf(k) }));
  return <TrendChart data={data} xKey="label" series={lines} height={height} format={format} />;
}

/** p50 and p95 of how long the answers took, by a key */
export function LatencyTable({
  rows,
  labelOf,
  keyHeader,
}: {
  rows: Latency[];
  labelOf: (key: string) => ReactNode;
  keyHeader: string;
}) {
  if (!rows.length) return <Empty />;
  return (
    <TableFrame minWidth={420}>
      <thead>
        <tr className="border-b border-[var(--border)]">
          <th className={th}>{keyHeader}</th>
          <th className={thNum}>Answers</th>
          <th className={thNum}>Median</th>
          <th className={thNum}>p95</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} className="border-b border-[var(--border)] last:border-0">
            <td className={td}>{labelOf(r.key)}</td>
            <td className={tdNum}>{fmtNum(r.count)}</td>
            <td className={tdNum}>{fmtDuration(r.p50)}</td>
            <td className={tdNum}>{fmtDuration(r.p95)}</td>
          </tr>
        ))}
      </tbody>
    </TableFrame>
  );
}

/** The agents that asked most; choosing one filters the whole dashboard to it */
export function TopAgents({
  agents,
  onPick,
  colour = VIZ.series[0],
}: {
  agents: TopAgent[];
  onPick?: (agent: string) => void;
  colour?: string;
}) {
  return (
    <BarList
      colour={colour}
      empty="No agent in this period yet."
      rows={agents.map((a) => ({
        key: a.agent,
        label: a.agent,
        value: a.n,
        sub: kindLabel(a.kind),
        title: `Last ${fmtWhen(a.last)}${onPick ? ' · choose to see only this agent' : ''}`,
        ...(onPick ? { onClick: () => onPick(a.agent) } : {}),
      }))}
    />
  );
}

/** Counts by a key, named for people */
export function CountBars({
  rows,
  labelOf,
  colour,
  empty,
  sub,
}: {
  rows: KeyCount[];
  labelOf: (key: string) => ReactNode;
  colour?: string;
  empty?: ReactNode;
  /** More about a row, after its count */
  sub?: (row: KeyCount) => ReactNode;
}) {
  return (
    <BarList
      colour={colour}
      empty={empty}
      rows={rows.map((r) => ({
        key: r.key,
        label: labelOf(r.key),
        value: r.count,
        ...(sub ? { sub: sub(r) } : {}),
      }))}
    />
  );
}

/** A distribution as columns in a fixed order (sizes, result counts, limits) */
export function inOrder(
  rows: KeyCount[],
  order: string[],
): Array<{ label: string; value: number }> {
  const at = new Map(rows.map((r) => [r.key, r.count]));
  return order.map((k) => ({ label: k, value: at.get(k) ?? 0 }));
}
