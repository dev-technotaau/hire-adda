'use client';

import type { ReactNode } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { BarChart } from '@/components/charts';
import { fmtNum, fmtPct } from '@/components/super-admin/resume-insights/Overview';
import { Panel } from '@/components/super-admin/search-insights/Overview';
import type { ConversionsOverview } from '@/types/conversions';

/* The validated categorical palette, in order (the same as the other insight
   pages): each primary conversion keeps its colour whatever is shown. */
export const CONVERSION_COLOURS: Record<string, string> = {
  sign_up: '#2a78d6',
  application_submitted: '#eb6834',
  job_posted: '#1baf7a',
  generate_lead: '#eda100',
};
const CHART_SERIES = ['sign_up', 'application_submitted', 'job_posted', 'generate_lead'] as const;

export const th =
  'px-3 py-2 text-left text-xs font-medium whitespace-nowrap text-[var(--text-secondary)]';
export const td = 'px-3 py-2 text-sm text-[var(--text)]';
export const dayLabel = (day: string) =>
  new Date(`${day}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
export const fmtInr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

/** The change from the period before, with an arrow and words (never colour alone) */
export function Change({ now, before }: { now: number; before: number }) {
  if (!before && !now) return <span className="text-[var(--text-muted)]">—</span>;
  if (!before) return <span className="text-[var(--text-secondary)]">new</span>;
  const change = (now - before) / before;
  const pct = `${Math.abs(Math.round(change * 100))}%`;
  if (Math.abs(change) < 0.005) {
    return (
      <span className="inline-flex items-center gap-0.5 text-[var(--text-muted)]">
        <Minus className="h-3 w-3" aria-hidden="true" /> same
      </span>
    );
  }
  return change > 0 ? (
    <span className="inline-flex items-center gap-0.5 text-[var(--success)]">
      <ArrowUpRight className="h-3 w-3" aria-hidden="true" /> up {pct}
    </span>
  ) : (
    <span className="inline-flex items-center gap-0.5 text-[var(--error)]">
      <ArrowDownRight className="h-3 w-3" aria-hidden="true" /> down {pct}
    </span>
  );
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="rounded-xl border border-[var(--border)] bg-white p-4">
      <p className="text-xs font-medium text-[var(--text-muted)]">{label}</p>
      <p className="mt-1 text-2xl font-bold text-[var(--text)] tabular-nums">{value}</p>
      {sub && <div className="mt-0.5 text-xs text-[var(--text-secondary)]">{sub}</div>}
    </div>
  );
}

const CONSENT_LABEL: Record<string, string> = {
  all: 'Accepted all',
  analytics: 'Analytics only',
  marketing: 'Marketing only',
  none: 'Declined',
  unset: 'Not chosen yet',
  unknown: 'Unknown',
};

/** The overview: visits, conversions against the period before, by day, by source. */
export default function Overview({ data }: { data: ConversionsOverview }) {
  const by = Object.fromEntries(data.conversions.map((c) => [c.name, c]));
  const n = (name: string) => by[name]?.count ?? 0;
  const prev = (name: string) => by[name]?.previous ?? 0;
  const days = data.daily.map((d) => ({
    label: dayLabel(d.day),
    ...Object.fromEntries(CHART_SERIES.map((k) => [k, d.conversions[k] ?? 0])),
  }));
  const consentTotal = data.consent.reduce((s, c) => s + c.visits, 0);

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Visits"
          value={fmtNum(data.visits)}
          sub={
            <>
              <Change now={data.visits} before={data.previousVisits} /> · {fmtNum(data.visitors)}{' '}
              different visitors (with consent)
            </>
          }
        />
        <Stat
          label="Conversion rate"
          value={fmtPct(data.conversionRate)}
          sub="main conversions per visit"
        />
        <Stat
          label="Sign-ups"
          value={fmtNum(n('sign_up'))}
          sub={
            <>
              <Change now={n('sign_up')} before={prev('sign_up')} />
              {data.signUpsByRole.length > 0 &&
                ` · ${data.signUpsByRole
                  .map((r) => `${fmtNum(r.count)} ${r.role.toLowerCase()}`)
                  .join(', ')}`}
            </>
          }
        />
        <Stat
          label="Revenue"
          value={fmtInr(data.revenue)}
          sub={
            <>
              <Change now={data.revenue} before={data.previousRevenue} /> · {fmtNum(n('purchase'))}{' '}
              purchases
            </>
          }
        />
        <Stat
          label="Job applications"
          value={fmtNum(n('application_submitted'))}
          sub={<Change now={n('application_submitted')} before={prev('application_submitted')} />}
        />
        <Stat
          label="Jobs posted"
          value={fmtNum(n('job_posted'))}
          sub={<Change now={n('job_posted')} before={prev('job_posted')} />}
        />
        <Stat
          label="Leads"
          value={fmtNum(n('generate_lead'))}
          sub={<Change now={n('generate_lead')} before={prev('generate_lead')} />}
        />
        <Stat
          label="Calls and WhatsApp"
          value={fmtNum(n('call_click') + n('whatsapp_click'))}
          sub={`${fmtNum(n('call_click'))} calls · ${fmtNum(n('whatsapp_click'))} WhatsApp · ${fmtNum(n('email_click'))} emails · ${fmtNum(n('whatsapp_channel_click'))} WhatsApp channel`}
        />
      </div>

      <Panel
        title="Main conversions by day"
        note="Sign-ups, applications, jobs posted and leads, each counted once (the API's own record where it has one). Days in India time."
      >
        {days.length ? (
          <BarChart
            data={days}
            xKey="label"
            height={260}
            bars={[
              { key: 'sign_up', color: CONVERSION_COLOURS.sign_up, name: 'Sign-ups' },
              {
                key: 'application_submitted',
                color: CONVERSION_COLOURS.application_submitted,
                name: 'Applications',
              },
              { key: 'job_posted', color: CONVERSION_COLOURS.job_posted, name: 'Jobs posted' },
              { key: 'generate_lead', color: CONVERSION_COLOURS.generate_lead, name: 'Leads' },
            ]}
          />
        ) : (
          <p className="py-10 text-center text-sm text-[var(--text-muted)]">
            No conversions in this period.
          </p>
        )}
      </Panel>

      <Panel
        title="Every conversion"
        note="Counted from the API's record where the API knows for certain (marked API), otherwise from the browser. “Browser saw” is how many of the API's the tags in the browser also caught: what ad blockers and closed tabs cost the ad platforms."
      >
        <div className="-mx-4 overflow-x-auto sm:mx-0">
          <table className="w-full min-w-[640px]">
            <thead className="bg-[var(--bg-secondary)]">
              <tr>
                <th className={th}>Conversion</th>
                <th className={`${th} text-right`}>Count</th>
                <th className={th}>Change</th>
                <th className={`${th} text-right`}>Value</th>
                <th className={th}>Counted by</th>
                <th className={`${th} text-right`}>Browser saw</th>
              </tr>
            </thead>
            <tbody>
              {data.conversions.map((c) => (
                <tr key={c.name} className="border-t border-[var(--border)]">
                  <td className={td}>
                    <span className="font-medium">{c.label}</span>
                    {c.primary && (
                      <span className="ml-2 rounded bg-[var(--bg-tertiary)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] uppercase">
                        main
                      </span>
                    )}
                    <span className="block font-mono text-[11px] text-[var(--text-muted)]">
                      {c.name}
                    </span>
                  </td>
                  <td className={`${td} text-right tabular-nums`}>{fmtNum(c.count)}</td>
                  <td className={`${td} text-xs`}>
                    <Change now={c.count} before={c.previous} />
                  </td>
                  <td className={`${td} text-right tabular-nums`}>
                    {c.value ? fmtInr(c.value) : '—'}
                  </td>
                  <td className={`${td} text-xs text-[var(--text-secondary)]`}>
                    {c.source === 'SERVER' ? 'API' : 'Browser'}
                  </td>
                  <td className={`${td} text-right text-xs tabular-nums`}>
                    {c.browserSeen === null
                      ? '—'
                      : `${fmtNum(c.browserSeen)}${c.count ? ` (${fmtPct(c.browserMatch)})` : ''}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          title="Where conversions came from"
          note="The visit's campaign source (utm_source), else the site that sent it, else direct. Login is left out."
        >
          {data.topSources.length ? (
            <div className="-mx-4 overflow-x-auto sm:mx-0">
              <table className="w-full min-w-[420px]">
                <thead className="bg-[var(--bg-secondary)]">
                  <tr>
                    <th className={th}>Source / medium</th>
                    <th className={`${th} text-right`}>Visits</th>
                    <th className={`${th} text-right`}>Conversions</th>
                    <th className={`${th} text-right`}>Rate</th>
                  </tr>
                </thead>
                <tbody>
                  {data.topSources.map((s) => (
                    <tr key={`${s.source}|${s.medium}`} className="border-t border-[var(--border)]">
                      <td className={td}>
                        {s.source} <span className="text-[var(--text-muted)]">/ {s.medium}</span>
                      </td>
                      <td className={`${td} text-right tabular-nums`}>{fmtNum(s.visits)}</td>
                      <td className={`${td} text-right tabular-nums`}>{fmtNum(s.conversions)}</td>
                      <td className={`${td} text-right tabular-nums`}>
                        {s.visits ? fmtPct(s.conversions / s.visits) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="py-6 text-center text-sm text-[var(--text-muted)]">Nothing yet.</p>
          )}
        </Panel>

        <div className="space-y-6">
          <Panel title="Devices" note="Visits and conversions by the device they came on.">
            {data.devices.length ? (
              <table className="w-full">
                <tbody>
                  {data.devices.map((d) => (
                    <tr key={d.device} className="border-t border-[var(--border)] first:border-t-0">
                      <td className={`${td} capitalize`}>{d.device}</td>
                      <td className={`${td} text-right tabular-nums`}>{fmtNum(d.visits)} visits</td>
                      <td className={`${td} text-right tabular-nums`}>
                        {fmtNum(d.conversions)} conversions
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="py-4 text-center text-sm text-[var(--text-muted)]">Nothing yet.</p>
            )}
          </Panel>
          <Panel
            title="Cookie choices at the start of a visit"
            note="Tags that need consent load only for those who gave it. A visit without consent is still counted here, without anything that identifies it."
          >
            {data.consent.length ? (
              <ul className="space-y-2">
                {data.consent.map((c) => {
                  const share = consentTotal ? c.visits / consentTotal : 0;
                  return (
                    <li key={c.choice}>
                      <div className="flex justify-between text-xs">
                        <span className="text-[var(--text)]">
                          {CONSENT_LABEL[c.choice] ?? c.choice}
                        </span>
                        <span className="text-[var(--text-secondary)] tabular-nums">
                          {fmtNum(c.visits)} · {fmtPct(share)}
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--bg-tertiary)]">
                        <div
                          className="h-full rounded-full bg-[#2a78d6]"
                          style={{ width: `${Math.max(2, share * 100)}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="py-4 text-center text-sm text-[var(--text-muted)]">Nothing yet.</p>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
