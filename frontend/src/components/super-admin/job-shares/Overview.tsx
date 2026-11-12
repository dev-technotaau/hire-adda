'use client';

import type { ReactNode } from 'react';
import { BarChart } from '@/components/charts';
import { fmtNum, fmtPct } from '@/components/super-admin/resume-insights/Overview';
import { Panel } from '@/components/super-admin/search-insights/Overview';
import type { JobSharesSummary, ShareBreakdownRow } from '@/types/job-shares';
import { CHANNEL_LABEL, ORIGIN_LABEL, ROLE_LABEL, SURFACE_LABEL, labelOf } from './labels';

/* The validated categorical slots 1 and 2 (the same as Resume insights):
   links shared, and the opens they got. */
const SERIES_SHARES = '#2a78d6';
const SERIES_OPENS = '#eb6834';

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

const th = 'px-3 py-2 text-left text-xs font-medium whitespace-nowrap text-[var(--text-secondary)]';
const td = 'px-3 py-2 text-sm text-[var(--text)]';
const num = `${td} text-right tabular-nums`;

/** A breakdown's rows: shares, opens, how many were opened, and what followed. */
function Breakdown({
  rows,
  labels,
  firstHeader,
}: {
  rows: ShareBreakdownRow[];
  labels: Record<string, string>;
  firstHeader: string;
}) {
  if (rows.length === 0) {
    return <p className="py-6 text-center text-sm text-[var(--text-muted)]">Nothing yet.</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[30rem]">
        <thead>
          <tr className="border-b border-[var(--border)]">
            <th className={th}>{firstHeader}</th>
            <th className={`${th} text-right`}>Shared</th>
            <th className={`${th} text-right`}>Opens</th>
            <th className={`${th} text-right`}>Opened</th>
            <th className={`${th} text-right`}>Applied</th>
            <th className={`${th} text-right`}>Went to apply</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-b border-[var(--border)] last:border-0">
              <td className={td}>{labelOf(labels, r.key)}</td>
              <td className={num}>{fmtNum(r.shares)}</td>
              <td className={num}>{fmtNum(r.opens)}</td>
              <td className={num}>{fmtPct(r.shares ? r.openedShares / r.shares : null)}</td>
              <td className={num}>{fmtNum(r.applied)}</td>
              <td className={num}>{fmtNum(r.clickedOut)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** What followed the links: each step, its count, and its share of the links. */
function Followed({ data }: { data: JobSharesSummary }) {
  const steps: Array<{ label: string; value: number; hint: string }> = [
    { label: 'Links shared', value: data.shares, hint: 'made and sent' },
    { label: 'Links opened', value: data.openedShares, hint: 'opened at least once' },
    {
      label: 'People who opened them',
      value: data.people,
      hint: 'not counting the sharer',
    },
    {
      label: 'Signed up or in after opening',
      value: data.signedUp + data.signedIn,
      hint: `${fmtNum(data.signedUp)} new accounts · ${fmtNum(data.signedIn)} signed in`,
    },
    {
      label: 'Applied or went to apply',
      value: data.applied + data.clickedOut,
      hint: `${fmtNum(data.applied)} applied here · ${fmtNum(data.clickedOut)} went to the employer’s site`,
    },
  ];
  const top = Math.max(1, ...steps.map((s) => s.value));
  return (
    <ol className="space-y-2">
      {steps.map((s) => (
        <li key={s.label}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="text-[var(--text)]">{s.label}</span>
            <span className="font-semibold text-[var(--text)] tabular-nums">{fmtNum(s.value)}</span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-[var(--bg-secondary)]">
            <div
              className="h-full rounded-full"
              style={{ width: `${(s.value / top) * 100}%`, backgroundColor: SERIES_SHARES }}
            />
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">{s.hint}</p>
        </li>
      ))}
    </ol>
  );
}

function DaysTable({ rows }: { rows: JobSharesSummary['byDay'] }) {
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
              <th className={`${th} text-right`}>Links shared</th>
              <th className={`${th} text-right`}>Opens</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.day} className="border-t border-[var(--border)]">
                <td className={td}>{dayLabel(r.day)}</td>
                <td className={num}>{fmtNum(r.shares)}</td>
                <td className={num}>{fmtNum(r.opens)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** The job shares overview: the headline numbers, what followed, the days, the breakdowns. */
export default function Overview({ data }: { data: JobSharesSummary }) {
  const days = data.byDay.map((d) => ({
    label: dayLabel(d.day),
    shares: d.shares,
    opens: d.opens,
  }));
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Links shared"
          value={fmtNum(data.shares)}
          sub={`by ${fmtNum(data.sharers)} ${data.sharers === 1 ? 'person' : 'people'}`}
        />
        <Stat
          label="Links opened"
          value={fmtPct(data.openRate)}
          sub={`${fmtNum(data.openedShares)} links · ${fmtNum(data.opens)} opens in all`}
        />
        <Stat
          label="People who opened them"
          value={fmtNum(data.people)}
          sub="not counting the sharer"
        />
        <Stat
          label="Signed up after opening"
          value={fmtNum(data.signedUp)}
          sub={`${fmtNum(data.signedIn)} more signed in`}
        />
        <Stat
          label="Applied after opening"
          value={fmtNum(data.applied)}
          sub="to the shared job, within 30 days"
        />
        <Stat
          label="Went to the employer’s site"
          value={fmtNum(data.clickedOut)}
          sub="to apply to a shared external job"
        />
        <Stat
          label="Saved after opening"
          value={fmtNum(data.saved)}
          sub={`${fmtNum(data.appliedElsewhere)} applied to other jobs within 14 days`}
        />
        <Stat
          label="Passed on"
          value={fmtNum(data.reshares)}
          sub={`links shared again by people who opened one · ${fmtNum(data.cancelled)} share sheets closed without sharing`}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          title="What followed"
          note="From the links shared in this period. Applications, saves and visits to the employer’s site are read from the records themselves."
        >
          <Followed data={data} />
        </Panel>
        <Panel
          title="Links shared and opened by day"
          note="Links by the day they were shared; opens by the day they happened. Days in India time."
        >
          {days.length ? (
            <>
              <BarChart
                data={days}
                xKey="label"
                height={240}
                bars={[
                  { key: 'shares', color: SERIES_SHARES, name: 'Links shared' },
                  { key: 'opens', color: SERIES_OPENS, name: 'Opens' },
                ]}
              />
              <DaysTable rows={data.byDay} />
            </>
          ) : (
            <p className="py-10 text-center text-sm text-[var(--text-muted)]">
              No links shared in this period.
            </p>
          )}
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          title="By where it was shared to"
          note="The network, the copied link, or the device’s share sheet."
        >
          <Breakdown rows={data.byChannel} labels={CHANNEL_LABEL} firstHeader="Shared to" />
        </Panel>
        <Panel title="By where the button was">
          <Breakdown rows={data.bySurface} labels={SURFACE_LABEL} firstHeader="Button on" />
        </Panel>
        <Panel title="By who shared">
          <Breakdown rows={data.byRole} labels={ROLE_LABEL} firstHeader="Shared by" />
        </Panel>
        <Panel title="By the job’s source">
          <Breakdown rows={data.byOrigin} labels={ORIGIN_LABEL} firstHeader="Job" />
        </Panel>
      </div>
    </div>
  );
}
