/**
 * Days and times in India (docs/community-feed/PLAN.md 6.6). Every date on
 * the feed is in India time, whatever time zone the reader's device is in.
 * India has one time zone and no summer time: always 5½ hours ahead of UTC.
 * (The API's copy: backend/src/community/india-time.ts.)
 */

const OFFSET_MS = 330 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

const asDate = (at: string | number | Date): Date => (at instanceof Date ? at : new Date(at));

/** The day in India at a moment: "2026-12-01" */
export const indiaDay = (at: string | number | Date = new Date()): string =>
  new Date(asDate(at).getTime() + OFFSET_MS).toISOString().slice(0, 10);

/** A moment as the site's date-time picker holds it, in India time: "2026-12-01T09:30" */
export const toPicker = (at: string | number | Date): string =>
  new Date(asDate(at).getTime() + OFFSET_MS).toISOString().slice(0, 16);

/** A picker's date and time, read as India time, as a moment. Null when it isn't one. */
export function fromPicker(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const at = new Date(`${value}:00+05:30`);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

/** A day as the pickers' limits need it, in the device's own calendar. */
export function pickerDate(day: string): Date {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date);
}

/** A day so many days later. */
export const addDays = (day: string, days: number): string =>
  new Date(new Date(`${day}T00:00:00Z`).getTime() + days * DAY_MS).toISOString().slice(0, 10);

const format = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', ...options });

const SHORT = format({ day: 'numeric', month: 'short' });
const SHORT_YEAR = format({ day: 'numeric', month: 'short', year: 'numeric' });
const WEEKDAY = format({ weekday: 'short', day: 'numeric', month: 'short' });
const LONG = format({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const TIME = format({ hour: 'numeric', minute: '2-digit', hour12: true });

/** "9:30 am" as "9:30 AM", with an ordinary space */
const tidy = (text: string): string =>
  text
    .replace(/\s/g, ' ')
    .replace(/\b([ap])\.?m\b\.?/gi, (_m, half: string) => `${half.toUpperCase()}M`);

const noon = (day: string): Date => new Date(`${day}T12:00:00+05:30`);

/** "1 Dec", or "1 Dec 2025" in another year */
export function shortDate(at: string | number | Date, now: Date = new Date()): string {
  const date = asDate(at);
  const sameYear = indiaDay(date).slice(0, 4) === indiaDay(now).slice(0, 4);
  return tidy((sameYear ? SHORT : SHORT_YEAR).format(date));
}

/** A day ("2026-12-01") as "Tue, 1 Dec" */
export const dayLabel = (day: string): string => tidy(WEEKDAY.format(noon(day)));

/** "Tuesday, 1 December 2026" */
export const longDay = (day: string): string => tidy(LONG.format(noon(day)));

/** "9:30 AM" */
export const timeLabel = (at: string | number | Date): string => tidy(TIME.format(asDate(at)));

/** "Tue, 1 Dec, 9:30 AM" */
export const dateTimeLabel = (at: string | number | Date): string =>
  `${tidy(WEEKDAY.format(asDate(at)))}, ${timeLabel(at)}`;

/** "1 December 2026 at 9:30 AM (IST)", for the exact time */
export const exactTime = (at: string | number | Date): string =>
  `${longDay(indiaDay(at))} at ${timeLabel(at)} (IST)`;

/** A clock time ("09:30") as "9:30 AM", and "10:00" as "10 AM" */
export function clockLabel(clock: string): string {
  const [hours, minutes] = clock.split(':').map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return '';
  const half = hours < 12 ? 'AM' : 'PM';
  const hour = hours % 12 || 12;
  return minutes === 0 ? `${hour} ${half}` : `${hour}:${String(minutes).padStart(2, '0')} ${half}`;
}

/** How long ago, shortly: "Just now", "5 min ago", "3 hours ago", "Yesterday", "1 Dec" */
export function timeAgo(at: string | number | Date, now: number = Date.now()): string {
  const date = asDate(at);
  const minutes = Math.floor((now - date.getTime()) / 60_000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  // Counted by the calendar: 26 hours ago can be yesterday, or 2 days ago
  const days = Math.round((Date.parse(indiaDay(now)) - Date.parse(indiaDay(date))) / 86_400_000);
  if (days <= 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return shortDate(date, new Date(now));
}
