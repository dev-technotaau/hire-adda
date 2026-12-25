'use client';

import { useContext, useMemo, useState } from 'react';
import type { EntryPointsReport } from '@/types/visits';
import {
  channelColour,
  codeWords,
  pageTypeLabel,
  placeLabel,
  viaLabel,
  windowLabel,
} from './labels';
import {
  BarList,
  ChangeChip,
  Comparable,
  Empty,
  HeatGrid,
  Kpi,
  Panel,
  TableFrame,
  VIZ,
  fmtCount,
  fmtNum,
  fmtPct,
  td,
  tdNum,
  th,
  thNum,
} from './viz';
import Tooltip from '@/components/ui/Tooltip';

/**
 * Entry points and calls to action: how people reach the sign-up, sign-in,
 * enquiry, contact, pricing and checkout pages and the contact and enquiry
 * windows, from which page and which button or link, and what followed.
 */
export default function EntryPoints({ data }: { data: EntryPointsReport }) {
  const comparable = useContext(Comparable);
  const [target, setTarget] = useState(data.targets[0]?.pageType ?? 'auth_register');
  const chosen = data.targets.find((t) => t.pageType === target) ?? data.targets[0];

  const matrix = useMemo(() => {
    const at = new Map(data.matrix.map((m) => [`${m.from}\u0000${m.to}`, m.views]));
    const fromTotals = new Map<string, number>();
    const toTotals = new Map<string, number>();
    for (const m of data.matrix) {
      fromTotals.set(m.from, (fromTotals.get(m.from) ?? 0) + m.views);
      toTotals.set(m.to, (toTotals.get(m.to) ?? 0) + m.views);
    }
    return {
      rows: [...fromTotals.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 14)
        .map(([k]) => k),
      cols: [...toTotals.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k),
      at,
    };
  }, [data.matrix]);

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {data.targets.map((t) => (
          <button
            key={t.pageType}
            type="button"
            onClick={() => setTarget(t.pageType)}
            aria-pressed={t.pageType === chosen?.pageType}
            className={`rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
              t.pageType === chosen?.pageType ? 'ring-2 ring-[var(--primary)]' : ''
            }`}
          >
            <Kpi
              label={t.label}
              value={fmtNum(t.views)}
              change={t.change}
              sub={
                t.sessions
                  ? `${fmtPct(t.conversionRate, 1)} ${t.pageType === 'auth_login' ? 'signed in or converted' : 'converted'}`
                  : 'No visits'
              }
            />
          </button>
        ))}
      </div>

      {chosen && (
        <Panel
          title={`How people reach the ${chosen.label.toLowerCase()}`}
          note={`${fmtNum(chosen.fromSite)} came from another page of the site, ${fmtNum(chosen.fromOutside)} began their visit here. ${fmtNum(chosen.converting)} of ${fmtCount(chosen.sessions, 'visit')} ${chosen.pageType === 'auth_login' ? 'signed in or converted' : 'converted'} after it.`}
        >
          <div className="grid gap-5 lg:grid-cols-2 xl:grid-cols-4">
            <div>
              <p className="mb-2 text-xs font-medium text-[var(--text-secondary)]">
                The button or link clicked
              </p>
              <BarList
                rows={chosen.ctas.map((c, i) => ({
                  key: String(i),
                  label: viaLabel(c),
                  value: c.views,
                  sub: c.fromPage ? `on ${c.fromPage}` : undefined,
                  title: c.fromPage ?? undefined,
                }))}
                empty="No clicks recorded yet."
              />
            </div>
            <div>
              <p className="mb-2 text-xs font-medium text-[var(--text-secondary)]">
                The page they were on
              </p>
              <BarList
                rows={chosen.fromPages.map((p) => ({
                  key: p.key,
                  label: p.key,
                  value: p.views,
                  sub: pageTypeLabel(p.pageType),
                }))}
                empty="None yet."
              />
            </div>
            <div>
              <p className="mb-2 text-xs font-medium text-[var(--text-secondary)]">
                Sources (visits that began here)
              </p>
              <BarList
                rows={chosen.sources.map((s) => ({
                  key: s.key,
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="h-2 w-2 rounded-sm"
                        style={{ background: channelColour(s.channel) }}
                        aria-hidden="true"
                      />
                      {s.key}
                    </span>
                  ),
                  value: s.views,
                  sub: s.channel,
                }))}
                empty="None yet."
              />
              {chosen.campaigns.length > 0 && (
                <>
                  <p className="mt-4 mb-2 text-xs font-medium text-[var(--text-secondary)]">
                    Campaigns
                  </p>
                  <BarList
                    rows={chosen.campaigns.map((c) => ({
                      key: c.key,
                      label: c.key,
                      value: c.views,
                    }))}
                  />
                </>
              )}
            </div>
            <div>
              <p className="mb-2 text-xs font-medium text-[var(--text-secondary)]">
                Then converted
              </p>
              <BarList
                colour={VIZ.series[2]}
                rows={chosen.conversions.map((c) => ({
                  key: c.name,
                  label: c.label,
                  value: c.sessions,
                }))}
                empty="No conversions after it yet."
              />
            </div>
          </div>
        </Panel>
      )}

      <Panel
        title="From which kind of page to which key page or window"
        note="Arrivals at the key pages and windows by the kind of page they came from (or that the visit began there)."
      >
        <HeatGrid
          rows={matrix.rows.map((r) => ({ key: r, label: pageTypeLabel(r) }))}
          cols={matrix.cols.map((c) => ({ key: c, label: pageTypeLabel(c) }))}
          value={(r, c) => matrix.at.get(`${r}\u0000${c}`) ?? 0}
          rowHeader="Came from"
          colHeader="Went to"
          rowLabelWidth={190}
          minCell={46}
        />
      </Panel>

      <Panel
        title="Windows opened"
        note="The contact, callback, enquiry and form windows, what opened them, on which pages, and the visits that converted after."
      >
        {data.modals.length ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {data.modals.map((m) => (
              <div key={m.modal} className="rounded-lg border border-[var(--border)] p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="font-medium text-[var(--text)]">{windowLabel(m.modal)}</p>
                  <span className="flex items-center gap-2 text-sm tabular-nums">
                    {fmtNum(m.opens)}{' '}
                    {comparable && (
                      <ChangeChip change={m.change} isNew={m.prevOpens === 0 && m.opens > 0} />
                    )}
                  </span>
                </div>
                <p className="text-xs text-[var(--text-muted)]">
                  {fmtCount(m.sessions, 'visit')} · {fmtPct(m.conversionRate, 1)} converted after
                </p>
                <p className="mt-3 mb-1 text-xs font-medium text-[var(--text-secondary)]">
                  Opened by
                </p>
                <BarList
                  rows={m.via.map((v) => ({
                    key: v.key,
                    label: v.key === '(not known)' ? 'Not known' : v.key,
                    value: v.opens,
                  }))}
                />
                <p className="mt-3 mb-1 text-xs font-medium text-[var(--text-secondary)]">On</p>
                <BarList
                  rows={m.pages.map((p) => ({
                    key: p.key,
                    label: p.key,
                    value: p.opens,
                    sub: pageTypeLabel(p.pageType),
                  }))}
                />
              </div>
            ))}
          </div>
        ) : (
          <Empty>No windows opened yet (they are counted from 16 Nov 2026).</Empty>
        )}
      </Panel>

      <Panel
        title="Every call to action and link that led somewhere"
        note="The buttons and links clicked that opened another page: where they sat, where they led, and the visits that converted after."
      >
        {data.ctas.length ? (
          <TableFrame minWidth={900}>
            <thead className="bg-[var(--bg-secondary)]">
              <tr>
                <th className={th}>Clicked</th>
                <th className={th}>On</th>
                <th className={th}>Led to</th>
                <th className={thNum}>Times</th>
                <th className={thNum}>Visits</th>
                <th className={thNum}>Converted</th>
                <th className={thNum}>Rate</th>
              </tr>
            </thead>
            <tbody>
              {data.ctas.map((c, i) => (
                <tr key={i} className="border-t border-[var(--border)]">
                  <td className={`${td} max-w-[18rem]`}>
                    <Tooltip content={viaLabel({ ...c, place: null })}>
                      <span className="block truncate font-medium">
                        {viaLabel({ ...c, place: null })}
                      </span>
                    </Tooltip>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {[c.place && codeWords(placeLabel(c.place)), c.cta && codeWords(c.cta)]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </td>
                  <td className={`${td} text-xs`}>{pageTypeLabel(c.fromType)}</td>
                  <td className={`${td} max-w-[14rem] text-xs`}>
                    <Tooltip content={c.topTarget ?? undefined}>
                      <span className="block truncate">
                        {c.topTarget ?? pageTypeLabel(c.toType)}
                      </span>
                    </Tooltip>
                  </td>
                  <td className={tdNum}>{fmtNum(c.navigations)}</td>
                  <td className={tdNum}>{fmtNum(c.sessions)}</td>
                  <td className={tdNum}>{fmtNum(c.converting)}</td>
                  <td className={tdNum}>{fmtPct(c.conversionRate, 1)}</td>
                </tr>
              ))}
            </tbody>
          </TableFrame>
        ) : (
          <Empty>No clicks that led on yet.</Empty>
        )}
      </Panel>

      <Panel
        title="Marked calls to action, clicked"
        note="Every click on the buttons and links marked in the code to be counted, wherever it led."
      >
        <BarList
          rows={data.ctaClicks.map((c) => ({
            key: `${c.cta}|${c.place ?? ''}`,
            label: codeWords(c.cta),
            value: c.clicks,
            sub: c.place ? placeLabel(c.place) : undefined,
            change: c.change,
            isNew: c.prevClicks === 0 && c.clicks > 0,
          }))}
          empty="No marked calls to action clicked."
        />
      </Panel>
    </div>
  );
}
