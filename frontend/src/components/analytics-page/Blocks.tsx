'use client';

import { useMemo, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleDot,
  Plus,
} from 'lucide-react';
import { MiniColumns } from '@/components/staff-dashboard/pieces';
import {
  ColumnChart,
  StackedColumns,
  TrendChart,
  VIZ,
  WeekHourHeatmap,
  type Series,
} from '@/components/super-admin/visits/viz';
import { cn } from '@/lib/utils';
import type {
  AnalyticsBlock,
  AnalyticsCell,
  AnalyticsColumn,
  AnalyticsPeriod,
  AnalyticsTile,
  AnalyticsTone,
} from '@/types/analytics-page';
import { ChangeSaid, Go, Help, leads, Nothing, Panel, Pill, type Going } from './pieces';
import { changeOf, said, shareSaid, unitTail } from './words';

type Of<K extends AnalyticsBlock['kind']> = Extract<AnalyticsBlock, { kind: K }>;
interface Props<K extends AnalyticsBlock['kind']> {
  block: Of<K>;
  period: AnalyticsPeriod;
  go: Going;
}

/** Whether a block has anything to show; without, it says why instead */
export function hasSomething(b: AnalyticsBlock): boolean {
  switch (b.kind) {
    case 'tiles':
      return b.tiles.length > 0;
    case 'trend':
      return b.series.some((s) => s.points.some((n) => n > 0) || s.before?.some((n) => n > 0));
    case 'bars':
    case 'columns':
      return b.rows.some((r) => r.value > 0);
    case 'split':
      return b.parts.some((r) => r.value > 0);
    case 'hours':
      return b.cells.some((c) => c.value > 0);
    case 'funnel':
      return b.steps.length > 0;
    case 'table':
    case 'pay':
      return b.rows.length > 0;
    case 'steps':
      return b.items.length > 0;
    case 'failed':
      return false;
  }
}

/**
 * Two in a row on a wide screen; one left without a partner takes the whole
 * row, so there is never half a row of nothing.
 */
export function inRows(blocks: AnalyticsBlock[]): Array<{ block: AnalyticsBlock; wide: boolean }> {
  const out: Array<{ block: AnalyticsBlock; wide: boolean }> = [];
  let alone = -1;
  for (const block of blocks) {
    const wide = Boolean(block.wide) || block.kind === 'tiles';
    if (wide) {
      if (alone >= 0) out[alone].wide = true;
      alone = -1;
    } else {
      alone = alone >= 0 ? -1 : out.length;
    }
    out.push({ block, wide });
  }
  if (alone >= 0) out[alone].wide = true;
  return out;
}

export function BlockCard({
  block,
  wide,
  period,
  go,
  onRetry,
}: {
  block: AnalyticsBlock;
  wide: boolean;
  period: AnalyticsPeriod;
  go: Going;
  onRetry: () => void;
}) {
  if (block.kind === 'tiles') return <Tiles block={block} period={period} go={go} />;
  return (
    <Panel
      title={block.title}
      text={block.text}
      help={block.help}
      link={block.link}
      go={go}
      wide={wide}
    >
      {block.kind === 'failed' ? (
        <div className="flex min-h-28 flex-col items-center justify-center gap-2 text-center">
          <p className="text-sm text-[var(--text-muted)]">This couldn’t be worked out right now.</p>
          <button
            type="button"
            onClick={onRetry}
            className="text-primary text-sm font-medium hover:underline"
          >
            Try again
          </button>
        </div>
      ) : hasSomething(block) ? (
        <Drawn block={block} period={period} go={go} />
      ) : (
        <Nothing empty={block.empty} go={go} />
      )}
    </Panel>
  );
}

function Drawn({
  block,
  period,
  go,
}: {
  block: AnalyticsBlock;
  period: AnalyticsPeriod;
  go: Going;
}) {
  switch (block.kind) {
    case 'trend':
      return <Trend block={block} period={period} go={go} />;
    case 'bars':
      return <Bars block={block} period={period} go={go} />;
    case 'columns':
      return (
        <ColumnChart
          data={block.rows}
          valueName={block.valueName}
          format={(n) => said(n, block.unit)}
          whole={!block.unit || block.unit === 'count'}
        />
      );
    case 'split':
      return <Split block={block} period={period} go={go} />;
    case 'hours':
      return <WeekHourHeatmap cells={block.cells} valueName={block.valueName} />;
    case 'funnel':
      return <Funnel block={block} period={period} go={go} />;
    case 'table':
      return <Table block={block} period={period} go={go} />;
    case 'steps':
      return <Steps block={block} period={period} go={go} />;
    case 'pay':
      return <Pay block={block} period={period} go={go} />;
    default:
      return null;
  }
}

// ── Figures ───────────────────────────────────────────────────────────────

function Tiles({ block, period, go }: Props<'tiles'>) {
  return (
    <section className="min-w-0 lg:col-span-2" aria-label={block.title}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div>
          <h2 className="text-base font-semibold text-[var(--text)]">{block.title}</h2>
          {block.text && <p className="mt-0.5 text-xs text-[var(--text-muted)]">{block.text}</p>}
        </div>
        {block.link && leads(block.link.href, go) && (
          <Go
            href={block.link.href}
            go={go}
            className="text-primary inline-flex items-center gap-0.5 text-xs font-medium hover:underline"
          >
            {block.link.label}
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Go>
        )}
      </div>
      <ul className={cn('grid grid-cols-2 gap-3', columnsFor(block.tiles.length))}>
        {block.tiles.map((tile) => (
          <Tile key={tile.key} tile={tile} period={period} go={go} />
        ))}
      </ul>
    </section>
  );
}
/** Whole rows where that can be: eight are two rows of four, six are two of three, five are one row */
function columnsFor(n: number): string {
  if (n === 5) return 'md:grid-cols-3 xl:grid-cols-5';
  if (n % 4 === 0) return n % 3 === 0 ? 'md:grid-cols-3 xl:grid-cols-4' : 'xl:grid-cols-4';
  if (n % 3 === 0) return 'md:grid-cols-3';
  return n > 4 ? 'md:grid-cols-3 xl:grid-cols-4' : 'xl:grid-cols-4';
}

function Tile({ tile, period, go }: { tile: AnalyticsTile; period: AnalyticsPeriod; go: Going }) {
  const change = changeOf(tile, period.before !== null);
  const tail = tile.unit && tile.value !== null ? unitTail[tile.unit] : undefined;
  return (
    <li className="flex min-w-0 flex-col rounded-xl border border-[var(--border)] bg-white p-3.5 sm:p-4">
      <p className="flex items-start justify-between gap-1 text-xs font-medium text-[var(--text-secondary)]">
        {leads(tile.href, go) ? (
          <Go href={tile.href} go={go} className="hover:text-primary min-w-0">
            <WithArrow text={tile.label} />
          </Go>
        ) : (
          <span className="min-w-0">{tile.label}</span>
        )}
        {tile.help && <Help text={tile.help} />}
      </p>
      <div className="mt-1.5 flex items-end justify-between gap-2">
        <p className="min-w-0 text-xl font-bold text-[var(--text)] sm:text-2xl">
          {tile.value === null ? '—' : said(tile.value, tile.unit)}
          {tail && (
            <span className="ml-1 text-xs font-normal text-[var(--text-muted)]">{tail}</span>
          )}
        </p>
        {tile.points && tile.points.length > 1 && tile.points.some((n) => n > 0) && (
          <MiniColumns values={tile.points} />
        )}
      </div>
      {change && (
        <p className="mt-1">
          <ChangeSaid change={change} />
        </p>
      )}
      {tile.note && <p className="mt-1 text-xs text-[var(--text-muted)]">{tile.note}</p>}
    </li>
  );
}

/** A label and its arrow, which never drops to a line of its own */
function WithArrow({ text }: { text: string }) {
  const at = text.lastIndexOf(' ') + 1;
  return (
    <>
      {text.slice(0, at)}
      <span className="whitespace-nowrap">
        {text.slice(at)}
        <ChevronRight
          className="ml-0.5 inline h-3 w-3 text-[var(--text-muted)]"
          aria-hidden="true"
        />
      </span>
    </>
  );
}

// ── Over time ─────────────────────────────────────────────────────────────

function Trend({ block, period }: Props<'trend'>) {
  const compared = block.series.some((s) => s.before);
  // Drawn from the start beside a single line, and where only the period before has anything
  const [before, setBefore] = useState(
    block.series.length === 1 || !block.series.some((s) => s.points.some((n) => n > 0)),
  );
  const showBefore = compared && before && !block.stacked;
  const data = useMemo(
    () =>
      period.buckets.map((b, i) => {
        const row: Record<string, unknown> = { label: b.label };
        for (const s of block.series) {
          // The records are in paise, the axis in rupees
          const inRupees = (n: number | undefined) =>
            n === undefined ? undefined : block.unit === 'paise' ? n / 100 : n;
          row[s.key] = inRupees(s.points[i]);
          row[`${s.key}:before`] = inRupees(s.before?.[i]);
        }
        return row;
      }),
    [block, period.buckets],
  );
  const lines: Series[] = block.series.flatMap((s, i) => [
    { key: s.key, name: s.label, colour: VIZ.series[i] },
    ...(showBefore && s.before
      ? [
          {
            key: `${s.key}:before`,
            name: `${s.label}, before`,
            colour: VIZ.series[i],
            dashed: true,
          },
        ]
      : []),
  ]);
  const format = (n: number) => said(n, block.unit === 'paise' ? 'rupees' : block.unit);
  const whole = !block.unit || block.unit === 'count';
  return (
    <div>
      {compared && !block.stacked && (
        <label className="mb-2 flex w-fit cursor-pointer items-center gap-1.5 text-xs text-[var(--text-secondary)]">
          <input
            type="checkbox"
            checked={before}
            onChange={(e) => setBefore(e.target.checked)}
            className="accent-[var(--primary)]"
          />
          {period.compare === 'year' ? 'Show a year earlier too' : 'Show the period before too'}
        </label>
      )}
      {block.stacked ? (
        <StackedColumns data={data} series={lines} format={format} />
      ) : (
        <TrendChart
          data={data}
          xKey="label"
          series={lines}
          format={format}
          whole={whole}
          straight
        />
      )}
    </div>
  );
}

// ── Lists of bars ─────────────────────────────────────────────────────────

function Bars({ block, period, go }: Props<'bars'>) {
  const rows = block.rows.filter((r) => r.value > 0);
  const top = block.unit === 'rating' ? 5 : Math.max(...rows.map((r) => r.value));
  const compared = period.before !== null && rows.some((r) => typeof r.before === 'number');
  const marked = rows.some((r) => r.mark);
  return (
    <div>
      {marked && (
        <p className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
          <span className="inline-flex items-center gap-1">
            <Check className="text-success h-3.5 w-3.5" aria-hidden="true" /> On your profile
          </span>
          <span className="inline-flex items-center gap-1">
            <Plus className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" /> Not on it
          </span>
        </p>
      )}
      <ul className="space-y-2.5">
        {rows.map((r) => (
          <li key={r.key ?? r.label}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="flex min-w-0 items-center gap-1.5 text-[var(--text)]">
                {r.mark === 'have' && (
                  <Check
                    className="text-success h-3.5 w-3.5 shrink-0"
                    aria-label="On your profile"
                  />
                )}
                {r.mark === 'missing' && (
                  <Plus
                    className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
                    aria-label="Not on your profile"
                  />
                )}
                <span className="min-w-0 break-words">
                  <Go href={r.href} go={go} className="hover:text-primary hover:underline">
                    {r.label}
                  </Go>
                </span>
              </span>
              <span className="flex shrink-0 items-baseline gap-2">
                {compared && (
                  <span className="hidden text-xs text-[var(--text-muted)] sm:inline">
                    {said(r.before ?? 0, block.unit)} before
                  </span>
                )}
                {block.total && !block.unit ? (
                  <span className="text-xs text-[var(--text-muted)]">
                    {shareSaid(r.value, block.total)}
                  </span>
                ) : null}
                <span className="font-medium text-[var(--text)] tabular-nums">
                  {said(r.value, block.unit)}
                </span>
              </span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--bg-tertiary)]">
              <div
                className="h-full rounded-full"
                style={{
                  width: `${Math.max(1.5, (r.value / top) * 100)}%`,
                  background: r.mark === 'missing' ? VIZ.other : VIZ.series[0],
                }}
              />
            </div>
            {r.note && <p className="mt-0.5 text-xs text-[var(--text-muted)]">{r.note}</p>}
          </li>
        ))}
      </ul>
      <p className="sr-only">{block.valueName}</p>
    </div>
  );
}

// ── Parts of a whole ──────────────────────────────────────────────────────

const PARTS_SHOWN = 6;

function Split({ block }: Props<'split'>) {
  const parts = useMemo(() => {
    const sorted = block.parts.filter((p) => p.value > 0).sort((a, b) => b.value - a.value);
    const rest = sorted.slice(PARTS_SHOWN);
    const shown = sorted.slice(0, PARTS_SHOWN).map((p, i) => ({ ...p, colour: VIZ.series[i] }));
    return rest.length
      ? [
          ...shown,
          {
            key: 'other',
            label: 'Others',
            value: rest.reduce((s, p) => s + p.value, 0),
            colour: VIZ.other as string,
          },
        ]
      : shown;
  }, [block.parts]);
  const total = parts.reduce((s, p) => s + p.value, 0);
  return (
    <div>
      <div className="flex h-4 gap-[2px] overflow-hidden rounded" aria-hidden="true">
        {parts.map((p) => (
          <span
            key={p.key}
            className="h-full min-w-[3px]"
            style={{ flexGrow: p.value, flexBasis: 0, background: p.colour }}
          />
        ))}
      </div>
      <ul className="mt-4 space-y-2 text-sm">
        {parts.map((p) => (
          <li key={p.key} className="flex items-baseline justify-between gap-3">
            <span className="flex min-w-0 items-baseline gap-2 text-[var(--text)]">
              <span
                className="h-2.5 w-2.5 shrink-0 translate-y-px rounded-sm"
                style={{ background: p.colour }}
                aria-hidden="true"
              />
              {p.label}
            </span>
            <span className="shrink-0 tabular-nums">
              <span className="mr-2 text-xs text-[var(--text-muted)]">
                {shareSaid(p.value, total)}
              </span>
              <span className="font-medium text-[var(--text)]">{said(p.value)}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 border-t border-[var(--border)] pt-2 text-xs text-[var(--text-muted)]">
        {block.valueName} in all: {said(total)}
      </p>
    </div>
  );
}

// ── Step by step ──────────────────────────────────────────────────────────

function Funnel({ block }: Props<'funnel'>) {
  const first = block.steps[0].value;
  const top = Math.max(...block.steps.map((s) => s.value), 1);
  return (
    <ol className="space-y-3">
      {block.steps.map((s, i) => (
        <li key={s.label}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 text-[var(--text)]">
              {s.label}
              {s.note && <span className="ml-1.5 text-xs text-[var(--text-muted)]">{s.note}</span>}
            </span>
            <span className="shrink-0 tabular-nums">
              {i > 0 && first > 0 && (
                <span className="mr-2 text-xs text-[var(--text-muted)]">
                  {shareSaid(s.value, first)} of the first
                </span>
              )}
              <span className="font-medium text-[var(--text)]">{said(s.value)}</span>
            </span>
          </div>
          <div className="mt-1 h-3 overflow-hidden rounded bg-[var(--bg-tertiary)]">
            <div
              className="h-full rounded"
              style={{
                width: `${s.value > 0 ? Math.max(1.5, (s.value / top) * 100) : 0}%`,
                background: VIZ.ramp[Math.max(3, 9 - i)],
              }}
            />
          </div>
        </li>
      ))}
    </ol>
  );
}

// ── Tables ────────────────────────────────────────────────────────────────

const dateSaid = (iso: string) => {
  const at = new Date(iso);
  const thisYear = at.getFullYear() === new Date().getFullYear();
  return at.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    ...(thisYear ? {} : { year: 'numeric' }),
  });
};

function Cell({ column, row }: { column: AnalyticsColumn; row: Record<string, AnalyticsCell> }) {
  const value = row[column.key];
  if (value === null || value === undefined || value === '')
    return <span className="text-[var(--text-muted)]">—</span>;
  if (column.pill)
    return (
      <Pill tone={(row[`${column.key}Tone`] as AnalyticsTone | undefined) ?? 'neutral'}>
        {value}
      </Pill>
    );
  if (column.date) return <>{dateSaid(String(value))}</>;
  return <>{typeof value === 'number' ? said(value, column.unit) : value}</>;
}

/** Rows shown before "Show all" */
const ROWS_SHOWN = 12;

function Table({ block, go }: Props<'table'>) {
  const [sort, setSort] = useState<{ key: string; down: boolean } | null>(null);
  const [all, setAll] = useState(false);
  const rows = useMemo(() => {
    if (!sort) return block.rows;
    const of = (r: Record<string, AnalyticsCell>) => r[sort.key] ?? null;
    return [...block.rows].sort((a, b) => {
      const [x, y] = [of(a), of(b)];
      // What isn't known comes last, whichever way
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
      const by =
        typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
      return sort.down ? -by : by;
    });
  }, [block.rows, sort]);
  const shown = all ? rows : rows.slice(0, ROWS_SHOWN);
  const right = (c: AnalyticsColumn, i: number) => i > 0 && Boolean(c.unit || c.date);
  return (
    <div>
      <div className="-mx-4 overflow-x-auto sm:-mx-5">
        <table className="w-full" style={{ minWidth: 180 + (block.columns.length - 1) * 92 }}>
          <thead>
            <tr className="border-b border-[var(--border)]">
              {block.columns.map((c, i) => {
                const on = sort?.key === c.key;
                return (
                  <th
                    key={c.key}
                    scope="col"
                    aria-sort={on ? (sort.down ? 'descending' : 'ascending') : 'none'}
                    className={cn(
                      'px-3 pb-2 align-bottom text-xs font-medium text-[var(--text-secondary)] first:pl-4 last:pr-4 sm:first:pl-5 sm:last:pr-5',
                      right(c, i) ? 'text-right' : 'text-left',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setSort(
                          on
                            ? sort.down === Boolean(c.unit || c.date)
                              ? { key: c.key, down: !sort.down }
                              : null
                            : // Numbers and dates start with the largest and latest, words with A
                              { key: c.key, down: Boolean(c.unit || c.date) },
                        )
                      }
                      className="inline-flex items-center gap-0.5 hover:text-[var(--text)]"
                    >
                      {c.label}
                      {on &&
                        (sort.down ? (
                          <ArrowDown className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <ArrowUp className="h-3 w-3" aria-hidden="true" />
                        ))}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {shown.map((row, n) => (
              <tr key={n} className="border-b border-[var(--border)] last:border-0">
                {block.columns.map((c, i) => (
                  <td
                    key={c.key}
                    className={cn(
                      'px-3 py-2.5 text-sm first:pl-4 last:pr-4 sm:first:pl-5 sm:last:pr-5',
                      right(c, i)
                        ? 'text-right whitespace-nowrap text-[var(--text-secondary)] tabular-nums'
                        : 'text-left text-[var(--text-secondary)]',
                      i === 0 && 'font-medium text-[var(--text)]',
                    )}
                  >
                    {i === 0 ? (
                      <Go
                        href={typeof row.href === 'string' ? row.href : null}
                        go={go}
                        className="hover:text-primary line-clamp-2 break-words hover:underline"
                      >
                        <Cell column={c} row={row} />
                      </Go>
                    ) : (
                      <Cell column={c} row={row} />
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > ROWS_SHOWN && (
        <button
          type="button"
          onClick={() => setAll(!all)}
          className="text-primary mt-3 text-sm font-medium hover:underline"
        >
          {all ? 'Show fewer' : `Show all ${said(rows.length)}`}
        </button>
      )}
    </div>
  );
}

// ── What to do ────────────────────────────────────────────────────────────

const STEP_ICON: Record<AnalyticsTone, ReactNode> = {
  good: <CheckCircle2 className="text-success h-4 w-4" aria-label="Good" />,
  warning: <AlertTriangle className="text-warning h-4 w-4" aria-label="Needs attention" />,
  serious: <AlertTriangle className="text-warning h-4 w-4" aria-label="Needs attention" />,
  critical: <AlertTriangle className="text-error h-4 w-4" aria-label="Urgent" />,
  neutral: <CircleDot className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />,
};

function Steps({ block, go }: Props<'steps'>) {
  return (
    <ul className="divide-y divide-[var(--border)]">
      {block.items.map((s) => (
        <li key={s.key} className="flex gap-3 py-3 first:pt-0 last:pb-0">
          <span className="mt-0.5 shrink-0">{STEP_ICON[s.tone]}</span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-[var(--text)]">{s.title}</p>
            <p className="mt-0.5 text-sm text-[var(--text-secondary)]">{s.text}</p>
            {s.action && leads(s.action.href, go) && (
              <Go
                href={s.action.href}
                go={go}
                className="text-primary mt-1 inline-flex items-center gap-0.5 text-sm font-medium hover:underline"
              >
                {s.action.label}
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Go>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

// ── Pay ───────────────────────────────────────────────────────────────────

function Pay({ block }: Props<'pay'>) {
  const ends = block.rows.flatMap((r) => [
    r.low,
    r.high,
    ...(r.mark ? [r.mark.low, r.mark.high ?? r.mark.low] : []),
  ]);
  const from = Math.min(...ends) * 0.9;
  const to = Math.max(...ends) * 1.05;
  const at = (n: number) => `${((n - from) / Math.max(1, to - from)) * 100}%`;
  return (
    <ul className="space-y-5">
      {block.rows.map((r) => {
        const own = r.mark && {
          low: r.mark.low,
          high: r.mark.high ?? r.mark.low,
          text:
            r.mark.high && r.mark.high !== r.mark.low
              ? `${said(r.mark.low, 'rupees')} to ${said(r.mark.high, 'rupees')}`
              : said(r.mark.low, 'rupees'),
        };
        return (
          <li key={r.key}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-sm">
              <span className="font-medium text-[var(--text)]">
                {r.label}
                {r.note && (
                  <span className="ml-1.5 text-xs font-normal text-[var(--text-muted)]">
                    {r.note}
                  </span>
                )}
              </span>
              <span className="text-[var(--text-secondary)] tabular-nums">
                {said(r.low, 'rupees')} to {said(r.high, 'rupees')}
                <span className="ml-2 font-medium text-[var(--text)]">
                  middle {said(r.median, 'rupees')}
                </span>
              </span>
            </div>
            <div
              className="relative mt-2 h-3 rounded-full bg-[var(--bg-tertiary)]"
              aria-hidden="true"
            >
              <span
                className="absolute inset-y-0 min-w-1.5 rounded-full"
                style={{
                  left: at(r.low),
                  right: `calc(100% - ${at(r.high)})`,
                  background: VIZ.ramp[4],
                }}
              />
              <span
                className="absolute inset-y-0 w-0.5 bg-[#0d366b]"
                style={{ left: at(r.median) }}
              />
              {own && (
                <span
                  className="absolute -top-1 -bottom-1 min-w-1.5 rounded-full border-2 border-[#eb6834]"
                  style={{ left: at(own.low), right: `calc(100% - ${at(own.high)})` }}
                />
              )}
            </div>
            {own && (
              <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
                <span
                  className="mr-1.5 inline-block h-2 w-2 rounded-full border-2 border-[#eb6834]"
                  aria-hidden="true"
                />
                {r.mark!.label}: {own.text}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
