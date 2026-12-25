/**
 * The dates an Analytics page is asked about (24 Dec 2026), for candidates,
 * employers and staff alike.
 *
 * Days are India's and both ends count. The pages used to send a day as
 * midnight at its start, so the last day (today) was always missing; days were
 * UTC's; and with no dates chosen, totals since the beginning were compared
 * with the last 30 days.
 *
 * The period before is the same number of days just before, or the same dates
 * a year earlier. While today is still running it ends at the same time of its
 * last day, so half a day is never compared with a whole one.
 */
import { z } from 'zod';
import { addDays, indiaDay, startOfIndiaDay } from '../community/india-time';
import { groupName, groupStart, nextGroup, TREND_GROUPS, type TrendGroup } from './groups';

export const RANGES = [
  '7d',
  '30d',
  '90d',
  '6m',
  '12m',
  'month',
  'last-month',
  'quarter',
  'year',
  'custom',
] as const;
export type Range = (typeof RANGES)[number];
export const COMPARES = ['previous', 'year', 'none'] as const;
export type Compare = (typeof COMPARES)[number];

export const DEFAULT_RANGE: Range = '30d';
/** The longest period asked at once: three years */
export const MAX_DAYS = 1_096;

const day = z.preprocess(
  (v) => (v === '' || v === null ? undefined : v),
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)))
    .optional()
    .catch(undefined)
);
const choice = <T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess((v) => (v === '' ? undefined : v), z.enum(values).optional().catch(undefined));

/** A page's address can be typed or shared: what isn't known falls back, it is no error */
export const analyticsQuerySchema = z.object({
  tab: z.string().max(40).optional().catch(undefined),
  range: choice(RANGES),
  /** India days, yyyy-MM-dd, both included (`range=custom`) */
  from: day,
  to: day,
  by: choice(TREND_GROUPS),
  compare: choice(COMPARES),
});
export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;

export const analyticsExportSchema = analyticsQuerySchema.extend({
  /** One tab as CSV, or every tab the person may open as an Excel file */
  format: z.enum(['csv', 'xlsx']).catch('xlsx'),
});
export type AnalyticsExportQuery = z.infer<typeof analyticsExportSchema>;

export interface Bucket {
  /** Its first day, yyyy-MM-dd */
  start: string;
  /** "24 Dec", "22 – 28 Dec", "Dec 2026" */
  label: string;
}

export interface Period {
  range: Range;
  /** India days, both included */
  firstDay: string;
  lastDay: string;
  days: number;
  /** From the first moment to just before `to` */
  from: Date;
  to: Date;
  compare: Compare;
  /** The period before; null when nothing is compared */
  before: { firstDay: string; lastDay: string; from: Date; to: Date } | null;
  /** Days between a day and the one it is compared with */
  shift: number;
  by: TrendGroup;
  buckets: Bucket[];
  now: Date;
}

const DAY_MS = 86_400_000;
export const daysBetween = (first: string, last: string): number =>
  Math.round((Date.parse(`${last}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / DAY_MS);

/** The same date so many months earlier; the 31st becomes the month's last day */
export function monthsBefore(from: string, months: number): string {
  const [y, m, d] = from.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 - months, 1));
  const lastDay = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)
  ).getUTCDate();
  return `${first.toISOString().slice(0, 8)}${String(Math.min(d, lastDay)).padStart(2, '0')}`;
}

function daysOf(q: AnalyticsQuery, today: string): { range: Range; first: string; last: string } {
  // Dates in the address are a custom period, whatever the range says
  const range = q.from || q.to ? 'custom' : (q.range ?? DEFAULT_RANGE);
  switch (range) {
    case '7d':
      return { range, first: addDays(today, -6), last: today };
    case '90d':
      return { range, first: addDays(today, -89), last: today };
    case '6m':
      return { range, first: addDays(monthsBefore(today, 6), 1), last: today };
    case '12m':
      return { range, first: addDays(monthsBefore(today, 12), 1), last: today };
    case 'month':
      return { range, first: `${today.slice(0, 7)}-01`, last: today };
    case 'last-month': {
      const last = addDays(`${today.slice(0, 7)}-01`, -1);
      return { range, first: `${last.slice(0, 7)}-01`, last };
    }
    case 'quarter': {
      const month = Number(today.slice(5, 7));
      const first = String(month - ((month - 1) % 3)).padStart(2, '0');
      return { range, first: `${today.slice(0, 4)}-${first}-01`, last: today };
    }
    case 'year':
      return { range, first: `${today.slice(0, 4)}-01-01`, last: today };
    case 'custom': {
      const last = q.to && q.to < today ? q.to : today;
      const first = q.from ?? addDays(last, -29);
      // In order, and not longer than can be asked at once
      const [a, b] = first <= last ? [first, last] : [last, first < today ? first : today];
      const earliest = addDays(b, 1 - MAX_DAYS);
      return { range, first: a < earliest ? earliest : a, last: b };
    }
    default:
      return { range: '30d', first: addDays(today, -29), last: today };
  }
}

/** Days while they can still be told apart, then weeks, then months */
const usualGroup = (days: number): TrendGroup =>
  days <= 45 ? 'day' : days <= 200 ? 'week' : 'month';

export function periodOf(q: AnalyticsQuery, now = new Date()): Period {
  const { range, first, last } = daysOf(q, indiaDay(now));
  const days = daysBetween(first, last) + 1;
  const from = startOfIndiaDay(first);
  const dayAfter = startOfIndiaDay(addDays(last, 1));
  const to = now < dayAfter ? now : dayAfter;

  // Over a year long, "a year earlier" would overlap the period itself
  const compare: Compare =
    q.compare === 'year' && days > 365 ? 'previous' : (q.compare ?? 'previous');
  const shift =
    compare === 'none'
      ? 0
      : compare === 'year'
        ? daysBetween(monthsBefore(first, 12), first)
        : days;
  const before =
    compare === 'none'
      ? null
      : {
          firstDay: addDays(first, -shift),
          lastDay: addDays(last, -shift),
          from: startOfIndiaDay(addDays(first, -shift)),
          to: new Date(to.getTime() - shift * DAY_MS),
        };

  const by = q.by ?? usualGroup(days);
  const buckets: Bucket[] = [];
  for (let at = groupStart(first, by); at <= last; at = nextGroup(at, by)) {
    buckets.push({ start: at, label: groupName(at, by) });
  }
  return {
    range,
    firstDay: first,
    lastDay: last,
    days,
    from,
    to,
    compare,
    before,
    shift,
    by,
    buckets,
    now,
  };
}

/** What a cached answer is kept under: the days change at midnight in India */
export const periodKey = (p: Period): string => `${p.firstDay}:${p.lastDay}:${p.by}:${p.compare}`;
