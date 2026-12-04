/**
 * Days and times in India, where the feed's dates are (a post's last day, a
 * walk-in, the posting hours, the daily counts). India has one time zone and
 * no summer time: always 5½ hours ahead of UTC.
 */

const OFFSET_MS = 330 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

/** The day in India at a moment, yyyy-MM-dd. */
export const indiaDay = (at: Date = new Date()): string =>
  new Date(at.getTime() + OFFSET_MS).toISOString().slice(0, 10);

/** A day's date column value (Prisma's @db.Date reads the UTC day). */
export const dateColumn = (day: string): Date => new Date(`${day}T00:00:00.000Z`);

/** When a day in India starts. */
export const startOfIndiaDay = (day: string): Date =>
  new Date(dateColumn(day).getTime() - OFFSET_MS);

/** The last moment of a day in India. */
export const endOfIndiaDay = (day: string): Date =>
  new Date(startOfIndiaDay(day).getTime() + DAY_MS - 1);

/** A day so many days later. */
export const addDays = (day: string, days: number): string =>
  new Date(dateColumn(day).getTime() + days * DAY_MS).toISOString().slice(0, 10);

/** Minutes after midnight in India at a moment. */
export function indiaMinutes(at: Date): number {
  const local = new Date(at.getTime() + OFFSET_MS);
  return local.getUTCHours() * 60 + local.getUTCMinutes();
}

/** "09:30" as minutes after midnight. */
export function clockMinutes(clock: string): number {
  const [h, m] = clock.split(':').map(Number);
  return h * 60 + m;
}

/** The moment a clock time falls on a day in India. */
export const indiaMoment = (day: string, minutes: number): Date =>
  new Date(startOfIndiaDay(day).getTime() + minutes * 60_000);
