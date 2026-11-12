'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowDownRight, ArrowUpRight, Download, Minus } from 'lucide-react';
import Button from '@/components/ui/Button';
import { PERM } from '@/constants/permissions';
import { FUNCTIONAL_AREA_LABELS } from '@/constants/enums';
import { useUrlDate, useUrlParam, useUrlSearch } from '@/hooks/use-url-state';
import { xjService } from '@/services/super-admin-external-jobs.service';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import type {
  Analytics,
  AnalyticsFilter,
  Change,
  Counts,
  KeyCount,
  RecordState,
  SourceMedium,
} from '@/types/external-jobs';
import {
  ErrorBox,
  FilterSelect,
  Loading,
  Section,
  T,
  XJ,
  XjPage,
  fmtNum,
  fmtPct,
  humanise,
  inputCls,
  saveBlob,
  useAct,
  useCan,
  useRouteOptions,
  useSourceOptions,
  RECORD_STATE_LABEL,
} from '@/components/super-admin/external-jobs/ui';
import {
  MEDIUM_LABEL,
  REPORT_REASON_LABEL,
  optionsOf,
} from '@/components/super-admin/external-jobs/labels';

/*
 * Chart colours: the dataviz reference palette's light steps (the console is
 * light-only), validated on the white card surface: slots 1–3 pass every gate;
 * slot 3 (aqua) is under 3:1, so the multi-series chart carries a legend,
 * direct end-labels and a table view.
 */
const VIZ = {
  s1: '#2a78d6',
  s2: '#eb6834',
  s3: '#1baf7a',
  grid: '#e1e0d9',
  axis: '#c3c2b7',
  muted: '#898781',
  ink: '#0b0b0b',
  ink2: '#52514e',
  good: '#006300',
  bad: '#d03b3b',
};

const IST = 330 * 60_000;
const istToday = () => new Date(Date.now() + IST).toISOString().slice(0, 10);
const daysBefore = (iso: string, n: number) =>
  new Date(new Date(`${iso}T00:00:00Z`).getTime() - n * 86_400_000).toISOString().slice(0, 10);
const compact = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 });
const shortDay = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

type Preset = '7' | '30' | '90' | 'custom';

/** The full analytics page (free-routes §3.17): every section, filters, comparison, export. */
export default function AnalyticsPage() {
  // The range and filters live in the address, so a reload or coming back
  // keeps them. A preset's dates always count back from today; only custom
  // dates are kept as picked.
  const [preset, setPreset] = useUrlParam<Preset>('range', '30', ['7', '30', '90', 'custom']);
  const [customFrom, setFrom] = useUrlDate('from');
  const [customTo, setTo] = useUrlDate('to');
  const today = istToday();
  const from =
    preset === 'custom'
      ? customFrom || daysBefore(today, 29)
      : daysBefore(today, Number(preset) - 1);
  const to = preset === 'custom' ? customTo || today : today;
  const [routeId, setRouteId] = useUrlParam('routeId', '');
  const [sourceId, setSourceId] = useUrlParam('sourceId', '');
  const [boardId, setBoardId] = useUrlParam('boardId', '');
  const [medium, setMedium] = useUrlParam('medium', '', ['', ...Object.keys(MEDIUM_LABEL)]);
  const [city, setCity] = useUrlSearch('city');
  const [category, setCategory] = useUrlParam('category', '', [
    '',
    ...Object.keys(FUNCTIONAL_AREA_LABELS),
  ]);
  const [compareParam, setCompareParam] = useUrlParam('compare', 'yes', ['yes', 'no']);
  const compare = compareParam === 'yes';
  const setCompare = (on: boolean) => setCompareParam(on ? 'yes' : 'no');
  const routeOptions = useRouteOptions();
  const sourceOptions = useSourceOptions(routeId || undefined);
  // A source's boards (one employer account each), once a source is picked.
  const { data: boardPage } = useQuery({
    queryKey: [XJ, 'analytics-boards', sourceId],
    queryFn: () => xjService.boards({ sourceId, limit: 200, sort: 'name' }),
    enabled: Boolean(sourceId),
    staleTime: 60_000,
  });
  const boardOptions = (boardPage?.items ?? []).map((b) => ({
    value: b.id,
    label: b.displayName ?? b.boardKey,
  }));
  const { act, busy } = useAct();
  const { can } = useCan();

  const filter: AnalyticsFilter = {
    from,
    to,
    routeId: routeId || undefined,
    sourceId: sourceId || undefined,
    boardId: (sourceId && boardId) || undefined,
    medium: (medium || undefined) as SourceMedium | undefined,
    city: city.trim() || undefined,
    category: category || undefined,
    compare: compare ? 'yes' : 'no',
  };
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: [XJ, 'analytics', filter],
    queryFn: () => xjService.analytics(filter),
    placeholderData: (prev) => prev,
  });

  function pickPreset(p: Preset) {
    setPreset(p);
    if (p !== 'custom') {
      const today = istToday();
      setTo(today);
      setFrom(daysBefore(today, Number(p) - 1));
    }
  }

  async function exportFile(format: 'csv' | 'xlsx') {
    const blob = await act(`export-${format}`, () => xjService.exportAnalytics(filter, format), {
      refresh: false,
    });
    if (blob) saveBlob(blob, `external-jobs-analytics-${from}-to-${to}.${format}`);
  }

  return (
    <XjPage
      title="Analytics"
      description="Built on the nightly per-source rollups, plus live counters for today. Every section follows the filters; the change is against the same length of time just before."
      permission={PERM.EXTERNAL_JOBS_ANALYTICS_VIEW}
      actions={
        can(PERM.EXTERNAL_JOBS_ANALYTICS_EXPORT) ? (
          <>
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Download className="h-4 w-4" />}
              isLoading={busy === 'export-csv'}
              onClick={() => exportFile('csv')}
            >
              CSV
            </Button>
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Download className="h-4 w-4" />}
              isLoading={busy === 'export-xlsx'}
              onClick={() => exportFile('xlsx')}
            >
              Excel
            </Button>
          </>
        ) : null
      }
    >
      {/* One filter row above everything it scopes; date range first. */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg bg-[var(--bg-tertiary)] p-1">
          {(['7', '30', '90', 'custom'] as Preset[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => pickPreset(p)}
              className={`rounded-md px-3 py-1 text-sm ${preset === p ? 'bg-white font-medium shadow-sm' : 'text-[var(--text-secondary)]'}`}
            >
              {p === 'custom' ? 'Custom' : `Last ${p} days`}
            </button>
          ))}
        </div>
        {preset === 'custom' && (
          <>
            <input
              type="date"
              aria-label="From"
              className={`${inputCls} w-40`}
              value={from}
              max={to}
              onChange={(e) => setFrom(e.target.value)}
            />
            <input
              type="date"
              aria-label="To"
              className={`${inputCls} w-40`}
              value={to}
              min={from}
              onChange={(e) => setTo(e.target.value)}
            />
          </>
        )}
        <FilterSelect
          value={routeId}
          onChange={(v) => {
            setRouteId(v);
            setSourceId('');
            setBoardId('');
          }}
          options={routeOptions}
          placeholder="All routes"
          className="w-48"
        />
        <FilterSelect
          value={sourceId}
          onChange={(v) => {
            setSourceId(v);
            setBoardId('');
          }}
          options={sourceOptions}
          placeholder="All sources"
          className="w-52"
        />
        {sourceId && boardOptions.length > 0 && (
          <FilterSelect
            value={boardId}
            onChange={setBoardId}
            options={boardOptions}
            placeholder="All boards"
            className="w-52"
          />
        )}
        <FilterSelect
          value={medium}
          onChange={setMedium}
          options={optionsOf(MEDIUM_LABEL)}
          placeholder="All mediums"
          className="w-40"
        />
        <input
          aria-label="City"
          placeholder="City"
          className={`${inputCls} w-32`}
          value={city}
          onChange={(e) => setCity(e.target.value)}
        />
        <FilterSelect
          value={category}
          onChange={setCategory}
          options={Object.entries(FUNCTIONAL_AREA_LABELS).map(([value, label]) => ({
            value,
            label,
          }))}
          placeholder="All categories"
          className="w-48"
        />
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={compare}
            onChange={(e) => setCompare(e.target.checked)}
            className="accent-primary h-4 w-4"
          />
          Compare
        </label>
      </div>
      {data && (
        <p className="text-xs text-[var(--text-muted)]">
          {data.range.from} to {data.range.to} ({data.range.days} days)
          {data.range.previous
            ? `, against ${data.range.previous.from} to ${data.range.previous.to}`
            : ''}
          . Route, source and medium filter every section; board, city and category filter the
          record-level sections (warehouse, quality, breakdowns).
        </p>
      )}

      {isLoading && <Loading />}
      {error && <ErrorBox error={error} onRetry={() => refetch()} />}
      {data && (
        <div className={`space-y-5 transition-opacity ${isFetching ? 'opacity-60' : ''}`}>
          <EngineSection d={data} />
          <FunnelSection d={data} />
          <FreshnessSection d={data} />
          <RunsSection d={data} />
          <WarehouseSection d={data} />
          <QualitySection d={data} />
          <DedupeSection d={data} />
          <NoticesSection d={data} />
          <EngagementSection d={data} />
          <CompaniesRevenueSection d={data} />
          <BreakdownsSection d={data} />
          <BySourceSection d={data} />
        </div>
      )}
    </XjPage>
  );
}

// ── Figures ──────────────────────────────────────────────────────────────

/** A stat tile: label, value, and the signed change against the previous period. */
function Stat({
  label,
  value,
  change,
  upIsGood = true,
  hint,
}: {
  label: string;
  value: ReactNode;
  change?: Change | null;
  upIsGood?: boolean;
  hint?: ReactNode;
}) {
  const delta = change?.deltaPct ?? null;
  const good = delta === null || delta === 0 ? null : delta > 0 === upIsGood;
  return (
    <div className="rounded-xl border border-[var(--border)] bg-white p-4">
      <div className="text-xs font-medium text-[var(--text-secondary)]">{label}</div>
      <div className="mt-1 text-2xl font-semibold text-[var(--text)]">{value}</div>
      {change && (
        <div
          className="mt-1 flex items-center gap-1 text-xs"
          style={{ color: good === null ? VIZ.muted : good ? VIZ.good : VIZ.bad }}
        >
          {delta === null || delta === 0 ? (
            <Minus className="h-3.5 w-3.5" />
          ) : delta > 0 ? (
            <ArrowUpRight className="h-3.5 w-3.5" />
          ) : (
            <ArrowDownRight className="h-3.5 w-3.5" />
          )}
          <span>{delta === null ? 'no earlier data' : `${delta > 0 ? '+' : ''}${delta}%`}</span>
          <span className="text-[var(--text-muted)]">vs {fmtNum(change.previous)} before</span>
        </div>
      )}
      {hint && <div className="mt-1 text-xs text-[var(--text-muted)]">{hint}</div>}
    </div>
  );
}

function Stats({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">{children}</div>;
}

/** The tooltip: values lead, names follow, each keyed by a short line of its series colour. */
function ChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number; color?: string; dataKey?: string }>;
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-[var(--border)] bg-white px-3 py-2 text-xs shadow-sm">
      <div className="mb-1 text-[var(--text-muted)]">{label ? shortDay(label) : ''}</div>
      {payload.map((p) => (
        <div key={p.dataKey ?? p.name} className="flex items-center gap-2">
          <span className="inline-block h-0.5 w-3 rounded" style={{ background: p.color }} />
          <span className="font-semibold text-[var(--text)]">{fmtNum(p.value ?? 0)}</span>
          <span className="text-[var(--text-secondary)]">{p.name}</span>
        </div>
      ))}
    </div>
  );
}

const axisProps = {
  tickLine: false,
  axisLine: { stroke: VIZ.axis },
  tick: { fill: VIZ.muted, fontSize: 11 },
} as const;

/** One series over time: a 2px line over a 10% wash, with a crosshair tooltip. */
function TrendChart({
  title,
  data,
  dataKey,
  name,
}: {
  title: string;
  data: Array<Record<string, number | string>>;
  dataKey: string;
  name: string;
}) {
  const [table, setTable] = useState(false);
  return (
    <figure className="rounded-xl border border-[var(--border)] bg-white p-4">
      <figcaption className="mb-2 flex items-center justify-between">
        <span className="text-sm font-semibold text-[var(--text)]">{title}</span>
        <TableToggle on={table} onChange={setTable} />
      </figcaption>
      {table ? (
        <SeriesTable data={data} series={[{ key: dataKey, name }]} />
      ) : data.length === 0 ? (
        <EmptyChart />
      ) : (
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke={VIZ.grid} />
              <XAxis dataKey="day" tickFormatter={shortDay} minTickGap={24} {...axisProps} />
              <YAxis
                tickFormatter={(v: number) => compact.format(v)}
                width={44}
                allowDecimals={false}
                {...axisProps}
                axisLine={false}
              />
              <Tooltip content={<ChartTooltip />} cursor={{ stroke: VIZ.axis, strokeWidth: 1 }} />
              <Area
                type="monotone"
                dataKey={dataKey}
                name={name}
                stroke={VIZ.s1}
                strokeWidth={2}
                fill={VIZ.s1}
                fillOpacity={0.1}
                activeDot={{ r: 4, stroke: '#fff', strokeWidth: 2 }}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </figure>
  );
}

/** Up to three series in the same unit, on one axis, with a legend and end labels. */
function MultiLineChart({
  title,
  data,
  series,
}: {
  title: string;
  data: Array<Record<string, number | string>>;
  series: Array<{ key: string; name: string; color: string }>;
}) {
  const [table, setTable] = useState(false);
  const last = data.length - 1;
  return (
    <figure className="rounded-xl border border-[var(--border)] bg-white p-4">
      <figcaption className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-semibold text-[var(--text)]">{title}</span>
        <span className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)]">
          {series.map((s) => (
            <span key={s.key} className="flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-4 rounded" style={{ background: s.color }} />
              {s.name}
            </span>
          ))}
          <TableToggle on={table} onChange={setTable} />
        </span>
      </figcaption>
      {table ? (
        <SeriesTable data={data} series={series} />
      ) : data.length === 0 ? (
        <EmptyChart />
      ) : (
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 64, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke={VIZ.grid} />
              <XAxis dataKey="day" tickFormatter={shortDay} minTickGap={24} {...axisProps} />
              <YAxis
                tickFormatter={(v: number) => compact.format(v)}
                width={44}
                allowDecimals={false}
                {...axisProps}
                axisLine={false}
              />
              <Tooltip content={<ChartTooltip />} cursor={{ stroke: VIZ.axis, strokeWidth: 1 }} />
              {series.map((s) => (
                <Line
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.name}
                  stroke={s.color}
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4, stroke: '#fff', strokeWidth: 2 }}
                  isAnimationActive={false}
                  label={(props: { index?: number; x?: number | string; y?: number | string }) =>
                    props.index === last ? (
                      <text
                        key={`end-${s.key}`}
                        x={Number(props.x) + 6}
                        y={Number(props.y)}
                        dy={4}
                        fontSize={11}
                        fill={VIZ.ink2}
                      >
                        {s.name}
                      </text>
                    ) : (
                      <g key={`none-${s.key}-${props.index}`} />
                    )
                  }
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </figure>
  );
}

/** A histogram: one series, thin columns with 4px rounded tops. */
function ColumnChart({
  title,
  data,
  xKey,
  yKey,
  name,
}: {
  title: string;
  data: Array<Record<string, number | string>>;
  xKey: string;
  yKey: string;
  name: string;
}) {
  const [table, setTable] = useState(false);
  return (
    <figure className="rounded-xl border border-[var(--border)] bg-white p-4">
      <figcaption className="mb-2 flex items-center justify-between">
        <span className="text-sm font-semibold text-[var(--text)]">{title}</span>
        <TableToggle on={table} onChange={setTable} />
      </figcaption>
      {table ? (
        <table className="w-full text-xs">
          <tbody>
            {data.map((r) => (
              <tr key={String(r[xKey])} className="border-t border-[var(--border)]">
                <td className="py-1">{String(r[xKey])}</td>
                <td className="py-1 text-right tabular-nums">{fmtNum(Number(r[yKey]))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : data.length === 0 ? (
        <EmptyChart />
      ) : (
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke={VIZ.grid} />
              <XAxis dataKey={xKey} {...axisProps} />
              <YAxis
                tickFormatter={(v: number) => compact.format(v)}
                width={44}
                allowDecimals={false}
                {...axisProps}
                axisLine={false}
              />
              <Tooltip
                cursor={{ fill: 'rgba(11,11,11,0.04)' }}
                content={({ active, payload, label }) =>
                  active && payload?.length ? (
                    <div className="rounded-lg border border-[var(--border)] bg-white px-3 py-2 text-xs shadow-sm">
                      <span className="font-semibold text-[var(--text)]">
                        {fmtNum(Number(payload[0].value ?? 0))}
                      </span>{' '}
                      <span className="text-[var(--text-secondary)]">
                        {name}, {String(label)}
                      </span>
                    </div>
                  ) : null
                }
              />
              <Bar
                dataKey={yKey}
                name={name}
                fill={VIZ.s1}
                maxBarSize={24}
                radius={[4, 4, 0, 0]}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </figure>
  );
}

function TableToggle({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!on)}
      className="text-primary text-xs hover:underline"
      aria-pressed={on}
    >
      {on ? 'Chart' : 'Table'}
    </button>
  );
}

function EmptyChart() {
  return (
    <div className="flex h-56 items-center justify-center text-sm text-[var(--text-muted)]">
      No data in this period.
    </div>
  );
}

function SeriesTable({
  data,
  series,
}: {
  data: Array<Record<string, number | string>>;
  series: Array<{ key: string; name: string }>;
}) {
  return (
    <div className="max-h-56 overflow-auto">
      <table className="w-full text-xs">
        <thead className="sticky top-0 bg-white text-left text-[var(--text-secondary)]">
          <tr>
            <th className="py-1 font-medium">Day</th>
            {series.map((s) => (
              <th key={s.key} className="py-1 text-right font-medium">
                {s.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((r) => (
            <tr key={String(r.day)} className="border-t border-[var(--border)]">
              <td className="py-1">{shortDay(String(r.day))}</td>
              {series.map((s) => (
                <td key={s.key} className="py-1 text-right tabular-nums">
                  {fmtNum(Number(r[s.key] ?? 0))}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A ranked list with an inline bar per row (a table and a chart at once). */
function BarList({ rows, label }: { rows: KeyCount[]; label?: (key: string) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  if (rows.length === 0) return <p className="text-sm text-[var(--text-muted)]">Nothing yet.</p>;
  return (
    <ul className="space-y-1.5">
      {rows.map((r) => (
        <li
          key={r.key}
          className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 text-sm"
        >
          <div className="min-w-0">
            <div className="truncate text-[var(--text)]" title={label ? label(r.key) : r.key}>
              {label ? label(r.key) : r.key}
            </div>
            <div className="mt-0.5 h-1.5 rounded-full bg-[var(--bg-tertiary)]">
              <div
                className="h-1.5 rounded-full"
                style={{ width: `${(r.n / max) * 100}%`, background: VIZ.s1 }}
              />
            </div>
          </div>
          <span className="text-right text-[var(--text-secondary)] tabular-nums">
            {fmtNum(r.n)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function CountsTable({ counts, label }: { counts: Counts; label?: (k: string) => string }) {
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  if (rows.length === 0) return <p className="text-sm text-[var(--text-muted)]">None.</p>;
  return (
    <table className="w-full text-sm">
      <tbody>
        {rows.map(([k, n]) => (
          <tr key={k} className="border-t border-[var(--border)] first:border-0">
            <td className="py-1.5">{label ? label(k) : humanise(k)}</td>
            <td className="py-1.5 text-right tabular-nums">{fmtNum(n)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const secs = (n: number | null) =>
  n === null
    ? '—'
    : n < 120
      ? `${n} s`
      : n < 7200
        ? `${Math.round(n / 60)} min`
        : `${(n / 3600).toFixed(1)} h`;
const stateLabel = (k: string) => RECORD_STATE_LABEL[k as RecordState] ?? humanise(k);

// ── Sections ─────────────────────────────────────────────────────────────

function EngineSection({ d }: { d: Analytics }) {
  const e = d.engine;
  const routes = Object.entries(e.liveByRoute)
    .map(([key, n]) => ({ key, n }))
    .sort((a, b) => b.n - a.n);
  return (
    <Section title="Engine overview">
      <div className="space-y-4">
        <Stats>
          <Stat
            label="Live external jobs now"
            value={fmtNum(e.liveNow)}
            hint={`${fmtPct(e.externalSharePct)} of all live jobs`}
          />
          <Stat
            label="Live on the last day"
            value={fmtNum(e.activeOnLastDay.current)}
            change={d.range.previous ? e.activeOnLastDay : null}
          />
          <Stat
            label="Added"
            value={fmtNum(e.added.current)}
            change={d.range.previous ? e.added : null}
          />
          <Stat
            label="Updated"
            value={fmtNum(e.updated.current)}
            change={d.range.previous ? e.updated : null}
          />
          <Stat
            label="Closed"
            value={fmtNum(e.closed.current)}
            change={d.range.previous ? e.closed : null}
            upIsGood={false}
          />
          <Stat
            label="Purged"
            value={fmtNum(e.purged.current)}
            change={d.range.previous ? e.purged : null}
            upIsGood={false}
          />
          <Stat
            label="Engine uptime"
            value={fmtPct(e.uptimePct)}
            hint={`${e.hours.running} h running · ${e.hours.paused} h paused · ${e.hours.stopped} h stopped`}
          />
          <Stat
            label="Today so far"
            value={fmtNum(d.today.published)}
            hint={`published · ${fmtNum(d.today.closed)} closed · ${fmtNum(d.today.runs)} runs`}
          />
        </Stats>
        <div className="grid gap-4 lg:grid-cols-2">
          <TrendChart
            title="Live external jobs, per day"
            data={e.series}
            dataKey="activeJobs"
            name="Live jobs"
          />
          <MultiLineChart
            title="Jobs added, updated and closed, per day"
            data={e.series}
            series={[
              { key: 'newJobs', name: 'Added', color: VIZ.s1 },
              { key: 'updatedJobs', name: 'Updated', color: VIZ.s2 },
              { key: 'closedJobs', name: 'Closed', color: VIZ.s3 },
            ]}
          />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <h3 className="mb-2 text-sm font-semibold">Live by route</h3>
            <BarList rows={routes} />
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold">Live by source</h3>
            <BarList
              rows={[...e.liveBySource]
                .sort((a, b) => b.live - a.live)
                .slice(0, 15)
                .map((s) => ({ key: s.source, n: s.live }))}
            />
          </div>
        </div>
        {e.changes.length > 0 && (
          <div>
            <h3 className="mb-2 text-sm font-semibold">Engine state changes</h3>
            <ul className="space-y-1 text-sm">
              {e.changes.map((c, i) => (
                <li key={i}>
                  {new Date(c.at).toLocaleString('en-IN', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                  : {humanise(c.state)}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Section>
  );
}

function FunnelSection({ d }: { d: Analytics }) {
  const f = d.funnel;
  const stages: Array<{ key: string; label: string; n: number }> = [
    { key: 'fetched', label: 'Fetched', n: f.fetched },
    { key: 'parsed', label: 'Parsed', n: f.parsed },
    { key: 'inScope', label: 'In scope (India, fresh, filters)', n: f.inScope },
    { key: 'kept', label: 'New or changed', n: f.created + f.updated },
    { key: 'published', label: 'Published', n: f.published },
  ];
  const max = Math.max(1, f.fetched);
  return (
    <Section
      title="Pipeline funnel"
      description="From what the sources returned to what went live, and where items dropped out."
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-2">
          {stages.map((s) => (
            <div key={s.key}>
              <div className="flex justify-between text-sm">
                <span>{s.label}</span>
                <span className="text-[var(--text-secondary)] tabular-nums">{fmtNum(s.n)}</span>
              </div>
              <div className="mt-1 h-2 rounded-full bg-[var(--bg-tertiary)]">
                <div
                  className="h-2 rounded-full"
                  style={{ width: `${(s.n / max) * 100}%`, background: VIZ.s1 }}
                />
              </div>
            </div>
          ))}
          <p className="pt-2 text-xs text-[var(--text-muted)]">
            Unchanged {fmtNum(f.unchanged)} · staged {fmtNum(f.staged)} · held {fmtNum(f.held)} ·
            duplicates {fmtNum(f.duplicates)} · quarantined {fmtNum(f.quarantined)} · rejected{' '}
            {fmtNum(f.rejected)}
          </p>
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold">Reject reasons</h3>
          <BarList rows={f.rejectCodes.slice(0, 12).map((r) => ({ key: r.code, n: r.n }))} />
        </div>
      </div>
    </Section>
  );
}

function FreshnessSection({ d }: { d: Analytics }) {
  const f = d.freshness;
  const late = f.listLagP95Sec !== null && f.listLagP95Sec > f.targetListRemoveP95Sec;
  const lateRemove = f.removeLagP95Sec !== null && f.removeLagP95Sec > f.targetListRemoveP95Sec;
  return (
    <Section
      title="Freshness and timeliness"
      description={`Target: listed and removed within ${secs(f.targetListRemoveP95Sec)} (p95) of the change at the source.`}
    >
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Stats>
            <Stat label="List lag, p50" value={secs(f.listLagP50Sec)} />
            <Stat
              label="List lag, p95"
              value={secs(f.listLagP95Sec)}
              hint={late ? 'Over target' : 'Within target'}
            />
            <Stat
              label="Remove lag, p95"
              value={secs(f.removeLagP95Sec)}
              hint={lateRemove ? 'Over target' : 'Within target'}
            />
            <Stat
              label="Average age of live jobs"
              value={f.averageAgeDays === null ? '—' : `${f.averageAgeDays} d`}
            />
          </Stats>
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold">Soft-hidden, by reason</h3>
          <CountsTable counts={f.softHidden} />
        </div>
      </div>
    </Section>
  );
}

function RunsSection({ d }: { d: Analytics }) {
  const r = d.runs;
  const cmp = Boolean(d.range.previous);
  return (
    <Section title="Runs and mediums" bodyClassName="p-4">
      <div className="space-y-4">
        <Stats>
          <Stat label="Runs" value={fmtNum(r.total.current)} change={cmp ? r.total : null} />
          <Stat
            label="Failed runs"
            value={fmtNum(r.failed.current)}
            change={cmp ? r.failed : null}
            upIsGood={false}
          />
          <Stat
            label="Suspect runs"
            value={fmtNum(r.suspect.current)}
            change={cmp ? r.suspect : null}
            upIsGood={false}
          />
          <Stat
            label="Open circuits now"
            value={fmtNum(r.openCircuits)}
            hint={`${fmtNum(r.lateOperations)} operation(s) running late`}
          />
        </Stats>
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="min-w-0 lg:col-span-2">
            <DataTable
              id="xj-analytics-runs"
              data={r.table}
              rowKey={(row) => `${row.source}-${row.operation}`}
              exportCsv="run-reliability"
              searchPlaceholder="Search sources…"
              tableClassName={T.table}
              headClassName={T.head}
              rowClassName={T.row}
              emptyText="No runs in this period."
              columns={[
                {
                  id: 'source',
                  header: 'Source',
                  type: 'enum',
                  filter: true,
                  value: (row) => row.source,
                  headerClassName: T.th,
                  cellClassName: T.td,
                  cell: (row) => row.source,
                },
                {
                  id: 'operation',
                  header: 'Operation',
                  type: 'enum',
                  filter: true,
                  value: (row) => humanise(row.operation),
                  headerClassName: T.th,
                  cellClassName: T.td,
                  cell: (row) => humanise(row.operation),
                },
                {
                  id: 'runs',
                  header: 'Runs',
                  type: 'number',
                  value: (row) => row.runs,
                  headerClassName: `${T.th} text-right`,
                  cellClassName: `${T.td} text-right tabular-nums`,
                  cell: (row) => fmtNum(row.runs),
                },
                ...(
                  [
                    ['successPct', 'Success'],
                    ['partialPct', 'Partial'],
                    ['suspectPct', 'Suspect'],
                    ['failurePct', 'Failed'],
                  ] as const
                ).map(
                  ([key, label]): DataTableColumn<(typeof r.table)[number]> => ({
                    id: key,
                    header: label,
                    type: 'number',
                    value: (row) => row[key],
                    headerClassName: `${T.th} text-right`,
                    cellClassName: `${T.td} text-right tabular-nums`,
                    cell: (row) => fmtPct(row[key]),
                  }),
                ),
                {
                  id: 'cancelled',
                  header: 'Cancelled',
                  type: 'number',
                  defaultHidden: true,
                  value: (row) => row.cancelled,
                  headerClassName: `${T.th} text-right`,
                  cellClassName: `${T.td} text-right tabular-nums`,
                  cell: (row) => fmtNum(row.cancelled),
                },
                {
                  id: 'duration',
                  header: 'p50 / p95',
                  label: 'Duration p50 / p95',
                  type: 'number',
                  value: (row) => row.durationP50Ms,
                  exportValue: (row) =>
                    `${row.durationP50Ms === null ? '—' : `${Math.round(row.durationP50Ms / 1000)} s`} / ${
                      row.durationP95Ms === null ? '—' : `${Math.round(row.durationP95Ms / 1000)} s`
                    }`,
                  headerClassName: `${T.th} text-right`,
                  cellClassName: `${T.td} text-right tabular-nums`,
                  cell: (row) => (
                    <>
                      {row.durationP50Ms === null
                        ? '—'
                        : `${Math.round(row.durationP50Ms / 1000)} s`}{' '}
                      /{' '}
                      {row.durationP95Ms === null
                        ? '—'
                        : `${Math.round(row.durationP95Ms / 1000)} s`}
                    </>
                  ),
                },
                {
                  id: 'itemsPerRun',
                  header: 'Items/run',
                  type: 'number',
                  value: (row) => row.itemsPerRun,
                  headerClassName: `${T.th} text-right`,
                  cellClassName: `${T.td} text-right tabular-nums`,
                  cell: (row) => fmtNum(row.itemsPerRun),
                },
              ]}
            />
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold">HTTP responses</h3>
            <CountsTable counts={r.http} label={(k) => k} />
          </div>
        </div>
      </div>
    </Section>
  );
}

function WarehouseSection({ d }: { d: Analytics }) {
  const w = d.warehouse;
  return (
    <Section title="Warehouse">
      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
        <div>
          <h3 className="mb-2 text-sm font-semibold">Records by state</h3>
          <CountsTable counts={w.byState} label={stateLabel} />
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold">Waiting (backlog)</h3>
          {w.backlog.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">Nothing waiting.</p>
          ) : (
            <div className="overflow-x-auto">
              {/* Scrolls sideways on a phone instead of running off the page */}
              <table className="w-full text-sm">
                <tbody>
                  {w.backlog.map((b) => (
                    <tr key={b.state} className="border-t border-[var(--border)] first:border-0">
                      <td className="py-1.5">{stateLabel(b.state)}</td>
                      <td className="py-1.5 text-right tabular-nums">{fmtNum(b.count)}</td>
                      <td className="py-1.5 text-right text-xs text-[var(--text-muted)]">
                        {b.avgAgeHours === null ? '' : `~${b.avgAgeHours} h old`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold">Decisions (all)</h3>
          <CountsTable counts={w.decisions} />
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold">Decisions by a person</h3>
          <CountsTable counts={w.manualDecisions} />
        </div>
      </div>
    </Section>
  );
}

function QualitySection({ d }: { d: Analytics }) {
  const q = d.quality;
  return (
    <Section title="Quality and trust">
      <div className="space-y-4">
        <Stats>
          <Stat
            label="Quarantined"
            value={fmtNum(q.quarantined.current)}
            change={d.range.previous ? q.quarantined : null}
            upIsGood={false}
          />
          <Stat
            label="Scam signals"
            value={fmtNum(q.scamSignals)}
            hint="new records scoring 30 or more"
          />
          <Stat
            label="Dead-link rate"
            value={fmtPct(q.deadLinkRatePct)}
            hint={
              q.deadLinkRatePrevPct === null
                ? 'sampled apply links'
                : `was ${fmtPct(q.deadLinkRatePrevPct)}`
            }
          />
          <Stat
            label="Reports"
            value={fmtNum(q.reports.total)}
            hint={`${fmtPct(q.reports.withinSlaPct)} within SLA · ${fmtNum(q.reports.takedowns)} takedown(s), ${fmtPct(q.reports.takedownsWithinSlaPct)} within 3 h`}
          />
        </Stats>
        <div className="grid gap-4 lg:grid-cols-2">
          <ColumnChart
            title="Quality score of live jobs"
            data={q.distribution}
            xKey="range"
            yKey="n"
            name="live jobs"
          />
          <div>
            <h3 className="mb-2 text-sm font-semibold">Reports by reason</h3>
            <CountsTable
              counts={q.reports.byReason}
              label={(k) =>
                REPORT_REASON_LABEL[k as keyof typeof REPORT_REASON_LABEL] ?? humanise(k)
              }
            />
          </div>
        </div>
      </div>
    </Section>
  );
}

function DedupeSection({ d }: { d: Analytics }) {
  const x = d.dedupe;
  return (
    <Section title="Deduplication">
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-1">
          <h3 className="mb-2 text-sm font-semibold">Duplicate rate per source</h3>
          <div className="overflow-x-auto">
            {/* Scrolls sideways on a phone instead of running off the page */}
            <table className="w-full text-sm">
              <tbody>
                {x.ratePerSource.length === 0 && (
                  <tr>
                    <td className="py-1.5 text-[var(--text-muted)]">None.</td>
                  </tr>
                )}
                {[...x.ratePerSource]
                  .sort((a, b) => (b.ratePct ?? 0) - (a.ratePct ?? 0))
                  .map((s) => (
                    <tr key={s.source} className="border-t border-[var(--border)] first:border-0">
                      <td className="py-1.5">{s.source}</td>
                      <td className="py-1.5 text-right tabular-nums">{fmtPct(s.ratePct)}</td>
                      <td className="py-1.5 text-right text-xs text-[var(--text-muted)]">
                        {fmtNum(s.duplicates)} / {fmtNum(s.records)}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold">Clusters touched</h3>
          <div className="overflow-x-auto">
            {/* Scrolls sideways on a phone instead of running off the page */}
            <table className="w-full text-sm">
              <tbody>
                {x.clusters.length === 0 && (
                  <tr>
                    <td className="py-1.5 text-[var(--text-muted)]">None.</td>
                  </tr>
                )}
                {x.clusters.map((c) => (
                  <tr
                    key={`${c.status}-${c.matchType}`}
                    className="border-t border-[var(--border)] first:border-0"
                  >
                    <td className="py-1.5">
                      {humanise(c.matchType)} · {humanise(c.status)}
                    </td>
                    <td className="py-1.5 text-right tabular-nums">{fmtNum(c.n)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-[var(--text-muted)]">
            {fmtNum(x.reviewed)} reviewed by a person.
          </p>
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold">Sources that win most</h3>
          <BarList rows={x.winners.map((w) => ({ key: w.source, n: w.n }))} />
        </div>
      </div>
    </Section>
  );
}

function NoticesSection({ d }: { d: Analytics }) {
  const n = d.notices;
  return (
    <Section title="Employer notices">
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Stats>
            <Stat
              label="Sent"
              value={fmtNum(n.sent)}
              hint={`${fmtNum(n.delivered)} delivered · ${fmtNum(n.bounced)} bounced`}
            />
            <Stat label="Opt-out rate" value={fmtPct(n.optOutRatePct)} />
            <Stat label="Consent rate" value={fmtPct(n.consentRatePct)} />
            <Stat
              label="Time to consent"
              value={n.timeToConsentHours === null ? '—' : `${n.timeToConsentHours} h`}
              hint={`${fmtNum(n.boardsLive)} board(s) live`}
            />
          </Stats>
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold">Boards by status</h3>
          <CountsTable counts={n.boardsByStatus} />
        </div>
      </div>
    </Section>
  );
}

function EngagementSection({ d }: { d: Analytics }) {
  const g = d.engagement;
  const cmp = Boolean(d.range.previous);
  return (
    <Section title="Candidate engagement">
      <div className="space-y-4">
        <Stats>
          <Stat
            label="Job page views"
            value={fmtNum(g.views.current)}
            change={cmp ? g.views : null}
          />
          <Stat
            label="Apply clicks"
            value={fmtNum(g.applyClicks.current)}
            change={cmp ? g.applyClicks : null}
            hint={`${fmtPct(g.clickThroughPct)} of views`}
          />
          <Stat
            label="Unique clickers"
            value={fmtNum(g.uniqueClickers.current)}
            change={cmp ? g.uniqueClickers : null}
          />
          <Stat label="Saves" value={fmtNum(g.saves.current)} change={cmp ? g.saves : null} />
          {g.shares && (
            <Stat
              label="Shares"
              value={fmtNum(g.shares.current)}
              change={cmp ? g.shares : null}
              hint="Links to these jobs people shared"
            />
          )}
          <Stat
            label="Said they applied"
            value={fmtNum(g.appliedElsewhereYes)}
            hint={`of ${fmtNum(Object.values(g.appliedElsewhere).reduce((a, b) => a + b, 0))} asked`}
          />
          <Stat
            label="Native applications"
            value={fmtNum(g.nativeApplications)}
            hint="for comparison"
          />
        </Stats>
        <div className="grid gap-4 lg:grid-cols-2">
          <TrendChart
            title="Job page views, per day"
            data={d.engine.series}
            dataKey="detailViews"
            name="Views"
          />
          <TrendChart
            title="Apply clicks, per day"
            data={d.engine.series}
            dataKey="outboundClicks"
            name="Apply clicks"
          />
        </div>
      </div>
    </Section>
  );
}

function CompaniesRevenueSection({ d }: { d: Analytics }) {
  const c = d.companies;
  const r = d.revenue;
  const revChange: Change = {
    current: r.estRevenueInr,
    previous: r.previousEstRevenueInr,
    deltaPct:
      r.previousEstRevenueInr > 0
        ? Math.round(
            ((r.estRevenueInr - r.previousEstRevenueInr) / r.previousEstRevenueInr) * 1000,
          ) / 10
        : null,
  };
  const inr = (n: number) => `₹${fmtNum(n)}`;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Section title="Companies">
        <Stats>
          <Stat label="Profiles created" value={fmtNum(c.created)} />
          <Stat
            label="With live jobs"
            value={fmtNum(c.withLiveJobs)}
            hint={`${c.jobsPerCompany} jobs each on average`}
          />
          <Stat
            label="Registration matches"
            value={fmtNum(Object.values(c.registrationMatches).reduce((a, b) => a + b, 0))}
            hint={
              Object.entries(c.registrationMatches)
                .map(([k, v]) => `${humanise(k)} ${v}`)
                .join(' · ') || undefined
            }
          />
        </Stats>
      </Section>
      <Section title="Revenue and cost">
        <Stats>
          <Stat
            label="Estimated revenue (CPC)"
            value={inr(r.estRevenueInr)}
            change={d.range.previous ? { ...revChange, previous: r.previousEstRevenueInr } : null}
          />
          <Stat label="Fetch cost" value={inr(r.costInr)} />
        </Stats>
      </Section>
    </div>
  );
}

function BreakdownsSection({ d }: { d: Analytics }) {
  const b = d.breakdowns;
  return (
    <Section title="Breakdowns of live jobs">
      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        <div>
          <h3 className="mb-2 text-sm font-semibold">City</h3>
          <BarList rows={b.city.slice(0, 12)} />
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold">Category</h3>
          <BarList rows={b.category.slice(0, 12)} label={(k) => FUNCTIONAL_AREA_LABELS[k] ?? k} />
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold">Experience</h3>
          <BarList
            rows={b.experience}
            label={(k) => (k === 'unknown' ? 'Not given' : `${k} years`)}
          />
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold">Job type</h3>
          <BarList rows={b.jobType} label={humanise} />
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold">Top companies</h3>
          <BarList rows={b.topCompanies} />
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold">Top titles</h3>
          <BarList rows={b.topTitles} />
        </div>
      </div>
    </Section>
  );
}

function BySourceSection({ d }: { d: Analytics }) {
  const rows = useMemo(() => [...d.bySource].sort((a, b) => b.active - a.active), [d.bySource]);
  return (
    <Section title="By source" bodyClassName="p-0">
      <div className="p-3">
        <DataTable
          id="xj-analytics-by-source"
          data={rows}
          rowKey={(s) => s.sourceId}
          exportCsv="analytics-by-source"
          searchPlaceholder="Search sources…"
          tableClassName={`${T.table} min-w-[900px]`}
          headClassName={T.head}
          rowClassName={T.row}
          emptyText="No sources in scope."
          columns={[
            {
              id: 'source',
              header: 'Source',
              value: (s) => s.source,
              searchText: (s) => MEDIUM_LABEL[s.medium],
              headerClassName: T.th,
              cellClassName: T.td,
              cell: (s) => (
                <>
                  {s.source}
                  <div className="text-xs text-[var(--text-muted)]">{MEDIUM_LABEL[s.medium]}</div>
                </>
              ),
            },
            {
              id: 'medium',
              header: 'Medium',
              type: 'enum',
              filter: true,
              defaultHidden: true,
              value: (s) => MEDIUM_LABEL[s.medium],
              headerClassName: T.th,
              cellClassName: T.td,
              cell: (s) => MEDIUM_LABEL[s.medium],
            },
            {
              id: 'route',
              header: 'Route',
              type: 'enum',
              filter: true,
              value: (s) => s.route,
              headerClassName: T.th,
              cellClassName: T.td,
              cell: (s) => s.route,
            },
            ...(
              [
                ['active', 'Live (last day)'],
                ['added', 'Added'],
                ['published', 'Published'],
                ['closed', 'Closed'],
                ['views', 'Views'],
                ['clicks', 'Apply clicks'],
              ] as const
            ).map(
              ([key, label]): DataTableColumn<(typeof rows)[number]> => ({
                id: key,
                header: label,
                type: 'number',
                value: (s) => s[key],
                headerClassName: `${T.th} text-right`,
                cellClassName: `${T.td} text-right tabular-nums`,
                cell: (s) => fmtNum(s[key]),
              }),
            ),
            {
              id: 'deadLinks',
              header: 'Dead links',
              type: 'number',
              value: (s) => s.deadLinkRatePct,
              headerClassName: `${T.th} text-right`,
              cellClassName: `${T.td} text-right tabular-nums`,
              cell: (s) => fmtPct(s.deadLinkRatePct),
            },
            {
              id: 'revenue',
              header: 'Est. revenue',
              type: 'number',
              value: (s) => s.estRevenueInr,
              headerClassName: `${T.th} text-right`,
              cellClassName: `${T.td} text-right tabular-nums`,
              cell: (s) => `₹${fmtNum(s.estRevenueInr)}`,
            },
          ]}
        />
      </div>
    </Section>
  );
}
