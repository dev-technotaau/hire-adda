'use client';

/**
 * The visitor analytics' charts and pieces (16 Nov 2026): one look for every
 * tab at /super-admin/conversions.
 *
 * Colours: the dataviz reference palette's light steps (the console is
 * light-only), validated on the white card surface: every gate passes; slots
 * 3–5 (aqua, yellow, magenta) are under 3:1 against white, so every chart
 * with them carries visible labels and a table view. Categorical colours go
 * in fixed order and follow the thing, never its rank; magnitude is one hue
 * (blue), light to dark; status colours only ever come with words.
 */

import { createContext, useContext, useId, useMemo, useState, type ReactNode } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import {
  Bar,
  BarChart as RBarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart as RPieChart,
  ResponsiveContainer,
  Tooltip,
  Treemap,
  XAxis,
  YAxis,
} from 'recharts';
import UiTooltip, { usePointerTooltip } from '@/components/ui/Tooltip';

// ═══════════════════════════════════════════════════════════════════════
// Colours and numbers
// ═══════════════════════════════════════════════════════════════════════

export const VIZ = {
  /** Categorical, in this order */
  series: ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948'],
  /** Sequential blue, light → dark (heatmaps, maps, treemaps) */
  ramp: [
    '#cde2fb',
    '#b7d3f6',
    '#9ec5f4',
    '#86b6ef',
    '#6da7ec',
    '#5598e7',
    '#3987e5',
    '#2a78d6',
    '#256abf',
    '#1c5cab',
    '#184f95',
    '#104281',
    '#0d366b',
  ],
  empty: '#f0efec',
  other: '#b8b7b0',
  ink: '#0b0b0b',
  ink2: '#52514e',
  muted: '#898781',
  grid: '#e1e0d9',
  axis: '#c3c2b7',
  good: '#0ca30c',
  goodText: '#006300',
  warning: '#fab219',
  serious: '#ec835a',
  critical: '#d03b3b',
} as const;

/** A sequential colour for a share 0–1 of the largest value (0 = the empty cell) */
export function rampColour(share: number): string {
  if (!(share > 0)) return VIZ.empty;
  const i = Math.min(VIZ.ramp.length - 1, Math.floor(share * (VIZ.ramp.length - 1) + 0.0001));
  return VIZ.ramp[Math.max(0, i)];
}
/** Text that reads on a ramp cell */
export const rampInk = (share: number) => (share > 0.5 ? '#ffffff' : VIZ.ink);

export const fmtNum = (n: number | null | undefined) =>
  n === null || n === undefined || Number.isNaN(n) ? '—' : Math.round(n).toLocaleString('en-IN');
export const fmtCompact = (n: number | null | undefined) =>
  n === null || n === undefined
    ? '—'
    : new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
export const fmtPct = (share: number | null | undefined, digits = 0) =>
  share === null || share === undefined || Number.isNaN(share)
    ? '—'
    : `${(share * 100).toFixed(digits)}%`;
/** "1 visit", "2 visits" */
export const fmtCount = (n: number, one: string, many = `${one}s`) =>
  `${fmtNum(n)} ${n === 1 ? one : many}`;
/** A time: "8 s", "1 min 05 s", "1 h 02 min" */
export function fmtMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return '—';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${String(s % 60).padStart(2, '0')} s`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}
export const fmtDay = (day: string) =>
  new Date(`${day}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
export const fmtWhen = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

const regionNames = (() => {
  try {
    return new Intl.DisplayNames(['en-IN'], { type: 'region' });
  } catch {
    return null;
  }
})();
/** A country's name from its ISO code */
export function countryName(code: string | null | undefined): string {
  if (!code || code === '??') return 'Not known';
  try {
    return regionNames?.of(code) ?? code;
  } catch {
    return code;
  }
}

// ═══════════════════════════════════════════════════════════════════════
// Layout pieces
// ═══════════════════════════════════════════════════════════════════════

export function Panel({
  title,
  note,
  actions,
  children,
  className = '',
}: {
  title: string;
  note?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`min-w-0 rounded-xl border border-[var(--border)] bg-white p-4 ${className}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        {/* Takes the row, so a small icon stays beside it; wide actions still wrap under it on a phone */}
        <div className="min-w-48 flex-1">
          <h3 className="text-sm font-semibold text-[var(--text)]">{title}</h3>
          {note && <p className="mt-0.5 text-xs text-[var(--text-muted)]">{note}</p>}
        </div>
        {actions}
      </div>
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function Empty({ children = 'Nothing in this period yet.' }: { children?: ReactNode }) {
  return <p className="py-8 text-center text-sm text-[var(--text-muted)]">{children}</p>;
}

/**
 * Whether the period before the one shown is on record (backend
 * tracking/visits/period.ts). Without it there is no change to show: "up
 * 4100%" only said that the records began in between.
 */
export const Comparable = createContext(true);

/**
 * A change from the period before, with an arrow and words (never colour
 * alone). `inverse`: a rise is bad (bounces, errors).
 */
export function ChangeChip({
  change,
  inverse = false,
  isNew = false,
}: {
  change: number | null | undefined;
  inverse?: boolean;
  isNew?: boolean;
}) {
  const comparable = useContext(Comparable);
  if (isNew && comparable) return <span className="text-xs text-[var(--text-secondary)]">new</span>;
  if (!comparable || change === null || change === undefined)
    return <span className="text-xs text-[var(--text-muted)]">—</span>;
  if (Math.abs(change) < 0.005)
    return (
      <span className="inline-flex items-center gap-0.5 text-xs text-[var(--text-muted)]">
        <Minus className="h-3 w-3" aria-hidden="true" /> same
      </span>
    );
  const up = change > 0;
  const good = inverse ? !up : up;
  const pct = `${Math.abs(Math.round(change * 100))}%`;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-xs whitespace-nowrap ${
        good ? 'text-[#006300]' : 'text-[#b42318]'
      }`}
    >
      {up ? (
        <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
      ) : (
        <ArrowDownRight className="h-3 w-3" aria-hidden="true" />
      )}
      {up ? 'up' : 'down'} {pct}
    </span>
  );
}

/** A headline number with its change from the period before */
export function Kpi({
  label,
  value,
  change,
  inverse,
  sub,
  hint,
}: {
  label: string;
  value: ReactNode;
  change?: number | null;
  inverse?: boolean;
  sub?: ReactNode;
  hint?: string;
}) {
  const comparable = useContext(Comparable);
  return (
    <UiTooltip content={hint}>
      <div className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-white p-4">
        <p className="truncate text-xs font-medium text-[var(--text-muted)]">{label}</p>
        <p className="mt-1 text-2xl font-bold text-[var(--text)]">{value}</p>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-[var(--text-secondary)]">
          {comparable && change !== undefined && <ChangeChip change={change} inverse={inverse} />}
          {sub}
        </div>
      </div>
    </UiTooltip>
  );
}

export const th =
  'px-3 py-2 text-left text-xs font-medium whitespace-nowrap text-[var(--text-secondary)]';
export const thNum = `${th} text-right`;
export const td = 'px-3 py-2 text-sm text-[var(--text)]';
export const tdNum = `${td} text-right whitespace-nowrap tabular-nums`;

/** A scrolling table frame: full bleed on phones */
export function TableFrame({
  children,
  minWidth = 640,
}: {
  children: ReactNode;
  minWidth?: number;
}) {
  return (
    <div className="-mx-4 overflow-x-auto sm:mx-0">
      <table className="w-full" style={{ minWidth }}>
        {children}
      </table>
    </div>
  );
}

/** A chart's numbers as a table, folded away (the chart's accessible twin) */
export function AsTable({
  columns,
  rows,
  label = 'As a table',
}: {
  columns: string[];
  rows: Array<Array<ReactNode>>;
  label?: string;
}) {
  return (
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer text-xs text-[var(--text-muted)] hover:text-[var(--text)]">
        {label}
      </summary>
      <div className="mt-2 max-h-72 overflow-auto rounded-lg border border-[var(--border)]">
        <table className="w-full">
          <thead className="sticky top-0 bg-[var(--bg-secondary)]">
            <tr>
              {columns.map((c, i) => (
                <th key={c} className={i === 0 ? th : thNum}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t border-[var(--border)]">
                {r.map((cell, j) => (
                  <td key={j} className={j === 0 ? td : tdNum}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

// ═══════════════════════════════════════════════════════════════════════
// Lines over time
// ═══════════════════════════════════════════════════════════════════════

const tooltipStyle = {
  borderRadius: 8,
  border: '1px solid var(--border)',
  boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)',
  fontSize: 12,
};

export interface Series {
  key: string;
  name: string;
  colour: string;
  /** The period before, drawn dashed */
  dashed?: boolean;
}

/** One to four lines over the days, a crosshair and a tooltip; a legend from two */
export function TrendChart({
  data,
  xKey,
  series,
  height = 260,
  format = fmtNum,
  whole = false,
  straight = false,
}: {
  data: Array<Record<string, unknown>>;
  xKey: string;
  series: Series[];
  height?: number;
  format?: (n: number) => string;
  /** Things are counted: no half a visit on the scale */
  whole?: boolean;
  /** Straight from point to point: a curve makes waves of ones and twos */
  straight?: boolean;
}) {
  if (!data.length) return <Empty />;
  return (
    <div>
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={VIZ.grid} vertical={false} />
          <XAxis
            dataKey={xKey}
            tick={{ fontSize: 11, fill: VIZ.muted }}
            tickLine={false}
            axisLine={{ stroke: VIZ.axis }}
            minTickGap={16}
          />
          <YAxis
            tick={{ fontSize: 11, fill: VIZ.muted }}
            tickLine={false}
            axisLine={false}
            width={44}
            allowDecimals={!whole}
            tickFormatter={(v: number) => fmtCompact(v)}
          />
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(v: unknown, name: unknown) => [format(Number(v)), String(name)]}
            cursor={{ stroke: VIZ.axis, strokeWidth: 1 }}
          />
          {series.length > 1 && (
            <Legend
              wrapperStyle={{ fontSize: 12 }}
              iconType="plainline"
              // In the lines' own order, in ink: the stroke carries the colour
              itemSorter={null}
              formatter={(name: unknown) => <span style={{ color: VIZ.ink2 }}>{String(name)}</span>}
            />
          )}
          {series.map((s) => (
            <Line
              key={s.key}
              type={straight ? 'linear' : 'monotone'}
              dataKey={s.key}
              name={s.name}
              stroke={s.colour}
              strokeWidth={2}
              strokeDasharray={s.dashed ? '5 4' : undefined}
              dot={false}
              activeDot={{ r: 4, strokeWidth: 2, stroke: '#fff' }}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
      <AsTable
        columns={[xKey === 'label' ? 'Day' : xKey, ...series.map((s) => s.name)]}
        rows={data.map((d) => [
          String(d[xKey] ?? ''),
          ...series.map((s) => format(Number(d[s.key] ?? 0))),
        ])}
      />
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════
// Bars
// ═══════════════════════════════════════════════════════════════════════

export interface BarRow {
  key: string;
  label: ReactNode;
  value: number;
  /** Shown after the value */
  sub?: ReactNode;
  change?: number | null;
  inverse?: boolean;
  isNew?: boolean;
  onClick?: () => void;
  title?: string;
}

/** A ranked list with bars: the commonest first, values written out */
export function BarList({
  rows,
  format = fmtNum,
  colour = VIZ.series[0],
  max,
  empty,
}: {
  rows: BarRow[];
  format?: (n: number) => string;
  colour?: string;
  max?: number;
  empty?: ReactNode;
}) {
  const comparable = useContext(Comparable);
  if (!rows.length) return <Empty>{empty}</Empty>;
  const top = max ?? Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul className="space-y-1.5">
      {rows.map((r) => {
        const width = `${Math.max(2, (r.value / top) * 100)}%`;
        const body = (
          <>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <UiTooltip content={r.title} inline className="min-w-0">
                <span className="min-w-0 truncate text-[var(--text)]">{r.label}</span>
              </UiTooltip>
              <span className="flex shrink-0 items-baseline gap-2">
                <span className="font-medium text-[var(--text)] tabular-nums">
                  {format(r.value)}
                </span>
                {r.sub && <span className="text-xs text-[var(--text-muted)]">{r.sub}</span>}
                {comparable && (r.change !== undefined || r.isNew) && (
                  <ChangeChip change={r.change} inverse={r.inverse} isNew={r.isNew} />
                )}
              </span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--bg-tertiary)]">
              <div className="h-full rounded-full" style={{ width, background: colour }} />
            </div>
          </>
        );
        return (
          <li key={r.key}>
            {r.onClick ? (
              <button
                type="button"
                onClick={r.onClick}
                className="block w-full rounded-md px-1 py-0.5 text-left hover:bg-[var(--bg-secondary)]"
              >
                {body}
              </button>
            ) : (
              <div className="px-1 py-0.5">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Columns for a distribution (time on page, pages per visit…): one series */
export function ColumnChart({
  data,
  height = 220,
  colour = VIZ.series[0],
  format = fmtNum,
  valueName = 'Visits',
  whole = false,
}: {
  data: Array<{ label: string; value: number }>;
  height?: number;
  colour?: string;
  format?: (n: number) => string;
  valueName?: string;
  /** Things are counted: no half a visit on the scale */
  whole?: boolean;
}) {
  if (!data.some((d) => d.value > 0)) return <Empty />;
  return (
    <div>
      <ResponsiveContainer width="100%" height={height}>
        <RBarChart data={data} margin={{ top: 16, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={VIZ.grid} vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 11, fill: VIZ.muted }}
            tickLine={false}
            axisLine={{ stroke: VIZ.axis }}
            interval={0}
          />
          <YAxis
            tick={{ fontSize: 11, fill: VIZ.muted }}
            tickLine={false}
            axisLine={false}
            width={40}
            allowDecimals={!whole}
            tickFormatter={(v: number) => fmtCompact(v)}
          />
          <Tooltip
            contentStyle={tooltipStyle}
            cursor={{ fill: 'rgba(11,11,11,0.04)' }}
            formatter={(v: unknown) => [format(Number(v)), valueName]}
          />
          <Bar
            dataKey="value"
            name={valueName}
            fill={colour}
            radius={[4, 4, 0, 0]}
            maxBarSize={56}
            isAnimationActive={false}
            label={{
              position: 'top',
              fontSize: 11,
              fill: VIZ.ink2,
              formatter: (v: unknown) => fmtCompact(Number(v)),
            }}
          />
        </RBarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Stacked columns by day: three series at most, a legend from two, and a table */
export function StackedColumns({
  data,
  series,
  height = 240,
  format = fmtNum,
}: {
  data: Array<Record<string, unknown>>;
  series: Series[];
  height?: number;
  format?: (n: number) => string;
}) {
  if (!data.length) return <Empty />;
  return (
    <div>
      <ResponsiveContainer width="100%" height={height}>
        <RBarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={VIZ.grid} vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 11, fill: VIZ.muted }}
            tickLine={false}
            axisLine={{ stroke: VIZ.axis }}
            minTickGap={16}
          />
          <YAxis
            tick={{ fontSize: 11, fill: VIZ.muted }}
            tickLine={false}
            axisLine={false}
            width={40}
            // Things are counted: no half a person on the scale
            allowDecimals={false}
            tickFormatter={(v: number) => fmtCompact(v)}
          />
          <Tooltip
            contentStyle={tooltipStyle}
            cursor={{ fill: 'rgba(11,11,11,0.04)' }}
            formatter={(v: unknown, name: unknown) => [format(Number(v)), String(name)]}
          />
          {series.length > 1 && (
            <Legend
              wrapperStyle={{ fontSize: 12 }}
              // In the order they are stacked, in ink: the square carries the colour
              itemSorter={null}
              formatter={(name: unknown) => <span style={{ color: VIZ.ink2 }}>{String(name)}</span>}
            />
          )}
          {series.map((s) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.name}
              stackId="s"
              fill={s.colour}
              stroke="#fff"
              strokeWidth={1}
              maxBarSize={40}
              // A stack's top part changes from day to day, so only a single series is rounded
              radius={series.length === 1 ? [4, 4, 0, 0] : undefined}
              isAnimationActive={false}
            />
          ))}
        </RBarChart>
      </ResponsiveContainer>
      <AsTable
        columns={['Day', ...series.map((s) => s.name)]}
        rows={data.map((d) => [
          String(d.label),
          ...series.map((s) => format(Number(d[s.key] ?? 0))),
        ])}
      />
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════
// Shares
// ═══════════════════════════════════════════════════════════════════════

/** A donut of up to six parts (the rest fold into Other), a legend with the numbers */
export function Donut({
  data,
  height = 220,
  label = 'Visits',
  colourOf,
}: {
  data: Array<{ key: string; label: string; value: number }>;
  height?: number;
  label?: string;
  /** The thing's own colour (a channel's), else the slots in order */
  colourOf?: (key: string) => string;
}) {
  const parts = useMemo(() => {
    const sorted = [...data].filter((d) => d.value > 0).sort((a, b) => b.value - a.value);
    const shown = sorted.slice(0, 6);
    const rest = sorted.slice(6).reduce((s, d) => s + d.value, 0);
    return rest > 0 ? [...shown, { key: '__other', label: 'Other', value: rest }] : shown;
  }, [data]);
  const total = parts.reduce((s, p) => s + p.value, 0);
  const paint = (key: string, i: number) =>
    key === '__other' ? VIZ.other : colourOf ? colourOf(key) : VIZ.series[i];
  if (!total) return <Empty />;
  return (
    <div className="grid items-center gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="relative">
        <ResponsiveContainer width="100%" height={height}>
          <RPieChart>
            <Pie
              data={parts}
              dataKey="value"
              nameKey="label"
              innerRadius="58%"
              outerRadius="88%"
              paddingAngle={1}
              stroke="#fff"
              strokeWidth={2}
              isAnimationActive={false}
            >
              {parts.map((p, i) => (
                <Cell key={p.key} fill={paint(p.key, i)} />
              ))}
            </Pie>
            <Tooltip
              contentStyle={tooltipStyle}
              formatter={(v: unknown, n: unknown) => [
                `${fmtNum(Number(v))} (${fmtPct(Number(v) / total)})`,
                String(n),
              ]}
            />
          </RPieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-lg font-bold text-[var(--text)]">{fmtCompact(total)}</span>
          <span className="text-[11px] text-[var(--text-muted)]">{label}</span>
        </div>
      </div>
      <ul className="space-y-1 text-sm">
        {parts.map((p, i) => (
          <li key={p.key} className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-2">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-sm"
                style={{ background: paint(p.key, i) }}
                aria-hidden="true"
              />
              <span className="truncate text-[var(--text)]">{p.label}</span>
            </span>
            <span className="shrink-0 text-[var(--text-secondary)] tabular-nums">
              {fmtNum(p.value)} · {fmtPct(p.value / total)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A treemap: area for size, one hue darker for a rate (conversions, say) */
export function TreeMap({
  data,
  height = 300,
  sizeName = 'Views',
  rateName = 'Conversion rate',
}: {
  data: Array<{ key: string; label: string; size: number; rate: number | null }>;
  height?: number;
  sizeName?: string;
  rateName?: string;
}) {
  const shown = data.filter((d) => d.size > 0);
  const maxRate = Math.max(...shown.map((d) => d.rate ?? 0), 0.0001);
  if (!shown.length) return <Empty />;
  const items = shown.map((d) => ({
    name: d.label,
    size: d.size,
    rate: d.rate,
    fill: rampColour(0.15 + 0.85 * ((d.rate ?? 0) / maxRate)),
  }));
  return (
    <div>
      <ResponsiveContainer width="100%" height={height}>
        <Treemap
          data={items}
          dataKey="size"
          nameKey="name"
          stroke="#fff"
          isAnimationActive={false}
          content={<TreeCell />}
        >
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(v: unknown, _n: unknown, item: unknown) => {
              const p = (item as { payload?: { rate?: number | null } })?.payload;
              return [`${fmtNum(Number(v))} · ${rateName} ${fmtPct(p?.rate ?? null, 1)}`, sizeName];
            }}
          />
        </Treemap>
      </ResponsiveContainer>
      <p className="mt-1 text-[11px] text-[var(--text-muted)]">
        Area: {sizeName.toLowerCase()}. Darker: a higher {rateName.toLowerCase()}.
      </p>
      <AsTable
        columns={['Kind of page', sizeName, rateName]}
        rows={shown.map((d) => [d.label, fmtNum(d.size), fmtPct(d.rate, 1)])}
      />
    </div>
  );
}

function TreeCell(props: {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  name?: string;
  fill?: string;
  rate?: number | null;
}) {
  const { x = 0, y = 0, width = 0, height = 0, name = '', fill = VIZ.ramp[3] } = props;
  const dark = VIZ.ramp.indexOf(fill as (typeof VIZ.ramp)[number]) > 6;
  return (
    <g>
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        fill={fill}
        stroke="#fff"
        strokeWidth={2}
        rx={4}
      />
      {width > 70 && height > 28 && (
        <text
          x={x + 8}
          y={y + 18}
          fontSize={12}
          fill={dark ? '#fff' : VIZ.ink}
          style={{ pointerEvents: 'none' }}
        >
          {name.length > width / 7
            ? `${name.slice(0, Math.max(3, Math.floor(width / 7) - 1))}…`
            : name}
        </text>
      )}
    </g>
  );
}

// ═══════════════════════════════════════════════════════════════════════
// Heatmaps on a grid
// ═══════════════════════════════════════════════════════════════════════

/**
 * Rows against columns, each cell one hue darker for more (a matrix: source
 * against landing page, page against next page, day against hour). Hover or
 * focus a cell for its number; "Show numbers" writes them in; the table
 * underneath has them all.
 */
export function HeatGrid({
  rows,
  cols,
  value,
  rowHeader,
  colHeader,
  format = fmtNum,
  cellLabel,
  minCell = 34,
  rowLabelWidth = 160,
  compactCols = false,
}: {
  rows: Array<{ key: string; label: string }>;
  cols: Array<{ key: string; label: string }>;
  value: (row: string, col: string) => number;
  rowHeader: string;
  colHeader: string;
  format?: (n: number) => string;
  cellLabel?: (row: string, col: string, v: number) => string;
  minCell?: number;
  rowLabelWidth?: number;
  compactCols?: boolean;
}) {
  const [numbers, setNumbers] = useState(false);
  const [hover, setHover] = useState<{ r: string; c: string } | null>(null);
  const max = Math.max(...rows.flatMap((r) => cols.map((c) => value(r.key, c.key))), 0);
  if (!rows.length || !cols.length || max === 0) return <Empty />;
  const hovered = hover ? value(hover.r, hover.c) : null;
  const rowLabel = (k: string) => rows.find((r) => r.key === k)?.label ?? k;
  const colLabel = (k: string) => cols.find((c) => c.key === k)?.label ?? k;

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
        <span aria-live="polite" className="min-h-[1rem]">
          {hover && hovered !== null
            ? (cellLabel?.(hover.r, hover.c, hovered) ??
              `${rowLabel(hover.r)} → ${colLabel(hover.c)}: ${format(hovered)}`)
            : `${rowHeader} down, ${colHeader.toLowerCase()} across. Hover a cell for its number.`}
        </span>
        <label className="flex cursor-pointer items-center gap-1.5">
          <input
            type="checkbox"
            checked={numbers}
            onChange={(e) => setNumbers(e.target.checked)}
            className="accent-[var(--primary)]"
          />
          Show numbers
        </label>
      </div>
      <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <div
          className="grid gap-[2px]"
          style={{
            gridTemplateColumns: `${rowLabelWidth}px repeat(${cols.length}, minmax(${minCell}px, 1fr))`,
            minWidth: rowLabelWidth + cols.length * (minCell + 2),
          }}
          role="grid"
          aria-label={`${rowHeader} by ${colHeader}`}
        >
          <div />
          {cols.map((c) => (
            <UiTooltip key={c.key} content={c.label}>
              <div
                className={`truncate px-0.5 pb-1 text-center text-[11px] text-[var(--text-muted)] ${
                  compactCols ? '' : 'h-32 rotate-180 text-left [writing-mode:vertical-rl]'
                }`}
              >
                {c.label}
              </div>
            </UiTooltip>
          ))}
          {rows.map((r) => (
            <div key={r.key} className="contents" role="row">
              <UiTooltip content={r.label}>
                <div className="truncate pr-2 text-right text-xs leading-8 text-[var(--text-secondary)]">
                  {r.label}
                </div>
              </UiTooltip>
              {cols.map((c) => {
                const v = value(r.key, c.key);
                const share = v / max;
                return (
                  <div
                    key={c.key}
                    role="gridcell"
                    tabIndex={0}
                    aria-label={`${r.label} → ${c.label}: ${format(v)}`}
                    onMouseEnter={() => setHover({ r: r.key, c: c.key })}
                    onMouseLeave={() => setHover(null)}
                    onFocus={() => setHover({ r: r.key, c: c.key })}
                    onBlur={() => setHover(null)}
                    className="flex h-8 items-center justify-center rounded-[3px] text-[10px] tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
                    style={{ background: rampColour(share), color: rampInk(share) }}
                  >
                    {numbers && v > 0 ? fmtCompact(v) : ''}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <RampLegend max={max} format={format} />
      <AsTable
        columns={[rowHeader, ...cols.map((c) => c.label)]}
        rows={rows.map((r) => [r.label, ...cols.map((c) => format(value(r.key, c.key)))])}
      />
    </div>
  );
}

/** The colour scale under a heatmap: from none to the most */
export function RampLegend({
  max,
  format = fmtNum,
}: {
  max: number;
  format?: (n: number) => string;
}) {
  return (
    <div className="mt-2 flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
      <span>None</span>
      <span className="flex h-2.5 w-40 overflow-hidden rounded-sm" aria-hidden="true">
        {[VIZ.empty, ...VIZ.ramp].map((c) => (
          <span key={c} className="h-full flex-1" style={{ background: c }} />
        ))}
      </span>
      <span>{format(max)}</span>
    </div>
  );
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Day of the week against hour of the day (India time) */
export function WeekHourHeatmap({
  cells,
  valueName = 'Visits',
}: {
  cells: Array<{ dow: number; hour: number; value: number }>;
  valueName?: string;
}) {
  const at = new Map(cells.map((c) => [`${c.dow}:${c.hour}`, c.value]));
  return (
    <HeatGrid
      rows={DAYS.map((d, i) => ({ key: String(i + 1), label: d }))}
      cols={Array.from({ length: 24 }, (_, h) => ({
        key: String(h),
        label: String(h).padStart(2, '0'),
      }))}
      value={(r, c) => at.get(`${r}:${c}`) ?? 0}
      rowHeader="Day"
      colHeader="Hour"
      rowLabelWidth={44}
      minCell={18}
      compactCols
      cellLabel={(r, c, v) =>
        `${DAYS[Number(r) - 1]} ${String(c).padStart(2, '0')}:00–${String(c).padStart(2, '0')}:59: ${fmtNum(v)} ${valueName.toLowerCase()}`
      }
    />
  );
}

// ═══════════════════════════════════════════════════════════════════════
// Small inline pieces
// ═══════════════════════════════════════════════════════════════════════

/** A day-by-day line in a table cell */
export function Sparkline({
  values,
  width = 88,
  height = 24,
  colour = VIZ.series[0],
}: {
  values: number[] | null | undefined;
  width?: number;
  height?: number;
  colour?: string;
}) {
  if (!values || values.length < 2)
    return <span className="text-xs text-[var(--text-muted)]">—</span>;
  const max = Math.max(...values, 1);
  const step = width / (values.length - 1);
  const points = values
    .map((v, i) => `${(i * step).toFixed(1)},${(height - 2 - (v / max) * (height - 4)).toFixed(1)}`)
    .join(' ');
  const total = values.reduce((s, v) => s + v, 0);
  return (
    <UiTooltip content={`${fmtNum(total)} in all · most in a day ${fmtNum(max)}`} inline>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`${fmtNum(total)} in all, at most ${fmtNum(max)} a day`}
      >
        <polyline
          points={points}
          fill="none"
          stroke={colour}
          strokeWidth={1.5}
          strokeLinejoin="round"
        />
      </svg>
    </UiTooltip>
  );
}

/** A 0–100 score, its band in words */
export function ScoreMeter({ score }: { score: number | null }) {
  if (score === null)
    return <span className="text-xs text-[var(--text-muted)]">too few views</span>;
  const band = score >= 60 ? 'strong' : score >= 40 ? 'fair' : 'weak';
  const colour = score >= 60 ? VIZ.good : score >= 40 ? VIZ.warning : VIZ.critical;
  return (
    <UiTooltip content={`Score ${score} of 100: ${band}`} inline>
      <span className="inline-flex items-center gap-2">
        <span className="h-1.5 w-14 overflow-hidden rounded-full bg-[var(--bg-tertiary)]">
          <span
            className="block h-full rounded-full"
            style={{ width: `${score}%`, background: colour }}
          />
        </span>
        <span className="text-xs whitespace-nowrap text-[var(--text)] tabular-nums">
          {score} <span className="text-[var(--text-muted)]">{band}</span>
        </span>
      </span>
    </UiTooltip>
  );
}

/** How far down a page visitors get: the share reaching each tenth */
export function ReachBars({ points }: { points: Array<{ depth: number; reached: number }> }) {
  const base = points[0]?.reached ?? 0;
  if (!base) return <Empty />;
  return (
    <div>
      <ul className="space-y-1">
        {points
          .filter((p) => p.depth > 0)
          .map((p) => {
            const share = p.reached / base;
            return (
              <li
                key={p.depth}
                className="grid grid-cols-[4.25rem_1fr_3rem] items-center gap-2 text-xs"
              >
                <span className="whitespace-nowrap text-[var(--text-secondary)]">
                  {p.depth}% down
                </span>
                <span className="h-3 overflow-hidden rounded-sm bg-[var(--bg-tertiary)]">
                  <span
                    className="block h-full rounded-sm"
                    style={{
                      width: `${share * 100}%`,
                      background: rampColour(Math.max(0.2, share)),
                    }}
                  />
                </span>
                <span className="text-right text-[var(--text)] tabular-nums">{fmtPct(share)}</span>
              </li>
            );
          })}
      </ul>
      <p className="mt-1 text-[11px] text-[var(--text-muted)]">
        Share of {fmtNum(base)} page views that got at least so far down the page.
      </p>
    </div>
  );
}

/** A labelled pill for a status (with words, never colour alone) */
export function StatusPill({
  tone,
  children,
}: {
  tone: 'good' | 'warning' | 'serious' | 'critical' | 'neutral';
  children: ReactNode;
}) {
  const styles: Record<string, string> = {
    good: 'bg-[#e8f6e8] text-[#006300] border-[#bfe5bf]',
    warning: 'bg-[#fff6dc] text-[#7a5200] border-[#f5dc95]',
    serious: 'bg-[#fdeee7] text-[#9a3b13] border-[#f6c9b5]',
    critical: 'bg-[#fbe9e9] text-[#a12828] border-[#f1c0c0]',
    neutral: 'bg-[var(--bg-tertiary)] text-[var(--text-secondary)] border-[var(--border)]',
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${styles[tone]}`}
    >
      {children}
    </span>
  );
}

// ═══════════════════════════════════════════════════════════════════════
// The flow from step to step (a Sankey diagram)
// ═══════════════════════════════════════════════════════════════════════

export interface FlowNode {
  id: string;
  step: number;
  label: string;
  sessions: number;
}
export interface FlowLink {
  source: string;
  target: string;
  sessions: number;
}

const FLOW_W = 1000;
const NODE_W = 12;
/** Room for the last column's names; a letter's width */
const NAME_W = 265;
const LETTER_W = 5.4;
const GAP = 10;

/**
 * Visits flowing from step to step: a column per step, each kind of page a
 * bar as tall as its visits, bands between them as wide as the visits that
 * went that way. "Left the site" ends in grey. Hover a band or a bar.
 */
export function FlowDiagram({
  nodes,
  links,
  labelOf = (s: string) => s,
  height = 460,
  colourOf,
  stepName = (step) => `Step ${step}`,
}: {
  nodes: FlowNode[];
  links: FlowLink[];
  labelOf?: (label: string) => string;
  height?: number;
  /** A bar's own colour (an outcome's, say); grey for leaving and Other by default */
  colourOf?: (node: FlowNode) => string | null;
  /** What a column is, under it */
  stepName?: (step: number) => string;
}) {
  const [focus, setFocus] = useState<string | null>(null);
  const [tip, setTip] = useState<string | null>(null);
  const gradientId = useId();
  // The bands' and bars' hover text, in the site's tooltip (they were SVG
  // <title>s, which the browser shows as native tooltips)
  const { tipFor, tooltip } = usePointerTooltip();

  const layout = useMemo(() => {
    const steps = [...new Set(nodes.map((n) => n.step))].sort((a, b) => a - b);
    if (!steps.length) return null;
    const colX = (step: number) =>
      steps.length === 1
        ? 0
        : ((step - steps[0]) / (steps.length - 1)) * (FLOW_W - NODE_W - NAME_W);
    const totals = steps.map((s) =>
      nodes.filter((n) => n.step === s).reduce((t, n) => t + n.sessions, 0),
    );
    const maxCount = Math.max(...steps.map((s) => nodes.filter((n) => n.step === s).length), 1);
    const scale = (height - 30 - GAP * (maxCount - 1)) / Math.max(...totals, 1);
    const pos = new Map<string, { x: number; y: number; h: number; out: number; in: number }>();
    for (const s of steps) {
      const col = nodes
        .filter((n) => n.step === s)
        .sort((a, b) => {
          const rank = (n: FlowNode) =>
            n.label === 'Left the site' ? 2 : n.label === 'Other' ? 1 : 0;
          return rank(a) - rank(b) || b.sessions - a.sessions;
        });
      let y = 10;
      for (const n of col) {
        const h = Math.max(2, n.sessions * scale);
        pos.set(n.id, { x: colX(s), y, h, out: 0, in: 0 });
        y += h + GAP;
      }
    }
    const paths = [...links]
      .sort(
        (a, b) =>
          (pos.get(a.source)?.y ?? 0) - (pos.get(b.source)?.y ?? 0) ||
          (pos.get(a.target)?.y ?? 0) - (pos.get(b.target)?.y ?? 0),
      )
      .map((l) => {
        const s = pos.get(l.source);
        const t = pos.get(l.target);
        if (!s || !t) return null;
        const w = Math.max(1, l.sessions * scale);
        const y0 = s.y + s.out + w / 2;
        const y1 = t.y + t.in + w / 2;
        s.out += w;
        t.in += w;
        const x0 = s.x + NODE_W;
        const x1 = t.x;
        const mx = (x0 + x1) / 2;
        return { link: l, d: `M${x0},${y0} C${mx},${y0} ${mx},${y1} ${x1},${y1}`, w };
      })
      .filter((p): p is { link: FlowLink; d: string; w: number } => p !== null);
    return { steps, pos, paths, colX };
  }, [nodes, links, height]);

  if (!layout || !nodes.length) return <Empty />;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const outOf = new Map<string, number>();
  for (const l of links) outOf.set(l.source, (outOf.get(l.source) ?? 0) + l.sessions);
  const last = layout.steps[layout.steps.length - 1];
  const columnW = (FLOW_W - NODE_W - NAME_W) / Math.max(1, layout.steps.length - 1);
  /** A bar's name, as much of it as fits before the next column */
  const fitted = (name: string, step: number) => {
    const letters = Math.floor(((step === last ? NAME_W : columnW) - NODE_W) / LETTER_W);
    return name.length > letters ? `${name.slice(0, letters - 1)}…` : name;
  };
  const nodeColour = (n: FlowNode) =>
    colourOf?.(n) ??
    (n.label === 'Left the site' ? VIZ.other : n.label === 'Other' ? '#d6d5ce' : VIZ.series[0]);

  return (
    <div>
      <p className="mb-2 min-h-[1rem] text-xs text-[var(--text-muted)]" aria-live="polite">
        {tip ??
          'Hover a band to see how many visits went that way, or a bar for the visits at that step.'}
      </p>
      <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <svg
          viewBox={`0 0 ${FLOW_W} ${height}`}
          className="w-full"
          style={{ minWidth: 720 }}
          role="img"
          aria-label="Visits flowing from step to step"
        >
          <defs>
            <linearGradient id={gradientId} x1="0" x2="1">
              <stop offset="0%" stopColor={VIZ.series[0]} stopOpacity={0.35} />
              <stop offset="100%" stopColor={VIZ.series[0]} stopOpacity={0.18} />
            </linearGradient>
          </defs>
          {layout.steps.map((s) => (
            <text key={s} x={layout.colX(s)} y={height - 4} fontSize={11} fill={VIZ.muted}>
              {stepName(s)}
            </text>
          ))}
          {layout.paths.map(({ link, d, w }) => {
            const active = !focus || link.source === focus || link.target === focus;
            const to = byId.get(link.target);
            const from = byId.get(link.source);
            const share =
              (outOf.get(link.source) ?? 0) > 0 ? link.sessions / (outOf.get(link.source) ?? 1) : 0;
            return (
              <path
                key={`${link.source}>${link.target}`}
                d={d}
                fill="none"
                stroke={to?.label === 'Left the site' ? VIZ.other : `url(#${gradientId})`}
                strokeOpacity={active ? (to?.label === 'Left the site' ? 0.45 : 1) : 0.12}
                strokeWidth={w}
                onMouseEnter={() =>
                  setTip(
                    `${labelOf(from?.label ?? '')} → ${labelOf(to?.label ?? '')}: ${fmtCount(link.sessions, 'visit')} (${fmtPct(share)} of ${labelOf(from?.label ?? '')})`,
                  )
                }
                onMouseLeave={() => setTip(null)}
                {...tipFor(
                  `${labelOf(from?.label ?? '')} → ${labelOf(to?.label ?? '')}: ${fmtNum(link.sessions)}`,
                )}
              />
            );
          })}
          {nodes.map((n) => {
            const p = layout.pos.get(n.id);
            if (!p) return null;
            const label = fitted(`${labelOf(n.label)} · ${fmtCompact(n.sessions)}`, n.step);
            return (
              <g
                key={n.id}
                onMouseEnter={() => {
                  setFocus(n.id);
                  setTip(
                    `${stepName(n.step)}: ${labelOf(n.label)}, ${fmtCount(n.sessions, 'visit')}`,
                  );
                }}
                onMouseLeave={() => {
                  setFocus(null);
                  setTip(null);
                }}
                {...tipFor(
                  `${stepName(n.step)}: ${labelOf(n.label)}, ${fmtCount(n.sessions, 'visit')}`,
                )}
              >
                <rect x={p.x} y={p.y} width={NODE_W} height={p.h} rx={2} fill={nodeColour(n)} />
                {p.h >= 9 && (
                  <text
                    x={p.x + NODE_W + 6}
                    y={p.y + Math.min(p.h / 2, 14) + 4}
                    fontSize={11}
                    fill={VIZ.ink2}
                  >
                    {label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {tooltip}
      </div>
      <AsTable
        label="The flow as a table"
        columns={['From', 'To', 'Visits']}
        rows={links.map((l) => [
          `${stepName(byId.get(l.source)?.step ?? 0)}: ${labelOf(byId.get(l.source)?.label ?? '')}`,
          labelOf(byId.get(l.target)?.label ?? ''),
          fmtNum(l.sessions),
        ])}
      />
    </div>
  );
}
