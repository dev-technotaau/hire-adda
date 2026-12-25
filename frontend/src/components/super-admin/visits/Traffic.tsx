'use client';

import { useContext } from 'react';
import type { TrafficReport } from '@/types/visits';
import { CHOICE_LABEL, DEVICE_LABEL, channelColour, pageTypeLabel } from './labels';
import {
  BarList,
  ColumnChart,
  Comparable,
  Donut,
  Kpi,
  Panel,
  TableFrame,
  TrendChart,
  VIZ,
  WeekHourHeatmap,
  ChangeChip,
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
} from './viz';

/**
 * Traffic: who is on the site now, visits and pages against the period
 * before, engagement, by day and hour of the week, by channel, device,
 * browser, system, country, kind of page and consent.
 */
export default function Traffic({
  data,
  onChannel,
  onCountry,
}: {
  data: TrafficReport;
  onChannel?: (channel: string) => void;
  onCountry?: (country: string) => void;
}) {
  const comparable = useContext(Comparable);
  const { now, change, live } = data;
  const days = data.days.map((d) => ({
    label: fmtDay(d.day),
    sessions: d.sessions,
    engaged: d.engaged,
    converting: d.converting,
  }));

  return (
    <div className="space-y-6">
      <Panel
        title="Right now"
        note="Visits with a page shown or left in the last 5 minutes, and the last 30 minutes' page views (as of the report, at most a minute old)."
      >
        <div className="grid gap-4 lg:grid-cols-[14rem_minmax(0,1fr)_minmax(0,1fr)]">
          <div className="flex flex-col justify-center rounded-lg bg-[var(--bg-secondary)] p-4">
            <p className="text-xs text-[var(--text-muted)]">On the site now</p>
            <p className="text-4xl font-bold text-[var(--text)]">{fmtNum(live.activeVisits)}</p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              {fmtCount(live.views30m, 'page view')} in 30 minutes
            </p>
          </div>
          <div>
            <p className="mb-1 text-xs text-[var(--text-muted)]">Page views a minute</p>
            <ColumnChart
              height={140}
              valueName="Page views"
              data={live.perMinute.map((v, i) => ({
                label: i === 29 ? 'now' : i % 5 === 4 ? `-${29 - i}m` : '',
                value: v,
              }))}
            />
          </div>
          <div>
            <p className="mb-1 text-xs text-[var(--text-muted)]">Pages open now</p>
            <BarList
              rows={live.pages.map((p) => ({ key: p.path, label: p.path, value: p.visits }))}
              empty="Nobody right now."
            />
          </div>
        </div>
      </Panel>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Visits" value={fmtNum(now.sessions)} change={change.sessions} />
        <Kpi label="Page views" value={fmtNum(now.views)} change={change.views} />
        <Kpi
          label="People (with analytics consent)"
          value={fmtNum(now.visitors)}
          change={change.visitors}
          sub={`${fmtNum(now.newVisitors)} new · ${fmtNum(now.returningVisitors)} returning`}
          hint="Only browsers with analytics consent carry an id, so people are counted only among them."
        />
        <Kpi
          label="Engaged visits"
          value={fmtPct(now.engagedRate)}
          change={change.engagedRate}
          sub={fmtCount(now.engagedSessions, 'visit')}
          hint="Two pages or more, 10 seconds in use, or a conversion (as GA4 counts it)."
        />
        <Kpi
          label="Bounce rate"
          value={fmtPct(now.bounceRate)}
          change={change.bounceRate}
          inverse
          hint="One page, under 10 seconds in use, no conversion."
        />
        <Kpi
          label="Pages per visit"
          value={now.viewsPerSession === null ? '—' : now.viewsPerSession.toFixed(1)}
          change={change.viewsPerSession}
        />
        <Kpi
          label="Time in use per visit"
          value={fmtMs(now.avgSessionActiveMs)}
          change={change.avgSessionActiveMs}
          sub={`${fmtMs(now.avgPageActiveMs)} a page`}
          hint="Time with the page in view and something done in the last 30 seconds."
        />
        <Kpi
          label="Visits that converted"
          value={fmtPct(now.conversionRate, 1)}
          change={change.conversionRate}
          sub={`${fmtCount(now.convertingSessions, 'visit')} · ${fmtNum(now.signedInSessions)} signed in`}
          hint="Any conversion but signing in, which is only coming back."
        />
      </div>

      <Panel
        title="Visits by day"
        note="All visits, the engaged ones and those that converted (India days). Without analytics consent a visit is one page load."
      >
        <TrendChart
          data={days}
          xKey="label"
          series={[
            { key: 'sessions', name: 'Visits', colour: VIZ.series[0] },
            { key: 'engaged', name: 'Engaged', colour: VIZ.series[1] },
            { key: 'converting', name: 'Converted', colour: VIZ.series[2] },
          ]}
        />
      </Panel>

      <Panel
        title="When visitors come: day and hour"
        note="Visits by day of the week and hour of the day, India time: darker is busier."
      >
        <WeekHourHeatmap
          cells={data.hours.map((h) => ({ dow: h.dow, hour: h.hour, value: h.sessions }))}
        />
      </Panel>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel
          title="Channels"
          note="Where visits came from: campaign tags first, then the referring site. Click one to filter every tab by it."
        >
          <TableFrame minWidth={620}>
            <thead className="bg-[var(--bg-secondary)]">
              <tr>
                <th className={th}>Channel</th>
                <th className={thNum}>Visits</th>
                {comparable && <th className={th}>Change</th>}
                <th className={thNum}>Engaged</th>
                <th className={thNum}>Converted</th>
                <th className={thNum}>Rate</th>
              </tr>
            </thead>
            <tbody>
              {data.channels.map((c) => (
                <tr key={c.channel} className="border-t border-[var(--border)]">
                  <td className={td}>
                    <button
                      type="button"
                      onClick={() => onChannel?.(c.channel)}
                      className="flex items-center gap-2 text-left hover:underline"
                    >
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-sm"
                        style={{ background: channelColour(c.channel) }}
                        aria-hidden="true"
                      />
                      {c.channel}
                    </button>
                  </td>
                  <td className={tdNum}>{fmtNum(c.sessions)}</td>
                  {comparable && (
                    <td className={td}>
                      <ChangeChip change={c.change} isNew={c.before === 0 && c.sessions > 0} />
                    </td>
                  )}
                  <td className={tdNum}>{fmtPct(c.engagedRate)}</td>
                  <td className={tdNum}>{fmtNum(c.converting)}</td>
                  <td className={tdNum}>{fmtPct(c.conversionRate, 1)}</td>
                </tr>
              ))}
            </tbody>
          </TableFrame>
        </Panel>
        <Panel title="Visits by channel">
          <Donut
            data={data.channels.map((c) => ({
              key: c.channel,
              label: c.channel,
              value: c.sessions,
            }))}
            colourOf={channelColour}
          />
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title="Devices">
          <Donut
            data={data.devices.map((d) => ({
              key: d.key,
              label: DEVICE_LABEL[d.key] ?? d.key,
              value: d.sessions,
            }))}
          />
        </Panel>
        <Panel title="Browsers">
          <BarList
            rows={data.browsers.map((b) => ({ key: b.key, label: b.key, value: b.sessions }))}
          />
        </Panel>
        <Panel title="Operating systems">
          <BarList
            rows={data.systems.map((s) => ({ key: s.key, label: s.key, value: s.sessions }))}
          />
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title="Countries" note="Click one to filter by it.">
          <BarList
            rows={data.countries.map((c) => ({
              key: c.key,
              label: countryName(c.key),
              value: c.sessions,
              onClick: c.key !== '(unknown)' ? () => onCountry?.(c.key) : undefined,
            }))}
          />
        </Panel>
        <Panel title="Kinds of page" note="Page views, and the time in use on each.">
          <BarList
            rows={data.pageTypes.map((p) => ({
              key: p.key,
              label: pageTypeLabel(p.key),
              value: p.views,
              sub: fmtMs(p.activeMs),
            }))}
          />
        </Panel>
        <Panel
          title="Cookie choices"
          note="The choice each visit ended with. Only when analytics is allowed do a person's page loads join into one visit."
        >
          <BarList
            rows={data.consent.map((c) => ({
              key: c.key,
              label: CHOICE_LABEL[c.key] ?? c.key,
              value: c.sessions,
              sub: fmtPct(c.sessions / (now.sessions || 1)),
            }))}
          />
        </Panel>
      </div>
    </div>
  );
}
