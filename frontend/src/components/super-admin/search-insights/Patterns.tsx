'use client';

/**
 * Search patterns (16 Nov 2026): when people search (day of the week against
 * hour, India time), on which search, how many words they type, what they
 * find, how far through the results they go, the places and filters they
 * search with, and the searches day by day against the period before.
 * Charts from the visitor analytics' kit (components/super-admin/visits/viz).
 */

import type { SearchPatterns, SearchSurfaceKey } from '@/types/search-insights';
import { SURFACE_LABEL } from './Overview';
import {
  AsTable,
  BarList,
  ColumnChart,
  HeatGrid,
  Kpi,
  Panel,
  TableFrame,
  TrendChart,
  VIZ,
  WeekHourHeatmap,
  fmtDay,
  fmtNum,
  fmtPct,
  td,
  tdNum,
  th,
  thNum,
} from '@/components/super-admin/visits/viz';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default function PatternsTab({ data }: { data: SearchPatterns }) {
  const n = data.now;
  const c = data.change;
  const surfaceAt = new Map(data.surfaces.map((s) => [`${s.surface}:${s.dow}`, s.searches]));
  const surfaces = [...new Set(data.surfaces.map((s) => s.surface))];

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Searches" value={fmtNum(n.searches)} change={c.searches} />
        <Kpi
          label="People who searched"
          value={fmtNum(n.searchers)}
          change={c.searchers}
          hint="Signed in, or a guest's search session."
        />
        <Kpi
          label="Searches with a result opened"
          value={fmtPct(n.clickRate)}
          change={c.clickRate}
          sub={`${fmtNum(n.clicked)} searches`}
        />
        <Kpi
          label="Searches that found nothing"
          value={fmtPct(n.nothingRate)}
          change={c.nothingRate}
          inverse
          sub={`${fmtNum(n.nothing)} searches`}
        />
      </div>

      <Panel
        title="Searches by day"
        note="This period, the searches with a result opened, and the period before at the same point (dashed)."
      >
        <TrendChart
          data={data.days.map((d) => ({
            label: fmtDay(d.day),
            searches: d.searches,
            clicked: d.clicked,
            before: d.before,
          }))}
          xKey="label"
          series={[
            { key: 'searches', name: 'Searches', colour: VIZ.series[0] },
            { key: 'clicked', name: 'With a result opened', colour: VIZ.series[1] },
            { key: 'before', name: 'Period before', colour: VIZ.muted, dashed: true },
          ]}
        />
      </Panel>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel
          title="When people search"
          note="Searches by day of the week and hour of the day, India time: darker is busier."
        >
          <WeekHourHeatmap
            valueName="Searches"
            cells={data.hours.map((h) => ({ dow: h.dow, hour: h.hour, value: h.searches }))}
          />
        </Panel>
        <Panel
          title="Which search, which day"
          note="Searches by where they were made and the day of the week."
        >
          <HeatGrid
            rows={surfaces.map((s) => ({
              key: s,
              label: SURFACE_LABEL[s as SearchSurfaceKey] ?? s,
            }))}
            cols={DAYS.map((d, i) => ({ key: String(i + 1), label: d }))}
            value={(r, col) => surfaceAt.get(`${r}:${col}`) ?? 0}
            rowHeader="Search"
            colHeader="Day"
            rowLabelWidth={170}
            minCell={44}
            compactCols
          />
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel
          title="Words typed"
          note="Searches by how many words, with how often a result was opened and how often nothing was found."
        >
          <ColumnChart
            height={200}
            valueName="Searches"
            data={data.words.map((w) => ({ label: w.bucket, value: w.searches }))}
          />
          <AsTable
            label="Rates by words typed"
            columns={['Words', 'Searches', 'Opened', 'Nothing']}
            rows={data.words.map((w) => [
              w.bucket,
              fmtNum(w.searches),
              fmtPct(w.clickRate),
              fmtPct(w.nothingRate),
            ])}
          />
        </Panel>
        <Panel
          title="Results found"
          note="Searches by how many results they found, and how often one was opened."
        >
          <ColumnChart
            height={200}
            valueName="Searches"
            colour={VIZ.series[1]}
            data={data.results.map((r) => ({ label: r.bucket, value: r.searches }))}
          />
          <AsTable
            label="Opened by results found"
            columns={['Results', 'Searches', 'Opened']}
            rows={data.results.map((r) => [r.bucket, fmtNum(r.searches), fmtPct(r.clickRate)])}
          />
        </Panel>
        <Panel
          title="How deep into the results"
          note="The furthest results page each search reached."
        >
          <ColumnChart
            height={200}
            valueName="Searches"
            colour={VIZ.series[2]}
            data={data.depth.map((r) => ({ label: r.bucket, value: r.searches }))}
          />
          <AsTable
            label="Opened by depth"
            columns={['Depth', 'Searches', 'Opened']}
            rows={data.depth.map((r) => [r.bucket, fmtNum(r.searches), fmtPct(r.clickRate)])}
          />
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel
          title="Places searched for"
          note="The 25 places searched for most, with how they went."
        >
          {data.locations.length ? (
            <TableFrame minWidth={560}>
              <thead className="bg-[var(--bg-secondary)]">
                <tr>
                  <th className={th}>Place</th>
                  <th className={thNum}>Searches</th>
                  <th className={thNum}>People</th>
                  <th className={thNum}>Opened</th>
                  <th className={thNum}>Nothing</th>
                </tr>
              </thead>
              <tbody>
                {data.locations.map((l) => (
                  <tr key={l.location} className="border-t border-[var(--border)]">
                    <td className={`${td} capitalize`}>{l.location}</td>
                    <td className={tdNum}>{fmtNum(l.searches)}</td>
                    <td className={tdNum}>{fmtNum(l.people)}</td>
                    <td className={tdNum}>{fmtPct(l.clickRate)}</td>
                    <td className={tdNum}>{fmtPct(l.nothingRate)}</td>
                  </tr>
                ))}
              </tbody>
            </TableFrame>
          ) : (
            <p className="py-8 text-center text-sm text-[var(--text-muted)]">
              No places searched for.
            </p>
          )}
        </Panel>
        <Panel
          title="Filters searched with"
          note="Besides the words and the place; recorded from 12 Nov 2026."
        >
          <BarList
            rows={data.filters.map((f) => ({
              key: f.key,
              label: f.key,
              value: f.searches,
              sub: `${fmtPct(f.nothingRate)} nothing`,
            }))}
            empty="No filters recorded."
          />
        </Panel>
      </div>
    </div>
  );
}
