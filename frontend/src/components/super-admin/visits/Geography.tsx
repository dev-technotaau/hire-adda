'use client';

import { useContext } from 'react';
import dynamic from 'next/dynamic';
import { Info } from 'lucide-react';
import type { GeoReport, GeoRow } from '@/types/visits';
import {
  ChangeChip,
  Comparable,
  Donut,
  Empty,
  Kpi,
  Panel,
  TableFrame,
  countryName,
  fmtCount,
  fmtNum,
  fmtPct,
  td,
  tdNum,
  th,
  thNum,
} from './viz';

const GeoMap = dynamic(() => import('./GeoMap'), {
  ssr: false,
  loading: () => <div className="h-[420px] animate-pulse rounded-lg bg-[var(--bg-secondary)]" />,
});

/** Where visitors are: a map, countries, regions and cities, against the period before */
export default function Geography({
  data,
  onCountry,
}: {
  data: GeoReport;
  onCountry?: (country: string) => void;
}) {
  const known = data.sessions ? data.withCountry / data.sessions : null;
  const withCity = data.sessions ? data.withCity / data.sessions : null;

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi label="Visits" value={fmtNum(data.sessions)} />
        <Kpi
          label="Country known"
          value={fmtPct(known)}
          sub={fmtCount(data.countryCount, 'country', 'countries')}
        />
        <Kpi
          label="City known"
          value={fmtPct(withCity)}
          sub={fmtCount(data.cityCount, 'city', 'cities')}
        />
      </div>

      {data.sessions > 0 && data.withCity === 0 && (
        <div className="flex gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3 text-sm text-[var(--text-secondary)]">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            Only countries are known. For regions, cities and the map at city level, turn on
            Cloudflare’s <strong>Add visitor location headers</strong> managed transform (Rules →
            Transform Rules → Managed Transforms) for hireadda.in. No IP address is kept either way.
          </p>
        </div>
      )}

      <Panel
        title="Where visitors are"
        note={
          data.points.length
            ? 'Each bubble a place (positions rounded to about 10 km), as big as its visits.'
            : 'Each bubble a country, at its rough centre, as big as its visits.'
        }
      >
        {data.sessions ? <GeoMap points={data.points} countries={data.countries} /> : <Empty />}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel title="Countries" note="Click one to filter every tab by it.">
          <GeoTable rows={data.countries} kind="country" onCountry={onCountry} />
        </Panel>
        <Panel title="Share by country">
          <Donut
            data={data.countries.map((c) => ({
              key: c.key,
              label: countryName(c.key),
              value: c.sessions,
            }))}
          />
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Regions" note="States and provinces, the busiest 60 at most.">
          <GeoTable rows={data.regions} kind="region" />
        </Panel>
        <Panel title="Cities" note="The busiest 100 at most.">
          <GeoTable rows={data.cities} kind="city" />
        </Panel>
      </div>
    </div>
  );
}

function GeoTable({
  rows,
  kind,
  onCountry,
}: {
  rows: GeoRow[];
  kind: 'country' | 'region' | 'city';
  onCountry?: (country: string) => void;
}) {
  const comparable = useContext(Comparable);
  if (!rows.length) return <Empty>None known yet.</Empty>;
  return (
    <div className="max-h-[28rem] overflow-y-auto">
      <TableFrame minWidth={comparable ? 560 : 440}>
        <thead className="sticky top-0 bg-[var(--bg-secondary)]">
          <tr>
            <th className={th}>
              {kind === 'country' ? 'Country' : kind === 'region' ? 'Region' : 'City'}
            </th>
            <th className={thNum}>Visits</th>
            {comparable && <th className={th}>Change</th>}
            <th className={thNum}>Engaged</th>
            <th className={thNum}>Converted</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            // Places as Cloudflare names them, accents included ("Jhānsi"): the
            // backend reads its headers as UTF-8 (backend utils/header-text.ts)
            const name =
              kind === 'country'
                ? countryName(r.country)
                : kind === 'region'
                  ? `${r.region}, ${countryName(r.country)}`
                  : `${r.city}${r.region ? `, ${r.region}` : ''}`;
            return (
              <tr key={r.key} className="border-t border-[var(--border)]">
                <td className={td}>
                  {kind === 'country' && r.country && onCountry ? (
                    <button
                      type="button"
                      className="text-left hover:underline"
                      onClick={() => onCountry(r.country!)}
                    >
                      {name}
                    </button>
                  ) : (
                    name
                  )}
                </td>
                <td className={tdNum}>{fmtNum(r.sessions)}</td>
                {comparable && (
                  <td className={td}>
                    <ChangeChip change={r.change} isNew={r.prevSessions === 0 && r.sessions > 0} />
                  </td>
                )}
                <td className={tdNum}>{fmtPct(r.engagedRate)}</td>
                <td className={tdNum}>
                  {fmtNum(r.converting)}{' '}
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {fmtPct(r.conversionRate, 1)}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </TableFrame>
    </div>
  );
}
