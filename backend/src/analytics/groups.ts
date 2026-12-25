/** How a trend is grouped: by India's day, week (from Monday) or month. */
import { addDays } from '../community/india-time';

export const TREND_GROUPS = ['day', 'week', 'month'] as const;
export type TrendGroup = (typeof TREND_GROUPS)[number];

/** The first day of the day, week or month a day is in */
export function groupStart(day: string, by: TrendGroup): string {
  if (by === 'month') return `${day.slice(0, 7)}-01`;
  if (by === 'day') return day;
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return addDays(day, -((weekday + 6) % 7));
}

export function nextGroup(start: string, by: TrendGroup): string {
  if (by === 'month') return groupStart(addDays(start, 31), 'month');
  return addDays(start, by === 'week' ? 7 : 1);
}

const read = (day: string, fields: Intl.DateTimeFormatOptions) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { ...fields, timeZone: 'UTC' });

/** "24 Dec", "22 – 28 Dec" or "29 Dec – 4 Jan", "Dec 2026" */
export function groupName(start: string, by: TrendGroup): string {
  if (by === 'month') return read(start, { month: 'short', year: 'numeric' });
  const dayMonth = { day: 'numeric', month: 'short' } as const;
  if (by === 'day') return read(start, dayMonth);
  const end = addDays(start, 6);
  const first =
    start.slice(0, 7) === end.slice(0, 7) ? String(Number(start.slice(8))) : read(start, dayMonth);
  return `${first} – ${read(end, dayMonth)}`;
}
