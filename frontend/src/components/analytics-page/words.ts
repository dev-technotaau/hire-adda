import { howLong } from '@/components/staff-dashboard/words';
import { formatPaise } from '@/types/billing';
import type {
  AnalyticsCompare,
  AnalyticsGroup,
  AnalyticsPeriod,
  AnalyticsRange,
  AnalyticsTile,
  AnalyticsUnit,
} from '@/types/analytics-page';

/** How the Analytics pages word their numbers, dates and changes. */

const whole = (n: number, digits = 0) =>
  n.toLocaleString('en-IN', { maximumFractionDigits: digits });

/** "₹4.5 lakh", "₹1.2 crore", "₹45,000" */
export function shortRupees(rupees: number): string {
  if (rupees >= 1_00_00_000) return `₹${whole(rupees / 1_00_00_000, 1)} crore`;
  if (rupees >= 1_00_000) return `₹${whole(rupees / 1_00_000, 1)} lakh`;
  return `₹${whole(rupees)}`;
}

/** A number as people read it: "1,204", "38%", "₹1,197", "2 days", "4.2 of 5" */
export function said(value: number, unit: AnalyticsUnit = 'count'): string {
  switch (unit) {
    case 'percent':
      // 0.4% isn't 0%, and neither is 0.03%
      if (value > 0 && value < 0.05) return 'under 0.1%';
      return `${whole(value, value > 0 && value < 10 ? 1 : 0)}%`;
    case 'paise':
      return formatPaise(value).replace(/\.00$/, '');
    case 'rupees':
      return shortRupees(value);
    case 'hours':
      return howLong(value * 3600);
    case 'days': {
      const days = value > 0 && value < 1 ? 1 : Math.round(value);
      return `${whole(days)} ${days === 1 ? 'day' : 'days'}`;
    }
    case 'seconds':
      if (value < 60) return `${whole(value, value < 10 ? 1 : 0)} s`;
      return `${Math.floor(value / 60)} min ${String(Math.round(value % 60)).padStart(2, '0')} s`;
    case 'score':
      return whole(value);
    case 'rating':
      return whole(value, 1);
    default:
      // Counts are whole; "2.2 pages a visit" isn't
      return whole(value, Number.isInteger(value) ? 0 : 1);
  }
}

/** Shown small after the number */
export const unitTail: Partial<Record<AnalyticsUnit, string>> = {
  score: 'out of 100',
  rating: 'out of 5',
};

export type Direction = 'up' | 'down' | 'same' | 'unknown';
export interface Change {
  direction: Direction;
  text: string;
  /** Good news or bad; none where a change is only a change */
  mood: 'good' | 'bad' | 'none';
}

/**
 * The change in words: "Up from 48", "Down from 2 days". Percentages of small
 * numbers mislead ("up 300%" is one person and then four), so none are given.
 * null: this figure isn't compared.
 */
export function changeOf(
  tile: Pick<AnalyticsTile, 'value' | 'before' | 'unit' | 'good'>,
  compared: boolean,
): Change | null {
  if (!compared || tile.before === undefined) return null;
  if (tile.before === null) {
    return tile.value === null
      ? null
      : { direction: 'unknown', text: 'No record of the period before', mood: 'none' };
  }
  if (tile.value === null) {
    return { direction: 'unknown', text: `${said(tile.before, tile.unit)} before`, mood: 'none' };
  }
  const now = said(tile.value, tile.unit);
  const before = said(tile.before, tile.unit);
  if (now === before) {
    return {
      direction: 'same',
      text: tile.value === 0 ? 'None before either' : 'Same as before',
      mood: 'none',
    };
  }
  const up = tile.value > tile.before;
  return {
    direction: up ? 'up' : 'down',
    text: `${up ? 'Up' : 'Down'} from ${before}`,
    mood: !tile.good ? 'none' : (tile.good === 'up') === up ? 'good' : 'bad',
  };
}

export const RANGES: Array<{ key: AnalyticsRange; label: string }> = [
  { key: '7d', label: '7 days' },
  { key: '30d', label: '30 days' },
  { key: '90d', label: '90 days' },
  { key: '6m', label: '6 months' },
  { key: '12m', label: '12 months' },
  { key: 'month', label: 'This month' },
  { key: 'last-month', label: 'Last month' },
  { key: 'quarter', label: 'This quarter' },
  { key: 'year', label: 'This year' },
  { key: 'custom', label: 'Own dates' },
];
export const RANGE_KEYS = RANGES.map((r) => r.key);
export const DEFAULT_RANGE: AnalyticsRange = '30d';

export const COMPARES: Array<{ value: AnalyticsCompare; label: string }> = [
  { value: 'previous', label: 'Period before' },
  { value: 'year', label: 'A year earlier' },
  { value: 'none', label: 'Nothing' },
];
export const COMPARE_KEYS = COMPARES.map((c) => c.value);

/** '': as fits the length */
export const GROUPS: Array<{ value: '' | AnalyticsGroup; label: string }> = [
  { value: '', label: 'As fits' },
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
];
export const GROUP_KEYS = GROUPS.map((g) => g.value);

const day = (iso: string, year: boolean) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    ...(year ? { year: 'numeric' } : {}),
  });

/** "25 Nov – 24 Dec 2026", "3 Dec 2026", "28 Dec 2025 – 3 Jan 2026" */
export function datesOf(first: string, last: string): string {
  if (first === last) return day(first, true);
  return `${day(first, first.slice(0, 4) !== last.slice(0, 4))} – ${day(last, true)}`;
}

/** "25 Nov – 24 Dec 2026, against 26 Oct – 24 Nov 2026" */
export const periodSaid = (p: AnalyticsPeriod): string =>
  p.before
    ? `${datesOf(p.firstDay, p.lastDay)}, against ${datesOf(p.before.firstDay, p.before.lastDay)}`
    : datesOf(p.firstDay, p.lastDay);

/** A share of a whole in percent, '' of nothing */
export const shareSaid = (part: number, all: number): string =>
  all > 0 ? said((part / all) * 100, 'percent') : '';
