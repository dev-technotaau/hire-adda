import { addDays, fromPicker, indiaDay, toPicker } from '@/lib/community/india-time';

/**
 * The calendar's months ("2026-12") and days, in India time wherever the
 * computer is (docs/community-feed/PLAN.md 6.6).
 */

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export const monthOf = (day: string): string => day.slice(0, 7);

/** A month from the page's address; anything else is this month. */
export const readMonth = (value: string, today: string = indiaDay()): string =>
  MONTH.test(value) ? value : monthOf(today);

/** A month so many months later. */
export function shiftMonth(month: string, by: number): string {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number - 1 + by, 1)).toISOString().slice(0, 7);
}

/** Every day of the weeks a month is in, from a Monday to a Sunday. */
export function monthDays(month: string): string[] {
  const first = `${month}-01`;
  const last = addDays(`${shiftMonth(month, 1)}-01`, -1);
  const weekday = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
  const start = addDays(first, -weekday(first));
  const end = addDays(last, 6 - weekday(last));
  const days: string[] = [];
  for (let day = start; day <= end; day = addDays(day, 1)) days.push(day);
  return days;
}

const NAME = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'UTC',
  month: 'long',
  year: 'numeric',
});

/** "December 2026" */
export const monthLabel = (month: string): string => NAME.format(new Date(`${month}-01T00:00:00Z`));

export const WEEKDAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

/** The same time of day, on another day. */
export const onDay = (at: string, day: string): string =>
  fromPicker(`${day}T${toPicker(at).slice(11)}`) ?? at;
