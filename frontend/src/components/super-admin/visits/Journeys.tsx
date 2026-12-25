'use client';

import { useMemo } from 'react';
import { ChevronRight } from 'lucide-react';
import type { JourneysReport } from '@/types/visits';
import { channelColour, pageTypeLabel } from './labels';
import {
  BarList,
  ColumnChart,
  Empty,
  FlowDiagram,
  HeatGrid,
  Panel,
  TableFrame,
  VIZ,
  fmtCount,
  fmtMs,
  fmtNum,
  fmtPct,
  td,
  tdNum,
  th,
  thNum,
} from './viz';

/** The end of a visit among the steps (backend tracking/visits/journeys.ts) */
const LEFT = 'Left the site';

/**
 * Journeys: the paths visits take, step by step. Steps are kinds of page
 * (or kinds of address, `level` route).
 */
export default function Journeys({
  data,
  onLevel,
}: {
  data: JourneysReport;
  onLevel: (level: 'type' | 'route') => void;
}) {
  const name = (s: string) => (data.level === 'type' ? pageTypeLabel(s) : s);

  // The matrix: the 12 commonest kinds as rows, the same plus leaving as columns
  const transitions = useMemo(() => {
    const from = new Map<string, number>();
    const to = new Map<string, number>();
    const at = new Map<string, number>();
    for (const t of data.transitions) {
      from.set(t.from, (from.get(t.from) ?? 0) + t.views);
      to.set(t.to, (to.get(t.to) ?? 0) + t.views);
      at.set(`${t.from}\u0000${t.to}`, t.views);
    }
    const rows = [...from.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([k]) => k);
    // Leaving always last, however many kinds there are (it fell off the end of 13)
    const cols = [...to.entries()]
      .filter(([k]) => k !== LEFT)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([k]) => k);
    return { rows, cols: to.has(LEFT) ? [...cols, LEFT] : cols, at, from };
  }, [data.transitions]);

  const reached = data.steps.map((s) => ({
    label: s.step >= 11 ? '11+' : String(s.step),
    value: s.sessions,
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--text-secondary)]">
          {fmtCount(data.sessions, 'visit')} that began in this period. Steps named by
        </p>
        <div
          className="inline-flex rounded-lg bg-[var(--bg-tertiary)] p-1 text-sm"
          role="group"
          aria-label="Name steps by"
        >
          {(
            [
              ['type', 'Kind of page'],
              ['route', 'Kind of address'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => onLevel(k)}
              aria-pressed={data.level === k}
              className={`rounded-md px-3 py-1 ${data.level === k ? 'bg-white font-medium shadow-sm' : 'text-[var(--text-secondary)]'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <Panel
        title="How visits flow through the site"
        note="The first five steps of every visit: the commonest kinds at each step (the rest as Other), and where visits left."
      >
        <FlowDiagram nodes={data.flow.nodes} links={data.flow.links} labelOf={name} />
      </Panel>

      <Panel
        title="The commonest paths"
        note="Visits by their first five steps, with how many converted."
      >
        {data.paths.length ? (
          <TableFrame minWidth={820}>
            <thead className="bg-[var(--bg-secondary)]">
              <tr>
                <th className={th}>Path</th>
                <th className={thNum}>Visits</th>
                <th className={thNum}>Converted</th>
                <th className={thNum}>Rate</th>
                <th className={thNum}>Time in use</th>
              </tr>
            </thead>
            <tbody>
              {data.paths.map((p, i) => (
                <tr key={i} className="border-t border-[var(--border)]">
                  <td className={td}>
                    <span className="flex flex-wrap items-center gap-1">
                      {p.steps.map((s, j) => (
                        <span key={j} className="inline-flex items-center gap-1">
                          {j > 0 && (
                            <ChevronRight
                              className="h-3 w-3 text-[var(--text-muted)]"
                              aria-hidden="true"
                            />
                          )}
                          <span className="rounded bg-[var(--bg-tertiary)] px-1.5 py-0.5 text-xs">
                            {name(s)}
                          </span>
                        </span>
                      ))}
                    </span>
                  </td>
                  <td className={tdNum}>{fmtNum(p.sessions)}</td>
                  <td className={tdNum}>{fmtNum(p.converting)}</td>
                  <td className={tdNum}>{fmtPct(p.conversionRate, 1)}</td>
                  <td className={tdNum}>{fmtMs(p.avgActiveMs)}</td>
                </tr>
              ))}
            </tbody>
          </TableFrame>
        ) : (
          <Empty />
        )}
      </Panel>

      <Panel
        title="From each kind of page to the next"
        note="Page views by the page they were on (rows) and where they went next (columns), leaving the site included."
      >
        <HeatGrid
          rows={transitions.rows.map((r) => ({ key: r, label: name(r) }))}
          cols={transitions.cols.map((c) => ({ key: c, label: name(c) }))}
          value={(r, c) => transitions.at.get(`${r}\u0000${c}`) ?? 0}
          rowHeader="From"
          colHeader="To"
          rowLabelWidth={190}
          minCell={40}
          cellLabel={(r, c, v) =>
            `${name(r)} → ${name(c)}: ${fmtNum(v)} (${fmtPct(v / (transitions.from.get(r) || 1))} of ${name(r)})`
          }
        />
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="How far visits go" note="Visits reaching each step.">
          <ColumnChart data={reached} valueName="Visits" />
        </Panel>
        <Panel
          title="Time on each step"
          note="Time in use at each step, and the visits that ended there."
        >
          <TableFrame minWidth={360}>
            <thead className="bg-[var(--bg-secondary)]">
              <tr>
                <th className={th}>Step</th>
                <th className={thNum}>Visits</th>
                <th className={thNum}>Time in use</th>
                <th className={thNum}>Ended here</th>
              </tr>
            </thead>
            <tbody>
              {data.steps.map((s) => (
                <tr key={s.step} className="border-t border-[var(--border)]">
                  <td className={td}>{s.step >= 11 ? '11 and on' : s.step}</td>
                  <td className={tdNum}>{fmtNum(s.sessions)}</td>
                  <td className={tdNum}>{fmtMs(s.avgActiveMs)}</td>
                  <td className={tdNum}>
                    {fmtNum(s.leftHere)}{' '}
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {fmtPct(s.sessions ? s.leftHere / s.sessions : null)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableFrame>
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title="Pages per visit">
          <ColumnChart
            height={200}
            data={data.depth.map((d) => ({ label: d.bucket, value: d.sessions }))}
          />
        </Panel>
        <Panel title="Time in use per visit">
          <ColumnChart
            height={200}
            data={data.time.map((d) => ({ label: d.bucket, value: d.sessions }))}
          />
        </Panel>
        <Panel title="Time to the first conversion" note="From the visit's first page.">
          <ColumnChart
            height={200}
            colour={VIZ.series[2]}
            data={data.timeToConvert.map((d) => ({ label: d.bucket, value: d.sessions }))}
          />
        </Panel>
      </div>

      <Panel
        title="Where visits end"
        note="The last page of a visit, and the share of that page's views that ended there."
      >
        <BarList
          rows={data.ends.map((e) => ({
            key: e.key,
            label: name(e.key),
            value: e.sessions,
            sub: `${fmtPct(e.exitRate)} of its views`,
          }))}
        />
      </Panel>

      <Panel
        title="The paths to each conversion"
        note="Visits that converted, or signed in: where they began, the page they converted from, how many pages and how long it took (median), and their channel."
      >
        {data.conversions.length ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {data.conversions.map((c) => (
              <div key={c.name} className="rounded-lg border border-[var(--border)] p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="font-medium text-[var(--text)]">{c.label}</p>
                  <p className="text-sm text-[var(--text-secondary)] tabular-nums">
                    {fmtCount(c.sessions, 'visit')}
                  </p>
                </div>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  On page {c.avgPages === null ? '—' : c.avgPages.toFixed(1)} of the visit on
                  average, usually {fmtMs(c.medianMs)} in
                </p>
                <div className="mt-3 grid gap-3 text-xs sm:grid-cols-2">
                  <div>
                    <p className="mb-1 font-medium text-[var(--text-secondary)]">Began on</p>
                    <ul className="space-y-0.5">
                      {c.landings.map((l) => (
                        <li key={l.key} className="flex justify-between gap-2">
                          <span className="truncate">{name(l.key)}</span>
                          <span className="text-[var(--text-muted)] tabular-nums">
                            {fmtNum(l.sessions)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p className="mb-1 font-medium text-[var(--text-secondary)]">Converted from</p>
                    <ul className="space-y-0.5">
                      {c.lastPages.map((l) => (
                        <li key={l.key} className="flex justify-between gap-2">
                          <span className="truncate">{name(l.key)}</span>
                          <span className="text-[var(--text-muted)] tabular-nums">
                            {fmtNum(l.sessions)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {c.channels.map((ch) => (
                    <span
                      key={ch.key}
                      className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] px-2 py-0.5 text-[11px]"
                    >
                      <span
                        className="h-2 w-2 rounded-sm"
                        style={{ background: channelColour(ch.key) }}
                        aria-hidden="true"
                      />
                      {ch.key} {fmtNum(ch.sessions)}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Empty>No visits converted in this period yet.</Empty>
        )}
      </Panel>
    </div>
  );
}
