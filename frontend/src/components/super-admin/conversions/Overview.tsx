'use client';

import { useContext, type ReactNode } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { BarChart } from '@/components/charts';
import { fmtNum, fmtPct } from '@/components/super-admin/resume-insights/Overview';
import { Panel } from '@/components/super-admin/search-insights/Overview';
import { CHOICE_LABEL, DEVICE_LABEL } from '@/components/super-admin/visits/labels';
import { Comparable, fmtCount } from '@/components/super-admin/visits/viz';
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
  const comparable = useContext(Comparable);
  if (!comparable || (!before && !now)) return <span className="text-[var(--text-muted)]">—</span>;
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
    <span className="text-success inline-flex items-center gap-0.5">
      <ArrowUpRight className="h-3 w-3" aria-hidden="true" /> up {pct}
    </span>
  ) : (
    <span className="text-error inline-flex items-center gap-0.5">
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

const ROLE_LABEL: Record<string, string> = { CANDIDATE: 'candidate', EMPLOYER: 'employer' };

/** The visits that converted, of those that came: never over 100%, as conversions per visit could be */
export function Converted({ visits, converting }: { visits: number; converting: number }) {
  if (!visits) return <span className="text-[var(--text-muted)]">—</span>;
  return (
    <>
      {fmtNum(converting)}{' '}
      <span className="text-xs text-[var(--text-muted)]">({fmtPct(converting / visits)})</span>
    </>
  );
}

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
  const comparable = useContext(Comparable);
  /** The change beside what else there is to say, or that alone */
  const sub = (now: number, before: number, more?: string) =>
    comparable ? (
      <>
        <Change now={now} before={before} />
        {more && ` · ${more}`}
      </>
    ) : (
      more
    );

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Visits"
          value={fmtNum(data.visits)}
          sub={sub(
            data.visits,
            data.previousVisits,
            `${fmtCount(data.visitors, 'person', 'people')} among those who allow cookies`,
          )}
        />
        <Stat
          label="Visits that converted"
          value={fmtPct(data.conversionRate)}
          sub={`${fmtNum(data.convertingVisits)} of ${fmtNum(data.visits)}: any conversion below but signing in`}
        />
        <Stat
          label="Sign-ups"
          value={fmtNum(n('sign_up'))}
          sub={sub(
            n('sign_up'),
            prev('sign_up'),
            data.signUpsByRole
              .map((r) => fmtCount(r.count, ROLE_LABEL[r.role] ?? r.role.toLowerCase()))
              .join(', '),
          )}
        />
        <Stat
          label="Revenue"
          value={fmtInr(data.revenue)}
          sub={sub(data.revenue, data.previousRevenue, fmtCount(n('purchase'), 'purchase'))}
        />
        <Stat
          label="Job applications"
          value={fmtNum(n('application_submitted'))}
          sub={sub(n('application_submitted'), prev('application_submitted'), 'on Hire Adda')}
        />
        <Stat
          label="Jobs posted"
          value={fmtNum(n('job_posted'))}
          sub={sub(n('job_posted'), prev('job_posted'), 'by employers')}
        />
        <Stat
          label="Leads"
          value={fmtNum(n('generate_lead'))}
          sub={sub(n('generate_lead'), prev('generate_lead'), 'enquiry forms sent')}
        />
        <Stat
          label="Calls and WhatsApp"
          value={fmtNum(n('call_click') + n('whatsapp_click'))}
          sub={`${fmtCount(n('call_click'), 'call')} · ${fmtNum(n('whatsapp_click'))} WhatsApp. Also ${fmtCount(n('email_click'), 'email')}, ${fmtNum(n('whatsapp_channel_click'))} to the WhatsApp channel`}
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
        note="Counted from the API's record where the API knows for certain (marked API), otherwise from the browser. What staff do is left out. “Browser saw” is how many of the API's the tags in the browser also caught: what ad blockers and closed tabs cost the ad platforms (— where no browser reports it)."
      >
        <div className="-mx-4 overflow-x-auto sm:mx-0">
          <table className="w-full min-w-[640px]">
            <thead className="bg-[var(--bg-secondary)]">
              <tr>
                <th className={th}>Conversion</th>
                <th className={`${th} text-right`}>Count</th>
                {comparable && <th className={th}>Change</th>}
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
                  </td>
                  <td className={`${td} text-right tabular-nums`}>{fmtNum(c.count)}</td>
                  {comparable && (
                    <td className={`${td} text-xs`}>
                      <Change now={c.count} before={c.previous} />
                    </td>
                  )}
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

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel
          title="Where conversions came from"
          note="The visit's campaign source (utm_source), else the site that sent it, else direct. One visit can make several conversions. Signing in isn't one."
        >
          {data.topSources.length ? (
            <div className="-mx-4 overflow-x-auto sm:mx-0">
              <table className="w-full min-w-[400px]">
                <thead className="bg-[var(--bg-secondary)]">
                  <tr>
                    <th className={th}>Source / medium</th>
                    <th className={`${th} text-right`}>Visits</th>
                    <th className={`${th} text-right`}>Converted</th>
                    <th className={`${th} text-right`}>Conversions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.topSources.map((s) => (
                    <tr key={`${s.source}|${s.medium}`} className="border-t border-[var(--border)]">
                      <td className={`${td} [overflow-wrap:anywhere]`}>
                        {s.source} <span className="text-[var(--text-muted)]">/ {s.medium}</span>
                      </td>
                      <td className={`${td} text-right tabular-nums`}>{fmtNum(s.visits)}</td>
                      <td className={`${td} text-right whitespace-nowrap tabular-nums`}>
                        <Converted visits={s.visits} converting={s.converting} />
                      </td>
                      <td className={`${td} text-right tabular-nums`}>{fmtNum(s.conversions)}</td>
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
                      <td className={td}>{DEVICE_LABEL[d.device] ?? d.device}</td>
                      <td className={`${td} text-right tabular-nums`}>
                        {d.visits ? fmtCount(d.visits, 'visit') : '—'}
                      </td>
                      <td className={`${td} text-right tabular-nums`}>
                        {fmtCount(d.conversions, 'conversion')}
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
            title="Cookie choices"
            note="The choice each visit ended with. Tags that need consent load only for those who gave it. A visit without consent is still counted here, without anything that identifies it."
          >
            {data.consent.length ? (
              <ul className="space-y-2">
                {data.consent.map((c) => {
                  const share = consentTotal ? c.visits / consentTotal : 0;
                  return (
                    <li key={c.choice}>
                      <div className="flex justify-between text-xs">
                        <span className="text-[var(--text)]">
                          {CHOICE_LABEL[c.choice] ?? c.choice}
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
