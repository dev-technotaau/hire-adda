'use client';

import { Info } from 'lucide-react';
import { fmtNum } from '@/components/super-admin/resume-insights/Overview';
import type { PlaceInsightCount, PlaceInsights } from '@/types/search-insights';
import { Panel } from './Overview';

const th = 'px-3 py-2 text-left text-xs font-medium whitespace-nowrap text-[var(--text-secondary)]';
const td = 'px-3 py-2 text-sm text-[var(--text)]';

/** The precisions, most precise first, as people read them */
const PRECISION: Array<[key: string, label: string]> = [
  ['locality', 'Neighbourhood, village or pincode'],
  ['city', 'City or town'],
  ['district', 'District or tehsil only'],
  ['state', 'State only'],
  ['country', 'India only ("Pan India")'],
  ['none', 'Not placed (remote, abroad or unknown)'],
];

const LEVELS: Record<string, string> = {
  country: 'Countries',
  state: 'States and territories',
  region: 'Regions',
  district: 'Districts',
  subdistrict: 'Tehsils and talukas',
  city: 'Cities and towns',
  locality: 'Neighbourhoods',
  village: 'Villages',
};

function PrecisionTable({ data }: { data: PlaceInsights }) {
  const kinds: Array<['jobs' | 'candidates' | 'companies', string]> = [
    ['jobs', 'Open jobs'],
    ['candidates', 'Candidates'],
    ['companies', 'Companies'],
  ];
  return (
    <div className="-mx-4 overflow-x-auto sm:mx-0">
      <table className="min-w-full">
        <thead className="bg-[var(--bg-secondary)]">
          <tr>
            <th className={th}>Most precise place named</th>
            {kinds.map(([key, label]) => (
              <th key={key} className={`${th} text-right`}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border)]">
          {PRECISION.map(([key, label]) => (
            <tr key={key}>
              <td className={td}>{label}</td>
              {kinds.map(([kind]) => (
                <td key={kind} className={`${td} text-right tabular-nums`}>
                  {data.indexed[kind] ? fmtNum(data.precision[kind][key] ?? 0) : '—'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CountList({ rows, empty }: { rows: PlaceInsightCount[]; empty: string }) {
  if (rows.length === 0) return <p className="text-sm text-[var(--text-muted)]">{empty}</p>;
  return (
    <ul className="divide-y divide-[var(--border)]">
      {rows.map((row) => (
        <li key={row.text} className="flex items-center justify-between gap-3 py-1.5 text-sm">
          <span className="min-w-0 break-words text-[var(--text)]">{row.text}</span>
          <span className="shrink-0 text-[var(--text-muted)] tabular-nums">
            {fmtNum(row.count)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Search insights → Places: how well the place search (backend
 * services/places) reads the places it meets. Records by how precisely
 * they're placed, the addresses no place answers (worth adding to the place
 * data), and what people typed in the location boxes: what each was read as,
 * and what was searched as words because no place answers it.
 */
export default function PlacesTab({ data }: { data: PlaceInsights }) {
  const anyIndexed = data.indexed.jobs || data.indexed.candidates || data.indexed.companies;
  return (
    <div className="space-y-5">
      {!anyIndexed && (
        <div className="flex items-start gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-2 text-sm text-[var(--text-secondary)]">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden />
          <span>
            The search indices are being rebuilt with places. Their counts show here once that
            finishes; what people typed is below meanwhile.
          </span>
        </div>
      )}

      <Panel
        title="How precisely records are placed"
        note="Each record by the most precise place it names: a job at Hinjewadi, Pune is in a neighbourhood; one saying only Pan India is India only."
      >
        <PrecisionTable data={data} />
      </Panel>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Panel
          title="Job addresses not placed"
          note="Open jobs whose address names no place the search knows (remote and abroad aside)."
        >
          <CountList rows={data.unplaced.jobs} empty="Every open job is placed." />
        </Panel>
        <Panel
          title="Candidate locations not placed"
          note="Current locations that name no known place."
        >
          <CountList rows={data.unplaced.candidates} empty="Every candidate is placed." />
        </Panel>
        <Panel
          title="Company head offices not placed"
          note="Head offices that name no known place."
        >
          <CountList rows={data.unplaced.companies} empty="Every company is placed." />
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Panel
          title="Typed in location boxes, read as a place"
          note="What people typed or picked over the period, and the place each was read as."
        >
          {data.typed.read.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">Nothing over this period.</p>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {data.typed.read.map((row) => (
                <li
                  key={row.text}
                  className="flex items-center justify-between gap-3 py-1.5 text-sm"
                >
                  <span className="min-w-0 break-words">
                    <span className="text-[var(--text)]">{row.text}</span>
                    {row.place.toLowerCase() !== row.text.toLowerCase() && (
                      <span className="text-[var(--text-muted)]"> → {row.place}</span>
                    )}
                  </span>
                  <span className="shrink-0 text-[var(--text-muted)] tabular-nums">
                    {fmtNum(row.count)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel
          title="Typed in location boxes, searched as words"
          note="Entries no place answers: searched as words of the address. New towns and spellings worth adding."
        >
          <CountList rows={data.typed.unread} empty="Every entry was read as a place." />
        </Panel>
      </div>

      <Panel
        title="The place data"
        note="States, districts, tehsils, cities, towns, neighbourhoods, villages and regions the search knows, plus India Post's pincodes and post-office areas."
      >
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          {Object.entries(LEVELS).map(([level, label]) => (
            <div key={level}>
              <dt className="text-xs text-[var(--text-muted)]">{label}</dt>
              <dd className="font-semibold text-[var(--text)] tabular-nums">
                {fmtNum(data.data.byLevel[level] ?? 0)}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-xs text-[var(--text-muted)]">
          Place data {data.data.version} · pincodes {data.data.pincodes}
        </p>
      </Panel>
    </div>
  );
}
