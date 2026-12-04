'use client';

/**
 * Search insights → Relevance feedback (12 Nov 2026): the answers to "How
 * relevant do you find these jobs?", asked between the job cards of the public
 * job search and of candidates' Find Jobs, once a visit. Each search counts
 * once, by its latest answer.
 * Counts only, like the rest of the page.
 */
import type { ReactNode } from 'react';
import { BarChart } from '@/components/charts';
import { fmtNum, fmtPct } from '@/components/super-admin/resume-insights/Overview';
import { Panel } from '@/components/super-admin/search-insights/Overview';
import type { SearchRelevanceInsights } from '@/types/search-insights';
import { placesText } from '@/lib/places';

/* A diverging scale: the page's reserved status pair at the ends, a neutral
   grey between (dataviz validator: contrast >= 3:1, CVD separation 11.2),
   always with labels, a legend and a table view. */
const NOT_USEFUL = '#d03b3b';
const NEUTRAL = '#80868f';
const VERY_USEFUL = '#0ca30c';

const ANSWERS = [
  { key: 'notUseful', label: 'Not useful', emoji: '😞', color: NOT_USEFUL },
  { key: 'neutral', label: 'Neutral', emoji: '😐', color: NEUTRAL },
  { key: 'veryUseful', label: 'Very useful', emoji: '😍', color: VERY_USEFUL },
] as const;

const dayLabel = (day: string) =>
  new Date(`${day}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

const th = 'px-3 py-2 text-left text-xs font-medium whitespace-nowrap text-[var(--text-secondary)]';
const td = 'px-3 py-2 text-sm text-[var(--text)]';

function Stat({ label, value, sub }: { label: ReactNode; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="rounded-xl border border-[var(--border)] bg-white p-4">
      <p className="text-xs font-medium text-[var(--text-muted)]">{label}</p>
      <p className="mt-1 text-2xl font-bold text-[var(--text)]">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{sub}</p>}
    </div>
  );
}

/** The split of the answers as one bar, each part named with its share */
function SplitBar({ data }: { data: SearchRelevanceInsights }) {
  const parts = ANSWERS.map((a) => ({ ...a, count: data[a.key] })).filter((p) => p.count > 0);
  return (
    <div>
      <div
        className="flex h-4 w-full gap-0.5 overflow-hidden rounded-full bg-[var(--bg-secondary)]"
        role="img"
        aria-label={ANSWERS.map(
          (a) => `${a.label} ${fmtPct(data.responses ? data[a.key] / data.responses : null)}`,
        ).join(', ')}
      >
        {parts.map((p) => (
          <div
            key={p.key}
            className="h-full first:rounded-l-full last:rounded-r-full"
            style={{ width: `${(p.count / data.responses) * 100}%`, backgroundColor: p.color }}
          />
        ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-[var(--text-secondary)]">
        {ANSWERS.map((a) => (
          <li key={a.key} className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: a.color }}
              aria-hidden="true"
            />
            <span aria-hidden="true">{a.emoji}</span>
            {a.label}: {fmtNum(data[a.key])} (
            {fmtPct(data.responses ? data[a.key] / data.responses : null)})
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function RelevanceTab({
  data,
  surface,
}: {
  data: SearchRelevanceInsights;
  /** The search chosen at the top of the page */
  surface: string;
}) {
  const otherSurface = surface !== 'ALL' && surface !== 'JOBS' && surface !== 'CANDIDATE_JOBS';
  if (data.responses === 0) {
    return (
      <div className="rounded-xl border border-[var(--border)] bg-white p-8 text-center">
        <p className="text-3xl" aria-hidden="true">
          😞 😐 😍
        </p>
        <p className="mt-3 text-sm font-semibold text-[var(--text)]">No answers in this period</p>
        <p className="mx-auto mt-1 max-w-lg text-sm text-[var(--text-muted)]">
          {otherSurface
            ? 'Only the job searches ask this question. Choose “Every search”, “Public job search” or “Candidates’ job search” above.'
            : '“How relevant do you find these jobs?” appears between the job cards of the public job search and of candidates’ Find Jobs, once a visit. Answers show here as they come in.'}
        </p>
      </div>
    );
  }

  const days = data.byDay.map((d) => ({ label: dayLabel(d.day), ...d }));
  const net = data.netScore === null ? null : Math.round(data.netScore * 100);

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Answers" value={fmtNum(data.responses)} sub="searches rated, each once" />
        <Stat
          label={
            <>
              <span aria-hidden="true">😍 </span>Very useful
            </>
          }
          value={fmtPct(data.veryUsefulRate)}
          sub={`${fmtNum(data.veryUseful)} answers`}
        />
        <Stat
          label={
            <>
              <span aria-hidden="true">😞 </span>Not useful
            </>
          }
          value={fmtPct(data.notUsefulRate)}
          sub={`${fmtNum(data.notUseful)} answers`}
        />
        <Stat
          label="Net score"
          value={net === null ? '—' : `${net > 0 ? '+' : ''}${net}`}
          sub="very useful minus not useful, in points (−100 to +100)"
        />
      </div>

      <Panel
        title="How the answers split"
        note="Asked between the job cards of the public job search and of candidates’ Find Jobs, once a visit. Pick one search at the top to see its answers alone."
      >
        <SplitBar data={data} />
      </Panel>

      <Panel title="Answers by day" note="Days in India time.">
        <BarChart
          data={days}
          xKey="label"
          height={260}
          stacked
          bars={ANSWERS.map((a) => ({ key: a.key, color: a.color, name: a.label }))}
        />
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer text-xs text-[var(--text-muted)] hover:text-[var(--text)]">
            Days as a table
          </summary>
          <div className="mt-2 max-h-64 overflow-auto rounded-lg border border-[var(--border)]">
            <table className="w-full">
              <thead className="sticky top-0 bg-[var(--bg-secondary)]">
                <tr>
                  <th className={th}>Day</th>
                  {ANSWERS.map((a) => (
                    <th key={a.key} className={`${th} text-right`}>
                      {a.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.byDay.map((r) => (
                  <tr key={r.day} className="border-t border-[var(--border)]">
                    <td className={td}>{dayLabel(r.day)}</td>
                    {ANSWERS.map((a) => (
                      <td key={a.key} className={`${td} text-right tabular-nums`}>
                        {fmtNum(r[a.key])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </Panel>

      <Panel
        title="Searches people found least useful"
        note="The words and place of each search answered “Not useful” at least once, most often first: where the results need work."
      >
        {data.leastUseful.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px]">
              <thead>
                <tr className="border-b border-[var(--border)]">
                  <th className={th}>Words</th>
                  <th className={th}>Place</th>
                  <th className={`${th} text-right`}>Answers</th>
                  {ANSWERS.map((a) => (
                    <th key={a.key} className={`${th} text-right`}>
                      {a.label}
                    </th>
                  ))}
                  <th className={`${th} text-right`}>Results</th>
                </tr>
              </thead>
              <tbody>
                {data.leastUseful.map((r) => (
                  <tr
                    key={`${r.query ?? ''}\u0000${r.location ?? ''}`}
                    className="border-b border-[var(--border)] last:border-0"
                  >
                    <td className={`${td} max-w-[16rem] break-words`}>
                      {r.query ?? (
                        <span className="text-[var(--text-muted)]">Browsing, no words</span>
                      )}
                    </td>
                    <td className={`${td} max-w-[12rem] break-words`}>
                      {r.location ? (
                        placesText(r.location, null, ' or ')
                      ) : (
                        <span className="text-[var(--text-muted)]">Anywhere</span>
                      )}
                    </td>
                    <td className={`${td} text-right tabular-nums`}>{fmtNum(r.responses)}</td>
                    {ANSWERS.map((a) => (
                      <td key={a.key} className={`${td} text-right tabular-nums`}>
                        {fmtNum(r[a.key])}
                      </td>
                    ))}
                    <td className={`${td} text-right tabular-nums`}>
                      {r.avgResults === null ? '—' : fmtNum(Math.round(r.avgResults))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="py-8 text-center text-sm text-[var(--text-muted)]">
            Nobody answered “Not useful” in this period.
          </p>
        )}
      </Panel>
    </div>
  );
}
