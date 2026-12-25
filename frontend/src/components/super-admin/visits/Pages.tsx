'use client';

import { useContext, useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ExternalLink, Flame, Loader2, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import { visitsService } from '@/services/visits.service';
import type { PageDetail, PageRow, PagesReport, VisitsQuery } from '@/types/visits';
import { DEVICE_LABEL, EXIT_LABEL, channelColour, pageTypeLabel, viaLabel } from './labels';
import {
  BarList,
  ChangeChip,
  ColumnChart,
  Comparable,
  Donut,
  Empty,
  Kpi,
  Panel,
  ReachBars,
  ScoreMeter,
  Sparkline,
  StatusPill,
  TableFrame,
  TreeMap,
  TrendChart,
  VIZ,
  countryName,
  fmtCount,
  fmtDay,
  fmtMs,
  fmtNum,
  fmtPct,
  td,
  tdNum,
  th,
  thNum,
} from './viz';
import Tooltip from '@/components/ui/Tooltip';

type SortKey =
  | 'views'
  | 'change'
  | 'sessions'
  | 'entries'
  | 'exitRate'
  | 'bounceRate'
  | 'avgActiveMs'
  | 'avgScroll'
  | 'conversionRate'
  | 'problems'
  | 'score';

const COLUMNS: Array<{ key: SortKey; label: string; title?: string }> = [
  { key: 'views', label: 'Views' },
  { key: 'change', label: 'Change' },
  { key: 'sessions', label: 'Visits' },
  { key: 'entries', label: 'Landed', title: 'Visits that began on this page' },
  { key: 'exitRate', label: 'Exit', title: 'Share of its views the visit ended on' },
  { key: 'bounceRate', label: 'Bounce', title: 'Visits that began here and left at once' },
  { key: 'avgActiveMs', label: 'Time', title: 'Time in use per view' },
  { key: 'avgScroll', label: 'Read', title: 'How far down, on average' },
  { key: 'conversionRate', label: 'Converted', title: 'Visits that converted after seeing it' },
  { key: 'problems', label: 'Problems', title: 'Rage and dead clicks, script errors, not found' },
  { key: 'score', label: 'Score', title: 'How well the page does, 0–100' },
];

const problemsOf = (r: PageRow) => r.rageClicks + r.deadClicks + r.errors + r.notFound;
const sortValue = (r: PageRow, k: SortKey): number =>
  k === 'problems' ? problemsOf(r) : ((r[k] as number | null) ?? -Infinity);

/** Pages: performance, growth and fall, scores, and one page's own report */
export default function Pages({
  data,
  query,
  onHeatmap,
}: {
  data: PagesReport;
  query: VisitsQuery;
  onHeatmap: (path: string) => void;
}) {
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'views', desc: true });
  const [selected, setSelected] = useState<string | null>(null);
  const rows = useMemo(
    () =>
      [...data.rows].sort((a, b) => {
        const d = sortValue(a, sort.key) - sortValue(b, sort.key);
        return sort.desc ? -d : d;
      }),
    [data.rows, sort],
  );
  const comparable = useContext(Comparable);
  const columns = comparable ? COLUMNS : COLUMNS.filter((c) => c.key !== 'change');
  const w = data.scoreWeights;
  const t = data.totals;
  const by = data.by;

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Kpi label="Page views" value={fmtNum(t.views)} />
        <Kpi label="Visits" value={fmtNum(t.sessions)} />
        <Kpi label="Time per page" value={fmtMs(t.avgActiveMs)} />
        <Kpi label="Read down, on average" value={fmtPct((t.avgScroll ?? 0) / 100)} />
        <Kpi label="Exit rate" value={fmtPct(t.exitRate)} />
        <Kpi label="Visits that converted" value={fmtPct(t.conversionRate, 1)} />
      </div>

      {comparable && <Moves data={data} onOpen={setSelected} />}

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          title="Doing best and worst"
          note={`Score 0–100 for pages with 20 views or more: ${Math.round(w.conversion * 100)}% visits converting after it (against the site's rate), ${Math.round(w.time * 100)}% time in use (against the site's average), ${Math.round(w.staying * 100)}% staying on the site, ${Math.round(w.reading * 100)}% how far down it is read.`}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="mb-2 text-xs font-medium text-[var(--text-secondary)]">Best</p>
              {data.best.length ? (
                <ul className="space-y-1.5 text-sm">
                  {data.best.map((b) => (
                    <li key={b.key} className="flex items-center justify-between gap-2">
                      <Tooltip content={b.key} inline className="min-w-0">
                        <button
                          type="button"
                          className="min-w-0 truncate text-left hover:underline"
                          onClick={() => setSelected(b.key)}
                        >
                          {b.key}
                        </button>
                      </Tooltip>
                      <ScoreMeter score={b.score} />
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>
                  {data.worst.length ? 'No strong page yet.' : 'Too few views to score yet.'}
                </Empty>
              )}
            </div>
            <div>
              <p className="mb-2 text-xs font-medium text-[var(--text-secondary)]">Worst</p>
              {data.worst.length ? (
                <ul className="space-y-1.5 text-sm">
                  {data.worst.map((b) => (
                    <li key={b.key} className="flex items-center justify-between gap-2">
                      <Tooltip content={b.key} inline className="min-w-0">
                        <button
                          type="button"
                          className="min-w-0 truncate text-left hover:underline"
                          onClick={() => setSelected(b.key)}
                        >
                          {b.key}
                        </button>
                      </Tooltip>
                      <ScoreMeter score={b.score} />
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>
                  {data.best.length ? 'No weak or fair page.' : 'Too few views to score yet.'}
                </Empty>
              )}
            </div>
          </div>
        </Panel>
        <Panel title="Kinds of page" note="Size: views. Darker: more visits converting after them.">
          <TreeMap
            height={260}
            data={data.pageTypes.map((p) => ({
              key: p.key,
              label: pageTypeLabel(p.key),
              size: p.views,
              rate: p.conversionRate,
            }))}
          />
        </Panel>
      </div>

      {selected && (
        <PageReport
          path={selected}
          query={{ ...query, path: selected, by }}
          onClose={() => setSelected(null)}
          onHeatmap={onHeatmap}
        />
      )}

      <Panel
        title={by === 'route' ? 'Every kind of address' : 'Every page'}
        note="The 200 with the most views. Click a column to sort, a page for its own report."
      >
        {rows.length ? (
          <TableFrame minWidth={1180}>
            <thead className="bg-[var(--bg-secondary)]">
              <tr>
                <th className={th}>Page</th>
                <th className={th}>By day</th>
                {columns.map((c) => (
                  <th key={c.key} className={c.key === 'change' || c.key === 'score' ? th : thNum}>
                    <Tooltip content={c.title} inline>
                      <button
                        type="button"
                        className="inline-flex items-center gap-0.5 hover:text-[var(--text)]"
                        onClick={() =>
                          setSort((s) => ({ key: c.key, desc: s.key === c.key ? !s.desc : true }))
                        }
                        aria-sort={
                          sort.key === c.key ? (sort.desc ? 'descending' : 'ascending') : undefined
                        }
                      >
                        {c.label}
                        {sort.key === c.key &&
                          (sort.desc ? (
                            <ArrowDown className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <ArrowUp className="h-3 w-3" aria-hidden="true" />
                          ))}
                      </button>
                    </Tooltip>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.key}
                  className={`border-t border-[var(--border)] ${selected === r.key ? 'bg-[var(--primary-50)]' : ''}`}
                >
                  <td className={`${td} max-w-[22rem]`}>
                    <Tooltip content={r.key} inline className="max-w-full">
                      <button
                        type="button"
                        onClick={() => setSelected(r.key)}
                        className="block max-w-full truncate text-left font-medium text-[var(--primary)] hover:underline"
                      >
                        {r.key}
                      </button>
                    </Tooltip>
                    <span className="block text-[11px] text-[var(--text-muted)]">
                      {pageTypeLabel(r.pageType)}
                    </span>
                  </td>
                  <td className={td}>
                    <Sparkline values={r.trend} />
                  </td>
                  <td className={tdNum}>{fmtNum(r.views)}</td>
                  {comparable && (
                    <td className={td}>
                      <ChangeChip change={r.change} isNew={r.prevViews === 0 && r.views > 0} />
                    </td>
                  )}
                  <td className={tdNum}>{fmtNum(r.sessions)}</td>
                  <td className={tdNum}>{fmtNum(r.entries)}</td>
                  <td className={tdNum}>{fmtPct(r.exitRate)}</td>
                  <td className={tdNum}>{r.entries ? fmtPct(r.bounceRate) : '—'}</td>
                  <td className={tdNum}>{fmtMs(r.avgActiveMs)}</td>
                  <td className={tdNum}>
                    {r.avgScroll === null ? '—' : `${Math.round(r.avgScroll)}%`}
                  </td>
                  <td className={tdNum}>
                    {fmtPct(r.conversionRate, 1)}
                    <span className="block text-[11px] text-[var(--text-muted)]">
                      {fmtNum(r.converting)}
                    </span>
                  </td>
                  <td className={tdNum}>
                    {problemsOf(r) ? (
                      <Tooltip
                        content={`${fmtCount(r.rageClicks, 'rage click')}, ${fmtCount(r.deadClicks, 'dead click')}, ${fmtCount(r.errors, 'script error')}, ${r.notFound} not found`}
                        inline
                      >
                        <span className="text-[var(--text)]">{fmtNum(problemsOf(r))}</span>
                      </Tooltip>
                    ) : (
                      <span className="text-[var(--text-muted)]">0</span>
                    )}
                  </td>
                  <td className={td}>
                    <ScoreMeter score={r.score} />
                  </td>
                </tr>
              ))}
            </tbody>
          </TableFrame>
        ) : (
          <Empty>No page views in this period yet.</Empty>
        )}
      </Panel>
    </div>
  );
}

/** What grew, fell, appeared and went quiet against the period before */
function Moves({ data, onOpen }: { data: PagesReport; onOpen: (key: string) => void }) {
  return (
    <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
      <Panel title="Growing" note="The most views gained on the period before.">
        <BarList
          colour={VIZ.good}
          rows={data.rising.map((m) => ({
            key: m.key,
            label: m.key,
            value: m.views,
            sub: `from ${fmtNum(m.prevViews)}`,
            change: m.change,
            onClick: () => onOpen(m.key),
          }))}
          empty="Nothing grew."
        />
      </Panel>
      <Panel title="Falling" note="The most views lost on the period before.">
        <BarList
          colour={VIZ.critical}
          rows={data.falling.map((m) => ({
            key: m.key,
            label: m.key,
            value: m.prevViews - m.views,
            sub: `${fmtNum(m.views)} now`,
            change: m.change,
            onClick: () => onOpen(m.key),
          }))}
          format={(n) => `−${fmtNum(n)}`}
          empty="Nothing fell."
        />
      </Panel>
      <Panel title="New this period" note="Views where there were none before.">
        <BarList
          rows={data.fresh.map((m) => ({
            key: m.key,
            label: m.key,
            value: m.views,
            isNew: true,
            onClick: () => onOpen(m.key),
          }))}
          empty="No new pages."
        />
      </Panel>
      <Panel title="Gone quiet" note="Views before, none now.">
        <BarList
          colour={VIZ.other}
          rows={data.gone.map((m) => ({
            key: m.key,
            label: m.key,
            value: m.prevViews,
            sub: 'before',
          }))}
          empty="Every page still has views."
        />
      </Panel>
    </div>
  );
}

/** One page's own report: against the period before, where from, where to, how read */
function PageReport({
  path,
  query,
  onClose,
  onHeatmap,
}: {
  path: string;
  query: VisitsQuery;
  onClose: () => void;
  onHeatmap: (path: string) => void;
}) {
  const report = useQuery({
    queryKey: ['visits', 'page', query],
    queryFn: () => visitsService.page(query),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  const isRoute = query.by === 'route';

  return (
    <section className="rounded-xl border-2 border-[var(--primary-100)] bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-[var(--text-muted)]">{isRoute ? 'Kind of address' : 'Page'}</p>
          <Tooltip content={path}>
            <h3 className="truncate text-lg font-semibold text-[var(--text)]">{path}</h3>
          </Tooltip>
        </div>
        <div className="flex flex-wrap gap-2">
          {!isRoute && (
            <>
              <Button
                size="sm"
                variant="outline"
                leftIcon={<Flame className="h-4 w-4" />}
                onClick={() => onHeatmap(path)}
              >
                Heatmap
              </Button>
              <a
                href={path}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] px-3 text-sm hover:bg-[var(--bg-secondary)]"
              >
                <ExternalLink className="h-4 w-4" aria-hidden="true" /> Open
              </a>
            </>
          )}
          <Button size="sm" variant="ghost" leftIcon={<X className="h-4 w-4" />} onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
      {report.isLoading ? (
        <div className="flex items-center justify-center gap-2 py-12 text-sm text-[var(--text-muted)]">
          <Loader2 className="h-5 w-5 animate-spin" /> Counting…
        </div>
      ) : report.isError || !report.data ? (
        <p className="text-error py-6 text-sm">This page’s report couldn’t be loaded.</p>
      ) : (
        <PageReportBody d={report.data} />
      )}
    </section>
  );
}

const VITALS: Array<{
  key: 'lcpMs' | 'inpMs' | 'cls' | 'ttfbMs' | 'fcpMs';
  label: string;
  limits: [number, number];
  format: (n: number) => string;
}> = [
  {
    key: 'lcpMs',
    label: 'Largest paint (LCP)',
    limits: [2500, 4000],
    format: (n) => `${(n / 1000).toFixed(2)} s`,
  },
  {
    key: 'inpMs',
    label: 'Response to input (INP)',
    limits: [200, 500],
    format: (n) => `${Math.round(n)} ms`,
  },
  { key: 'cls', label: 'Layout shift (CLS)', limits: [0.1, 0.25], format: (n) => n.toFixed(3) },
  {
    key: 'fcpMs',
    label: 'First paint (FCP)',
    limits: [1800, 3000],
    format: (n) => `${(n / 1000).toFixed(2)} s`,
  },
  {
    key: 'ttfbMs',
    label: 'First byte (TTFB)',
    limits: [800, 1800],
    format: (n) => `${Math.round(n)} ms`,
  },
];

function PageReportBody({ d }: { d: PageDetail }) {
  const comparable = useContext(Comparable);
  const n = d.now;
  const b = d.before;
  const ch = (a: number | null, z: number | null) =>
    a === null || z === null ? null : z > 0 ? (a - z) / z : a > 0 ? null : 0;
  const days = d.days.map((x, i) => ({
    label: fmtDay(x.day),
    views: x.views,
    before: d.prevDays[i]?.views ?? 0,
  }));

  return (
    <div className="mt-4 space-y-5">
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Kpi label="Views" value={fmtNum(n.views)} change={ch(n.views, b.views)} />
        <Kpi label="Visits" value={fmtNum(n.sessions)} change={ch(n.sessions, b.sessions)} />
        <Kpi
          label="Time in use"
          value={fmtMs(n.avgActiveMs)}
          change={ch(n.avgActiveMs, b.avgActiveMs)}
        />
        <Kpi
          label="Read down"
          value={n.avgScroll === null ? '—' : `${Math.round(n.avgScroll)}%`}
          change={ch(n.avgScroll, b.avgScroll)}
        />
        <Kpi
          label="Exit rate"
          value={fmtPct(n.exitRate)}
          change={ch(n.exitRate, b.exitRate)}
          inverse
        />
        <Kpi
          label="Converted after"
          value={fmtPct(n.conversionRate, 1)}
          change={ch(n.conversionRate, b.conversionRate)}
          sub={fmtCount(n.converting, 'visit')}
        />
      </div>

      <Panel
        title="Views by day"
        note={
          comparable ? 'This period, and the period before at the same point (dashed).' : undefined
        }
      >
        <TrendChart
          data={days}
          xKey="label"
          height={220}
          series={[
            { key: 'views', name: 'Views', colour: VIZ.series[0] },
            ...(comparable
              ? [{ key: 'before', name: 'Period before', colour: VIZ.muted, dashed: true }]
              : []),
          ]}
        />
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel
          title="Where they came from"
          note="The page before, or (for visits that began here) the source."
        >
          <BarList
            rows={d.cameFrom.map((c) => ({
              key: `${c.kind}:${c.key}`,
              label:
                c.kind === 'page' ? (
                  c.key
                ) : (
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 rounded-sm"
                      style={{ background: channelColour(c.channel ?? 'Direct') }}
                      aria-hidden="true"
                    />
                    {c.key}{' '}
                    <span className="text-[var(--text-muted)]">({c.channel}, began here)</span>
                  </span>
                ),
              value: c.views,
            }))}
          />
        </Panel>
        <Panel title="Where they went next" note="The next page, or that the visit ended here.">
          <BarList
            rows={d.wentTo.map((c) => ({
              key: `${c.kind}:${c.key}`,
              label:
                c.kind === 'left' ? (
                  <span className="text-[var(--text-secondary)]">Left the site</span>
                ) : (
                  c.key
                ),
              value: c.views,
            }))}
          />
          {d.exitKinds.length > 0 && (
            <p className="mt-3 text-xs text-[var(--text-muted)]">
              How the site was left:{' '}
              {d.exitKinds
                .map((e) => `${EXIT_LABEL[e.key] ?? e.key} ${fmtNum(e.views)}`)
                .join(' · ')}
            </p>
          )}
        </Panel>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel
          title="Clicked here to go on"
          note="The button or link on this page that opened the next page."
        >
          {d.clickedToLeave.length ? (
            <BarList
              rows={d.clickedToLeave.map((c, i) => ({
                key: String(i),
                label: viaLabel(c),
                value: c.views,
                sub: c.top ? `→ ${c.top}` : undefined,
              }))}
            />
          ) : (
            <Empty>No clicks that led on yet.</Empty>
          )}
        </Panel>
        <Panel title="Clicked to come here" note="The button or link on the page before.">
          {d.arrivedVia.length ? (
            <BarList
              rows={d.arrivedVia.map((c, i) => ({
                key: String(i),
                label: viaLabel(c),
                value: c.views,
              }))}
            />
          ) : (
            <Empty>None recorded yet.</Empty>
          )}
        </Panel>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Panel title="How far down it is read">
          <ReachBars points={d.scroll} />
        </Panel>
        <Panel title="Time in use per view">
          <ColumnChart
            height={200}
            valueName="Views"
            data={d.time.map((x) => ({ label: x.bucket, value: x.views }))}
          />
        </Panel>
        <Panel
          title="Speed (Web Vitals, 75th percentile)"
          note={`${fmtCount(d.vitals.samples, 'measured view')}${d.vitals.samples < 5 ? ': too few to judge by.' : '.'}`}
        >
          <ul className="space-y-2 text-sm">
            {VITALS.map((v) => {
              const value = d.vitals[v.key];
              // One slow load says little of a page
              const rating =
                value === null || d.vitals.samples < 5
                  ? null
                  : value <= v.limits[0]
                    ? 'good'
                    : value <= v.limits[1]
                      ? 'fair'
                      : 'poor';
              return (
                <li key={v.key} className="flex items-center justify-between gap-2">
                  <span className="text-[var(--text-secondary)]">{v.label}</span>
                  <span className="flex items-center gap-2 tabular-nums">
                    {value === null ? '—' : v.format(value)}
                    {rating && (
                      <StatusPill
                        tone={
                          rating === 'good' ? 'good' : rating === 'fair' ? 'warning' : 'critical'
                        }
                      >
                        {rating === 'good' ? 'Good' : rating === 'fair' ? 'Needs work' : 'Poor'}
                      </StatusPill>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </Panel>
      </div>

      <div className="grid gap-5 lg:grid-cols-4">
        <Panel title="Converted after it">
          <BarList
            colour={VIZ.series[2]}
            rows={d.conversions.map((c) => ({ key: c.name, label: c.label, value: c.sessions }))}
            empty="No conversions after this page yet."
          />
        </Panel>
        <Panel title="Devices">
          <Donut
            height={170}
            label="Views"
            data={d.devices.map((x) => ({
              key: x.key,
              label: DEVICE_LABEL[x.key] ?? x.key,
              value: x.views,
            }))}
          />
        </Panel>
        <Panel title="Channels">
          <BarList rows={d.channels.map((x) => ({ key: x.key, label: x.key, value: x.views }))} />
        </Panel>
        <Panel title="Countries">
          <BarList
            rows={d.countries.map((x) => ({
              key: x.key,
              label: countryName(x.key),
              value: x.views,
            }))}
          />
        </Panel>
      </div>

      {(n.rageClicks || n.deadClicks || n.errors || n.notFound) > 0 && (
        <p className="text-xs text-[var(--text-secondary)]">
          Problems on this page: {fmtCount(n.rageClicks, 'rage click')},{' '}
          {fmtCount(n.deadClicks, 'dead click')}, {fmtCount(n.errors, 'script error')},{' '}
          {fmtNum(n.notFound)} not found.
        </p>
      )}
    </div>
  );
}
