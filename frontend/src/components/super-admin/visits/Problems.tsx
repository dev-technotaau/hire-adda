'use client';

import { AlertTriangle, Bug, Gauge, MousePointerClick, SearchX } from 'lucide-react';
import type { ProblemsReport, VitalKey, VitalRating } from '@/types/visits';
import { DEVICE_LABEL, thingLabel } from './labels';
import {
  BarList,
  Empty,
  Kpi,
  Panel,
  StatusPill,
  TableFrame,
  fmtCount,
  fmtNum,
  fmtPct,
  fmtWhen,
  td,
  tdNum,
  th,
  thNum,
} from './viz';
import Tooltip from '@/components/ui/Tooltip';

const change = (now: number, before: number) =>
  before > 0 ? (now - before) / before : now > 0 ? null : 0;

const VITAL_COLUMNS: Array<{ key: VitalKey; label: string; format: (n: number) => string }> = [
  { key: 'lcpMs', label: 'LCP', format: (n) => `${(n / 1000).toFixed(2)} s` },
  { key: 'inpMs', label: 'INP', format: (n) => `${Math.round(n)} ms` },
  { key: 'cls', label: 'CLS', format: (n) => n.toFixed(3) },
  { key: 'ttfbMs', label: 'TTFB', format: (n) => `${Math.round(n)} ms` },
  { key: 'fcpMs', label: 'FCP', format: (n) => `${(n / 1000).toFixed(2)} s` },
];

function Rating({ rating }: { rating: VitalRating }) {
  if (!rating) return null;
  return (
    <StatusPill tone={rating === 'good' ? 'good' : rating === 'fair' ? 'warning' : 'critical'}>
      {rating === 'good' ? 'Good' : rating === 'fair' ? 'Needs work' : 'Poor'}
    </StatusPill>
  );
}

/** Problems: pages not found, script errors, rage and dead clicks, slow pages, quick exits */
export default function Problems({
  data,
  onHeatmap,
}: {
  data: ProblemsReport;
  onHeatmap: (path: string) => void;
}) {
  const s = data.summary;
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Kpi
          label="Pages not found"
          value={fmtNum(s.notFound)}
          change={change(s.notFound, s.prevNotFound)}
          inverse
          sub={`${fmtPct(s.views ? s.notFound / s.views : null, 1)} of views`}
        />
        <Kpi
          label="Script errors"
          value={fmtNum(s.errors)}
          change={change(s.errors, s.prevErrors)}
          inverse
        />
        <Kpi
          label="Rage clicks"
          value={fmtNum(s.rage)}
          change={change(s.rage, s.prevRage)}
          inverse
        />
        <Kpi
          label="Dead clicks"
          value={fmtNum(s.dead)}
          change={change(s.dead, s.prevDead)}
          inverse
        />
        <Kpi
          label="Slow kinds of page"
          value={fmtNum(s.poorPages)}
          sub="poor by Google’s Web Vitals"
        />
      </div>

      <Panel
        title="Pages not found"
        note="Addresses people reached that don't exist, the pages that linked to them and the sites they came from. Fix or redirect the links."
        actions={<SearchX className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />}
      >
        {data.notFound.length ? (
          <TableFrame minWidth={760}>
            <thead className="bg-[var(--bg-secondary)]">
              <tr>
                <th className={th}>Address</th>
                <th className={thNum}>Views</th>
                <th className={thNum}>Visits</th>
                <th className={th}>Linked from</th>
                <th className={th}>Sites</th>
              </tr>
            </thead>
            <tbody>
              {data.notFound.map((r) => (
                <tr key={r.path} className="border-t border-[var(--border)]">
                  <td className={`${td} max-w-[18rem] truncate font-medium`}>
                    <Tooltip content={r.path}>
                      <span className="block truncate">{r.path}</span>
                    </Tooltip>
                  </td>
                  <td className={tdNum}>{fmtNum(r.views)}</td>
                  <td className={tdNum}>{fmtNum(r.sessions)}</td>
                  <td className={`${td} text-xs`}>{r.fromPages.join(', ') || '—'}</td>
                  <td className={`${td} text-xs`}>{r.referrers.join(', ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </TableFrame>
        ) : (
          <Empty>No missing pages reached. Good.</Empty>
        )}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Panel
          title="Script errors"
          note="The errors pages hit, by their first words (no addresses, numbers or emails), the file, and the pages. A page view lists at most three of its errors, so these can add up to fewer than the number above."
          actions={<Bug className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />}
        >
          {data.errors.length ? (
            <TableFrame minWidth={720}>
              <thead className="bg-[var(--bg-secondary)]">
                <tr>
                  <th className={th}>Error</th>
                  <th className={thNum}>Times</th>
                  <th className={thNum}>Visits</th>
                  <th className={th}>Pages</th>
                  <th className={th}>Last</th>
                </tr>
              </thead>
              <tbody>
                {data.errors.map((e, i) => (
                  <tr key={i} className="border-t border-[var(--border)]">
                    <td className={`${td} max-w-[22rem]`}>
                      <Tooltip content={e.message}>
                        <code className="block truncate text-xs">{e.message}</code>
                      </Tooltip>
                      {e.source && (
                        <span className="text-[11px] text-[var(--text-muted)]">{e.source}</span>
                      )}
                    </td>
                    <td className={tdNum}>{fmtNum(e.count)}</td>
                    <td className={tdNum}>{fmtNum(e.sessions)}</td>
                    <td className={`${td} max-w-[12rem] truncate text-xs`}>
                      <Tooltip content={e.pages.join(', ')}>
                        <span className="block truncate">{e.pages.join(', ') || '—'}</span>
                      </Tooltip>
                    </td>
                    <td className={`${td} text-xs whitespace-nowrap`}>{fmtWhen(e.lastAt)}</td>
                  </tr>
                ))}
              </tbody>
            </TableFrame>
          ) : (
            <Empty>No script errors.</Empty>
          )}
        </Panel>
        <Panel title="Errors by kind of address" note="Errors per page view.">
          <BarList
            rows={data.errorPages.map((p) => ({
              key: p.key,
              label: p.key,
              value: p.errors,
              sub: `${(p.perView ?? 0).toFixed(2)} a view`,
            }))}
            empty="No errors."
          />
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          title="Rage clicks"
          note="Clicked three or more times fast on one spot: people expect it to work. Open the page's heatmap to see where."
          actions={
            <MousePointerClick className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
          }
        >
          <ClickList rows={data.rage} onHeatmap={onHeatmap} empty="No rage clicks." />
        </Panel>
        <Panel
          title="Dead clicks"
          note="Clicks on things that look clickable where nothing happened within a second."
          actions={
            <MousePointerClick className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
          }
        >
          <ClickList rows={data.dead} onHeatmap={onHeatmap} empty="No dead clicks." />
        </Panel>
      </div>

      <Panel
        title="Slow pages (Web Vitals)"
        note="Kinds of address by Google's Web Vitals at the 75th percentile (how Google judges a page): largest paint (LCP), response to input (INP), layout shift (CLS), first byte and first paint. Judged by the first three, each once it was measured five times or more."
        actions={<Gauge className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />}
      >
        {data.slow.length ? (
          <TableFrame minWidth={900}>
            <thead className="bg-[var(--bg-secondary)]">
              <tr>
                <th className={th}>Kind of address</th>
                <th className={th}>Overall</th>
                {VITAL_COLUMNS.map((c) => (
                  <th key={c.key} className={thNum}>
                    {c.label}
                  </th>
                ))}
                <th className={thNum}>Measured</th>
              </tr>
            </thead>
            <tbody>
              {data.slow.map((r) => (
                <tr key={r.route} className="border-t border-[var(--border)]">
                  <td className={`${td} max-w-[18rem] truncate`}>
                    <Tooltip content={r.route}>
                      <span className="block truncate">{r.route}</span>
                    </Tooltip>
                  </td>
                  <td className={td}>
                    <Rating rating={r.worst} />
                  </td>
                  {VITAL_COLUMNS.map((c) => {
                    const v = r[c.key];
                    const rating = r.ratings[c.key];
                    return (
                      <td
                        key={c.key}
                        className={`${tdNum} ${rating === 'poor' ? 'font-semibold text-[#a12828]' : rating === 'fair' ? 'text-[#7a5200]' : ''}`}
                      >
                        <Tooltip
                          content={
                            rating
                              ? `${rating === 'good' ? 'Good' : rating === 'fair' ? 'Needs work' : 'Poor'}`
                              : undefined
                          }
                          inline
                        >
                          {v === null ? '—' : c.format(v)}
                        </Tooltip>
                      </td>
                    );
                  })}
                  <td className={tdNum}>{fmtNum(r.samples)}</td>
                </tr>
              ))}
            </tbody>
          </TableFrame>
        ) : (
          <Empty>Not enough measured page views yet.</Empty>
        )}
        {data.vitalsByDevice.length > 0 && (
          <p className="mt-3 text-xs text-[var(--text-secondary)]">
            Site-wide by device:{' '}
            {data.vitalsByDevice
              .filter((d) => d.samples > 0)
              .map(
                (d) =>
                  `${DEVICE_LABEL[d.device] ?? d.device} LCP ${d.lcpMs === null ? '—' : `${(d.lcpMs / 1000).toFixed(2)} s`}, INP ${d.inpMs === null ? '—' : `${Math.round(d.inpMs)} ms`}, CLS ${d.cls === null ? '—' : d.cls.toFixed(3)}`,
              )
              .join(' · ')}
          </p>
        )}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          title="Landing pages left within 5 seconds"
          note="Someone was there (they clicked, or from 24 Dec 2026 moved the mouse or touched the screen) and left within 5 seconds, without another page: it may not match what was promised."
          actions={
            <AlertTriangle className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
          }
        >
          <BarList
            rows={data.quickExits
              .filter((q) => q.quick > 0)
              .map((q) => ({
                key: q.key,
                label: q.key,
                value: q.quick,
                sub: `${fmtPct(q.share)} of ${fmtNum(q.entries)}`,
              }))}
            empty="None."
          />
        </Panel>
        <Panel
          title="Pages people go straight back from"
          note="Back to the page they came from within 10 seconds: not what they expected from the link."
        >
          <BarList
            rows={data.backtracks.map((b) => ({
              key: b.key,
              label: b.key,
              value: b.back,
              sub: `${fmtPct(b.share)} of ${fmtCount(b.views, 'view')}`,
            }))}
            empty="None."
          />
        </Panel>
      </div>
    </div>
  );
}

function ClickList({
  rows,
  onHeatmap,
  empty,
}: {
  rows: ProblemsReport['rage'];
  onHeatmap: (path: string) => void;
  empty: string;
}) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <ul className="divide-y divide-[var(--border)] text-sm">
      {rows.map((r, i) => (
        <li key={i} className="flex items-start justify-between gap-3 py-2">
          <div className="min-w-0">
            <Tooltip content={r.element ?? undefined}>
              <p className="truncate font-medium text-[var(--text)]">
                {r.label ?? thingLabel(r.element)}
              </p>
            </Tooltip>
            <Tooltip content={r.path}>
              <p className="truncate text-xs text-[var(--text-muted)]">{r.path}</p>
            </Tooltip>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <span className="tabular-nums">{fmtNum(r.clicks)}</span>
            <button
              type="button"
              className="text-xs text-[var(--primary)] hover:underline"
              onClick={() => onHeatmap(r.path)}
            >
              Heatmap
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}
