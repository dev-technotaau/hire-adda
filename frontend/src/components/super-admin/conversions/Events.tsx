'use client';

import { BarChart } from '@/components/charts';
import Select from '@/components/ui/Select';
import { fmtNum } from '@/components/super-admin/resume-insights/Overview';
import { Panel } from '@/components/super-admin/search-insights/Overview';
import type { AttributionReport, AttributionRow, EventsReport } from '@/types/conversions';
import { Change, dayLabel, fmtInr, td, th } from './Overview';
import Tooltip from '@/components/ui/Tooltip';

const CATEGORY_LABEL: Record<string, string> = {
  conversion: 'Conversion',
  funnel: 'Funnel',
  form: 'Form',
  engagement: 'Engagement',
};

/** Every event in the period, one event day by day, and the latest ones (never who) */
export function Events({
  data,
  name,
  onName,
}: {
  data: EventsReport;
  name: string;
  onName: (name: string) => void;
}) {
  const names = [...new Map(data.totals.map((t) => [t.name, t.label])).entries()];
  return (
    <div className="space-y-6">
      <Panel
        title="Every event"
        note="All events Hire Adda kept in the period: API = recorded by the server, Browser = sent by the page."
      >
        <div className="-mx-4 max-h-[28rem] overflow-auto sm:mx-0">
          <table className="w-full min-w-[560px]">
            <thead className="sticky top-0 bg-[var(--bg-secondary)]">
              <tr>
                <th className={th}>Event</th>
                <th className={th}>Kind</th>
                <th className={th}>From</th>
                <th className={`${th} text-right`}>Count</th>
                <th className={th}>Change</th>
              </tr>
            </thead>
            <tbody>
              {data.totals.map((t) => (
                <tr key={`${t.name}|${t.source}`} className="border-t border-[var(--border)]">
                  <td className={td}>
                    <button
                      type="button"
                      className="text-left hover:text-[var(--primary)] hover:underline"
                      onClick={() => onName(t.name)}
                    >
                      {t.label}
                    </button>
                    <span className="block font-mono text-[11px] text-[var(--text-muted)]">
                      {t.name}
                    </span>
                  </td>
                  <td className={`${td} text-xs`}>{CATEGORY_LABEL[t.category] ?? t.category}</td>
                  <td className={`${td} text-xs`}>{t.source === 'SERVER' ? 'API' : 'Browser'}</td>
                  <td className={`${td} text-right tabular-nums`}>{fmtNum(t.count)}</td>
                  <td className={`${td} text-xs`}>
                    <Change now={t.count} before={t.previous} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="One event by day" note="Pick an event to see its days. Days in India time.">
        <Select
          options={[
            { value: '', label: 'Choose an event' },
            ...names.map(([value, label]) => ({ value, label: `${label} (${value})` })),
          ]}
          value={name}
          onChange={onName}
          clearable={false}
          className="mb-3 w-full sm:w-80"
        />
        {data.series && data.series.length > 0 ? (
          <BarChart
            data={data.series.map((d) => ({
              label: dayLabel(d.day),
              web: d.web,
              server: d.server,
            }))}
            xKey="label"
            height={240}
            bars={[
              { key: 'server', color: '#2a78d6', name: 'API' },
              { key: 'web', color: '#eb6834', name: 'Browser' },
            ]}
          />
        ) : (
          <p className="py-6 text-center text-sm text-[var(--text-muted)]">
            {name ? 'None in this period.' : 'No event chosen.'}
          </p>
        )}
      </Panel>

      <Panel
        title="Latest events"
        note="The last 100, newest first: for checking that tracking works. No names, emails or ids: who sent them isn't shown."
      >
        <div className="-mx-4 max-h-[32rem] overflow-auto sm:mx-0">
          <table className="w-full min-w-[820px]">
            <thead className="sticky top-0 bg-[var(--bg-secondary)]">
              <tr>
                <th className={th}>When</th>
                <th className={th}>Event</th>
                <th className={th}>About</th>
                <th className={th}>From</th>
                <th className={th}>Role</th>
                <th className={th}>Device</th>
                <th className={th}>Source</th>
                <th className={th}>Page</th>
                <th className={`${th} text-right`}>Value</th>
              </tr>
            </thead>
            <tbody>
              {data.recent.map((r, i) => (
                <tr key={`${r.at}-${i}`} className="border-t border-[var(--border)]">
                  <td className={`${td} text-xs whitespace-nowrap`}>
                    {new Date(r.at).toLocaleString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </td>
                  <td className={`${td} font-mono text-xs`}>{r.name}</td>
                  <td className={`${td} text-xs`}>
                    {[r.subject, r.step].filter(Boolean).join(' › ') || '—'}
                  </td>
                  <td className={`${td} text-xs`}>{r.source === 'SERVER' ? 'API' : 'Browser'}</td>
                  <td className={`${td} text-xs`}>{r.role?.toLowerCase() ?? '—'}</td>
                  <td className={`${td} text-xs capitalize`}>{r.device ?? '—'}</td>
                  <td className={`${td} text-xs`}>{r.trafficSource}</td>
                  <td className={`${td} max-w-[220px] truncate font-mono text-xs`}>
                    <Tooltip content={r.path ?? ''}>
                      <span className="block truncate">{r.path ?? '—'}</span>
                    </Tooltip>
                  </td>
                  <td className={`${td} text-right text-xs tabular-nums`}>
                    {r.value !== null ? fmtInr(r.value) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

const CLICK_LABEL: Record<string, string> = {
  gclid: 'Google Ads',
  gbraid: 'Google Ads (iOS app)',
  wbraid: 'Google Ads (iOS web)',
  fbclid: 'Meta (Facebook, Instagram)',
  msclkid: 'Microsoft Advertising',
  ttclid: 'TikTok',
  li_fat_id: 'LinkedIn',
  twclid: 'X',
  rdt_cid: 'Reddit',
  ScCid: 'Snapchat',
  epik: 'Pinterest',
  qclid: 'Quora',
};

/** Where visits and conversions came from: sources, campaigns, landing pages, ad clicks */
export function Attribution({ data }: { data: AttributionReport }) {
  return (
    <div className="space-y-6">
      <Panel
        title="Ad clicks"
        note="Visits that arrived from an ad (the ad platform's click id was in the address; only its kind is kept), and what they led to."
      >
        {data.paidClicks.length ? (
          <div className="-mx-4 overflow-x-auto sm:mx-0">
            <table className="w-full min-w-[420px]">
              <thead className="bg-[var(--bg-secondary)]">
                <tr>
                  <th className={th}>Ad platform</th>
                  <th className={`${th} text-right`}>Visits</th>
                  <th className={`${th} text-right`}>Conversions</th>
                </tr>
              </thead>
              <tbody>
                {data.paidClicks.map((p) => (
                  <tr key={p.type} className="border-t border-[var(--border)]">
                    <td className={td}>
                      {CLICK_LABEL[p.type] ?? p.type}{' '}
                      <span className="font-mono text-[11px] text-[var(--text-muted)]">
                        {p.type}
                      </span>
                    </td>
                    <td className={`${td} text-right tabular-nums`}>{fmtNum(p.visits)}</td>
                    <td className={`${td} text-right tabular-nums`}>{fmtNum(p.conversions)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="py-4 text-center text-sm text-[var(--text-muted)]">
            No visits from ads in this period.
          </p>
        )}
      </Panel>
      <AttributionTable
        title="Sources"
        note="utm_source / utm_medium, else the referring site / referral, else (direct) / (none)."
        rows={data.sources}
        conversions={data.conversions}
        keyLabel="Source / medium"
      />
      <AttributionTable
        title="Campaigns"
        note="By utm_campaign."
        rows={data.campaigns}
        conversions={data.conversions}
        keyLabel="Campaign"
      />
      <AttributionTable
        title="Landing pages"
        note="The first page of the visit (tokens taken out)."
        rows={data.landingPages}
        conversions={data.conversions}
        keyLabel="Landing page"
        mono
      />
    </div>
  );
}

function AttributionTable({
  title,
  note,
  rows,
  conversions,
  keyLabel,
  mono,
}: {
  title: string;
  note: string;
  rows: AttributionRow[];
  conversions: { name: string; label: string }[];
  keyLabel: string;
  mono?: boolean;
}) {
  // Only the conversions any row has
  const shown = conversions.filter((c) => rows.some((r) => r.conversions[c.name]));
  return (
    <Panel title={title} note={note}>
      {rows.length ? (
        <div className="-mx-4 overflow-x-auto sm:mx-0">
          <table className="w-full min-w-[640px]">
            <thead className="bg-[var(--bg-secondary)]">
              <tr>
                <th className={th}>{keyLabel}</th>
                <th className={`${th} text-right`}>Visits</th>
                {shown.map((c) => (
                  <th key={c.name} className={`${th} text-right`}>
                    {c.label}
                  </th>
                ))}
                <th className={`${th} text-right`}>All</th>
                <th className={`${th} text-right`}>Revenue</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className="border-t border-[var(--border)]">
                  <td className={`${td} ${mono ? 'font-mono text-xs' : ''} max-w-[260px] truncate`}>
                    <Tooltip content={r.key}>
                      <span className="block truncate">{r.key}</span>
                    </Tooltip>
                  </td>
                  <td className={`${td} text-right tabular-nums`}>{fmtNum(r.visits)}</td>
                  {shown.map((c) => (
                    <td key={c.name} className={`${td} text-right tabular-nums`}>
                      {fmtNum(r.conversions[c.name] ?? 0)}
                    </td>
                  ))}
                  <td className={`${td} text-right font-medium tabular-nums`}>{fmtNum(r.total)}</td>
                  <td className={`${td} text-right tabular-nums`}>
                    {r.revenue ? fmtInr(r.revenue) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="py-4 text-center text-sm text-[var(--text-muted)]">Nothing yet.</p>
      )}
    </Panel>
  );
}
