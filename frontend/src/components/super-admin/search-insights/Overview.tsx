'use client';

import type { ReactNode } from 'react';
import { BarChart } from '@/components/charts';
import { fmtNum, fmtPct } from '@/components/super-admin/resume-insights/Overview';
import type { SearchInsightsSummary, SearchSurfaceKey } from '@/types/search-insights';

/* Chart colours: the validated categorical slot 1 for searches, the reserved
   status pair for "opened something" / "found nothing" (always labelled),
   the same palette as Resume insights. */
const SERIES_SEARCHES = '#2a78d6';
const STATUS_GOOD = '#0ca30c';
const STATUS_CRITICAL = '#d03b3b';

export const SURFACE_LABEL: Record<SearchSurfaceKey, string> = {
  JOBS: 'Public job search',
  CANDIDATE_JOBS: 'Candidates’ job search',
  CANDIDATES: 'CV search (employers)',
  COMPANIES: 'Company directory',
};

const dayLabel = (day: string) =>
  new Date(`${day}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="rounded-xl border border-[var(--border)] bg-white p-4">
      <p className="text-xs font-medium text-[var(--text-muted)]">{label}</p>
      <p className="mt-1 text-2xl font-bold text-[var(--text)]">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{sub}</p>}
    </div>
  );
}

export function Panel({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-[var(--border)] bg-white p-4">
      <h3 className="text-sm font-semibold text-[var(--text)]">{title}</h3>
      {note && <p className="mt-0.5 text-xs text-[var(--text-muted)]">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

const th = 'px-3 py-2 text-left text-xs font-medium whitespace-nowrap text-[var(--text-secondary)]';
const td = 'px-3 py-2 text-sm text-[var(--text)]';

function DaysTable({ rows }: { rows: SearchInsightsSummary['byDay'] }) {
  return (
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer text-xs text-[var(--text-muted)] hover:text-[var(--text)]">
        Days as a table
      </summary>
      <div className="mt-2 max-h-64 overflow-auto rounded-lg border border-[var(--border)]">
        <table className="w-full">
          <thead className="sticky top-0 bg-[var(--bg-secondary)]">
            <tr>
              <th className={th}>Day</th>
              <th className={`${th} text-right`}>Searches</th>
              <th className={`${th} text-right`}>Opened something</th>
              <th className={`${th} text-right`}>Found nothing</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.day} className="border-t border-[var(--border)]">
                <td className={td}>{dayLabel(r.day)}</td>
                <td className={`${td} text-right tabular-nums`}>{fmtNum(r.searches)}</td>
                <td className={`${td} text-right tabular-nums`}>{fmtNum(r.clicked)}</td>
                <td className={`${td} text-right tabular-nums`}>{fmtNum(r.zeroResults)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** The search insights overview: the headline numbers, the days, where opens land. */
export default function Overview({ data }: { data: SearchInsightsSummary }) {
  const days = data.byDay.map((d) => ({
    label: dayLabel(d.day),
    searches: d.searches,
    clicked: d.clicked,
    zeroResults: d.zeroResults,
  }));
  const totalPositionClicks = data.positions.reduce((sum, p) => sum + p.clicks, 0);
  const topThree = data.positions
    .filter((p) => ['1', '2', '3'].includes(p.position))
    .reduce((sum, p) => sum + p.clicks, 0);
  const rescued = data.correctedSearches + data.relaxedSearches;

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Searches"
          value={fmtNum(data.searches)}
          sub={`by ${fmtNum(data.searchers)} ${data.searchers === 1 ? 'person' : 'people'}`}
        />
        <Stat
          label="Opened something"
          value={fmtPct(data.clickRate)}
          sub={`${fmtNum(data.clickedSearches)} searches · ${fmtNum(data.clicks)} results opened`}
        />
        <Stat
          label="Found nothing"
          value={fmtPct(data.zeroResultRate)}
          sub={`${fmtNum(data.zeroResultSearches)} searches with no results at all`}
        />
        <Stat
          label="Rescued by the search"
          value={fmtNum(rescued)}
          sub={`${fmtNum(data.correctedSearches)} spelling corrected · ${fmtNum(data.relaxedSearches)} fewer words`}
        />
        <Stat
          label="Where opened results were"
          value={
            data.avgClickPosition === null
              ? '—'
              : `#${(Math.round(data.avgClickPosition * 10) / 10).toLocaleString('en-IN')}`
          }
          sub={
            totalPositionClicks
              ? `${fmtPct(topThree / totalPositionClicks)} in the top three`
              : 'on average'
          }
        />
        {data.conversions && (
          <Stat
            label="Applied after opening"
            value={fmtPct(data.conversions.rate)}
            sub={`${fmtNum(data.conversions.converted)} of ${fmtNum(data.conversions.opened)} jobs opened by signed-in people`}
          />
        )}
        <Stat
          label="Ranked for the candidate"
          value={fmtNum(data.personalizedSearches)}
          sub={
            data.personalizedSearches
              ? `opened ${fmtPct(data.personalizedClickRate)} · others ${fmtPct(data.otherClickRate)}`
              : 'signed-in candidates’ best-match searches'
          }
        />
      </div>

      <Panel
        title="Searches by day"
        note="Each search counted once, however many pages were looked at. Days in India time."
      >
        {days.length ? (
          <>
            <BarChart
              data={days}
              xKey="label"
              height={260}
              bars={[
                { key: 'searches', color: SERIES_SEARCHES, name: 'Searches' },
                { key: 'clicked', color: STATUS_GOOD, name: 'Opened something' },
                { key: 'zeroResults', color: STATUS_CRITICAL, name: 'Found nothing' },
              ]}
            />
            <DaysTable rows={data.byDay} />
          </>
        ) : (
          <p className="py-10 text-center text-sm text-[var(--text-muted)]">
            No searches in this period.
          </p>
        )}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          title="Where in the results people opened"
          note="Opens by place in the list, earlier pages counted in. Most at the top means the best results come first."
        >
          {data.positions.length ? (
            <>
              <BarChart
                data={data.positions.map((p) => ({ label: `#${p.position}`, clicks: p.clicks }))}
                xKey="label"
                height={220}
                bars={[{ key: 'clicks', color: SERIES_SEARCHES, name: 'Results opened' }]}
              />
              <details className="mt-2 text-sm">
                <summary className="cursor-pointer text-xs text-[var(--text-muted)] hover:text-[var(--text)]">
                  Places as a table
                </summary>
                <table className="mt-2 w-full">
                  <tbody>
                    {data.positions.map((p) => (
                      <tr key={p.position} className="border-t border-[var(--border)]">
                        <td className={td}>#{p.position}</td>
                        <td className={`${td} text-right tabular-nums`}>{fmtNum(p.clicks)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            </>
          ) : (
            <p className="py-10 text-center text-sm text-[var(--text-muted)]">
              Nothing opened from a search in this period.
            </p>
          )}
        </Panel>

        <Panel title="By search" note="Each place people search, side by side.">
          {data.bySurface.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px]">
                <thead>
                  <tr className="border-b border-[var(--border)]">
                    <th className={th}>Search</th>
                    <th className={`${th} text-right`}>Searches</th>
                    <th className={`${th} text-right`}>Opened something</th>
                    <th className={`${th} text-right`}>Found nothing</th>
                  </tr>
                </thead>
                <tbody>
                  {data.bySurface.map((s) => (
                    <tr key={s.surface} className="border-b border-[var(--border)] last:border-0">
                      <td className={td}>{SURFACE_LABEL[s.surface] ?? s.surface}</td>
                      <td className={`${td} text-right tabular-nums`}>{fmtNum(s.searches)}</td>
                      <td className={`${td} text-right tabular-nums`}>{fmtPct(s.clickRate)}</td>
                      <td className={`${td} text-right tabular-nums`}>
                        {fmtPct(s.zeroResultRate)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="py-10 text-center text-sm text-[var(--text-muted)]">
              No searches in this period.
            </p>
          )}
        </Panel>
      </div>
    </div>
  );
}
