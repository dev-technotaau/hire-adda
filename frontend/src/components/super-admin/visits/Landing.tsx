'use client';

import { useContext, useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ExternalLink, Loader2, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import { visitsService } from '@/services/visits.service';
import type { LandingDetail, LandingReport, VisitsQuery } from '@/types/visits';
import { DEVICE_LABEL, channelColour, outcomeLabel, pageTypeLabel, viaLabel } from './labels';
import {
  BarList,
  ChangeChip,
  ColumnChart,
  Comparable,
  Empty,
  FlowDiagram,
  HeatGrid,
  Kpi,
  Panel,
  Sparkline,
  TableFrame,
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
  type FlowLink,
  type FlowNode,
} from './viz';
import Tooltip from '@/components/ui/Tooltip';

/**
 * Landing pages: where visits begin, where they came from to begin there,
 * and what they led to (the next page, the page left from, the sign-up,
 * sign-in, enquiry or contact pages, the conversions).
 */
export default function Landing({ data, query }: { data: LandingReport; query: VisitsQuery }) {
  const comparable = useContext(Comparable);
  const [selected, setSelected] = useState<string | null>(null);
  const top = data.rows.slice(0, 10);
  const matrix = useMemo(() => {
    const m = new Map(data.matrix.map((c) => [`${c.landing}\u0000${c.source}`, c.sessions]));
    return (l: string, s: string) => m.get(`${l}\u0000${s}`) ?? 0;
  }, [data.matrix]);
  const channelMatrix = useMemo(() => {
    const m = new Map(
      data.channelMatrix.map((c) => [`${c.landing}\u0000${c.channel}`, c.sessions]),
    );
    return (l: string, c: string) => m.get(`${l}\u0000${c}`) ?? 0;
  }, [data.channelMatrix]);

  // Kind of landing page → how the visit ended, as a two-step flow: the
  // commonest of each (the rest as Other: too thin to tell apart, or to name)
  const flow = useMemo(() => {
    const commonest = (of: (o: LandingReport['outcomes'][number]) => string, most: number) => {
      const sums = new Map<string, number>();
      for (const o of data.outcomes) sums.set(of(o), (sums.get(of(o)) ?? 0) + o.sessions);
      const kept = [...sums.entries()].sort((a, b) => b[1] - a[1]).slice(0, most);
      return new Set(kept.map(([k]) => k));
    };
    const landings = commonest((o) => o.landingType, 8);
    const outcomes = commonest((o) => o.outcome, 10);
    const nodes = new Map<string, FlowNode>();
    const links = new Map<string, FlowLink>();
    const node = (step: number, label: string, n: number) => {
      const id = `${step}:${label}`;
      const at = nodes.get(id) ?? { id, step, label, sessions: 0 };
      at.sessions += n;
      nodes.set(id, at);
      return id;
    };
    for (const o of data.outcomes) {
      const source = node(1, landings.has(o.landingType) ? o.landingType : 'Other', o.sessions);
      const target = node(2, outcomes.has(o.outcome) ? o.outcome : 'Other', o.sessions);
      const link = links.get(`${source}>${target}`) ?? { source, target, sessions: 0 };
      link.sessions += o.sessions;
      links.set(`${source}>${target}`, link);
    }
    return { nodes: [...nodes.values()], links: [...links.values()] };
  }, [data.outcomes]);

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi label="Visits that began in the period" value={fmtNum(data.totals.sessions)} />
        <Kpi label="Left from the landing page at once" value={fmtPct(data.totals.bounceRate)} />
        <Kpi label="Converted" value={fmtPct(data.totals.conversionRate, 1)} />
      </div>

      <Panel
        title="Where visits begin, and what they lead to"
        note="Each kind of landing page, and how its visits ended: their most telling conversion, else the kind of page they left from."
      >
        <FlowDiagram
          nodes={flow.nodes}
          links={flow.links}
          height={460}
          stepName={(step) => (step === 1 ? 'Began on' : 'How it ended')}
          labelOf={(l) => (/^(left|converted)(:|$)/.test(l) ? outcomeLabel(l) : pageTypeLabel(l))}
          colourOf={(n) =>
            n.step === 2 ? (n.label.startsWith('converted') ? VIZ.series[2] : VIZ.other) : null
          }
        />
      </Panel>

      {selected && (
        <LandingReportPanel
          path={selected}
          query={{ ...query, path: selected, by: data.by }}
          onClose={() => setSelected(null)}
        />
      )}

      <Panel
        title="Landing pages"
        note="The pages visits began on, with the channel and source that brought most, what most did next (the page after, or left), and what share went on to sign up, sign in, enquire, get in touch or see prices."
      >
        {data.rows.length ? (
          <TableFrame minWidth={1100}>
            <thead className="bg-[var(--bg-secondary)]">
              <tr>
                <th className={th}>Landing page</th>
                <th className={th}>By day</th>
                <th className={thNum}>Visits</th>
                {comparable && <th className={th}>Change</th>}
                <th className={thNum}>Bounce</th>
                <th className={thNum}>Pages</th>
                <th className={thNum}>Time</th>
                <th className={thNum}>
                  <Tooltip
                    content="Went on to sign up, sign in, enquire, contact, pricing or checkout"
                    inline
                  >
                    Key pages
                  </Tooltip>
                </th>
                <th className={thNum}>Converted</th>
                <th className={th}>Mostly from</th>
                <th className={th}>Then mostly</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr
                  key={r.key}
                  className={`border-t border-[var(--border)] ${selected === r.key ? 'bg-[var(--primary-50)]' : ''}`}
                >
                  <td className={`${td} max-w-[20rem]`}>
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
                  <td className={tdNum}>{fmtNum(r.sessions)}</td>
                  {comparable && (
                    <td className={td}>
                      <ChangeChip
                        change={r.change}
                        isNew={r.prevSessions === 0 && r.sessions > 0}
                      />
                    </td>
                  )}
                  <td className={tdNum}>{fmtPct(r.bounceRate)}</td>
                  <td className={tdNum}>{r.avgPages === null ? '—' : r.avgPages.toFixed(1)}</td>
                  <td className={tdNum}>{fmtMs(r.avgActiveMs)}</td>
                  <td className={tdNum}>{fmtPct(r.keyPageRate)}</td>
                  <td className={tdNum}>
                    {fmtPct(r.conversionRate, 1)}
                    <span className="block text-[11px] text-[var(--text-muted)]">
                      {fmtNum(r.converting)}
                    </span>
                  </td>
                  <td className={`${td} text-xs`}>
                    {r.topChannel && (
                      <span className="inline-flex items-center gap-1 whitespace-nowrap">
                        <span
                          className="h-2 w-2 rounded-sm"
                          style={{ background: channelColour(r.topChannel) }}
                          aria-hidden="true"
                        />
                        {r.topChannel}
                      </span>
                    )}
                    {r.topSource && (
                      <span className="block text-[var(--text-muted)]">{r.topSource}</span>
                    )}
                  </td>
                  <td className={`${td} max-w-[14rem] truncate text-xs`}>
                    <Tooltip content={r.topNext ?? undefined}>
                      <span className="block truncate">
                        {r.topNext ?? <span className="text-[var(--text-muted)]">left</span>}
                      </span>
                    </Tooltip>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableFrame>
        ) : (
          <Empty>No visits began in this period yet.</Empty>
        )}
      </Panel>

      <Panel
        title="Which source lands where"
        note="Visits by the source that brought them (columns) and the page they landed on (rows): the 10 busiest landing pages, the 8 biggest sources."
      >
        <HeatGrid
          rows={top.map((r) => ({ key: r.key, label: r.key }))}
          cols={data.sources.map((s) => ({ key: s, label: s }))}
          value={matrix}
          rowHeader="Landing page"
          colHeader="Source"
          rowLabelWidth={220}
          minCell={52}
        />
      </Panel>

      <Panel title="Which channel lands where" note="The same, by channel.">
        <HeatGrid
          rows={top.map((r) => ({ key: r.key, label: r.key }))}
          cols={data.channels.map((c) => ({ key: c, label: c }))}
          value={channelMatrix}
          rowHeader="Landing page"
          colHeader="Channel"
          rowLabelWidth={220}
          minCell={52}
        />
      </Panel>
    </div>
  );
}

function LandingReportPanel({
  path,
  query,
  onClose,
}: {
  path: string;
  query: VisitsQuery;
  onClose: () => void;
}) {
  const report = useQuery({
    queryKey: ['visits', 'landing-page', query],
    queryFn: () => visitsService.landingPage(query),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  return (
    <section className="rounded-xl border-2 border-[var(--primary-100)] bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-[var(--text-muted)]">Landing page</p>
          <Tooltip content={path}>
            <h3 className="truncate text-lg font-semibold text-[var(--text)]">{path}</h3>
          </Tooltip>
        </div>
        <div className="flex gap-2">
          {query.by !== 'route' && (
            <a
              href={path}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] px-3 text-sm hover:bg-[var(--bg-secondary)]"
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" /> Open
            </a>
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
        <p className="text-error py-6 text-sm">This landing page’s report couldn’t be loaded.</p>
      ) : (
        <LandingBody d={report.data} />
      )}
    </section>
  );
}

function LandingBody({ d }: { d: LandingDetail }) {
  const n = d.now;
  const b = d.before;
  const ch = (a: number | null, z: number | null) =>
    a === null || z === null ? null : z > 0 ? (a - z) / z : a > 0 ? null : 0;
  const split = (rows: LandingDetail['channels'], label: (k: string) => string = (k) => k) =>
    rows.map((r) => ({
      key: r.key,
      label: label(r.key),
      value: r.sessions,
      sub: r.converting ? `${fmtNum(r.converting)} converted` : undefined,
    }));

  return (
    <div className="mt-4 space-y-5">
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Kpi
          label="Visits began here"
          value={fmtNum(n.sessions)}
          change={ch(n.sessions, b.sessions)}
        />
        <Kpi
          label="Bounce"
          value={fmtPct(n.bounceRate)}
          change={ch(n.bounceRate, b.bounceRate)}
          inverse
        />
        <Kpi
          label="Pages per visit"
          value={n.avgPages === null ? '—' : n.avgPages.toFixed(1)}
          change={ch(n.avgPages, b.avgPages)}
        />
        <Kpi
          label="Time in use"
          value={fmtMs(n.avgActiveMs)}
          change={ch(n.avgActiveMs, b.avgActiveMs)}
        />
        <Kpi
          label="Went to key pages"
          value={fmtPct(n.keyPageRate)}
          change={ch(n.keyPageRate, b.keyPageRate)}
        />
        <Kpi
          label="Converted"
          value={fmtPct(n.conversionRate, 1)}
          change={ch(n.conversionRate, b.conversionRate)}
          sub={fmtCount(n.converting, 'visit')}
        />
      </div>
      <Panel title="Visits that began here, by day">
        <TrendChart
          height={200}
          data={d.days.map((x) => ({
            label: fmtDay(x.day),
            sessions: x.sessions,
            converting: x.converting,
          }))}
          xKey="label"
          series={[
            { key: 'sessions', name: 'Visits', colour: VIZ.series[0] },
            { key: 'converting', name: 'Converted', colour: VIZ.series[2] },
          ]}
        />
      </Panel>
      <div className="grid gap-5 lg:grid-cols-3">
        <Panel title="Channels">
          <BarList rows={split(d.channels)} />
        </Panel>
        <Panel title="Sources">
          <BarList rows={split(d.sources)} />
        </Panel>
        <Panel title="Campaigns">
          <BarList
            rows={split(d.campaigns.filter((c) => c.key !== '(none)'))}
            empty="No campaign tags."
          />
        </Panel>
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        <Panel title="The page after" note="Or that the visit ended here.">
          <BarList rows={d.next.map((x) => ({ key: x.key, label: x.key, value: x.sessions }))} />
        </Panel>
        <Panel title="Clicked here to go on">
          <BarList
            rows={d.ctas.map((c, i) => ({ key: String(i), label: viaLabel(c), value: c.sessions }))}
            empty="No clicks that led on yet."
          />
        </Panel>
        <Panel title="Where the visit was left" note="Visits of two pages or more.">
          <BarList rows={d.ends.map((x) => ({ key: x.key, label: x.key, value: x.sessions }))} />
        </Panel>
      </div>
      <div className="grid gap-5 lg:grid-cols-4">
        <Panel title="Converted">
          <BarList
            colour={VIZ.series[2]}
            rows={d.conversions.map((c) => ({ key: c.name, label: c.label, value: c.sessions }))}
            empty="No conversions yet."
          />
        </Panel>
        <Panel title="Pages per visit">
          <ColumnChart
            height={180}
            data={d.depth.map((x) => ({ label: x.bucket, value: x.sessions }))}
          />
        </Panel>
        <Panel title="Time in use per visit">
          <ColumnChart
            height={180}
            data={d.time.map((x) => ({ label: x.bucket, value: x.sessions }))}
          />
        </Panel>
        <Panel title="Devices and countries">
          <BarList rows={split(d.devices, (k) => DEVICE_LABEL[k] ?? k)} />
          <div className="mt-3">
            <BarList rows={split(d.countries, countryName)} />
          </div>
        </Panel>
      </div>
    </div>
  );
}
