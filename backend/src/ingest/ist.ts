/** Indian Standard Time: the day every daily limit of the engine counts by. */

const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;

/** The IST calendar day `at` falls on, as "2026-12-27". */
export function istDay(at: Date = new Date()): string {
  return new Date(at.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Midnight IST of the day `at` falls on. */
export function istMidnight(at: Date = new Date()): Date {
  return new Date(Math.floor((at.getTime() + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS);
}

/** Five past midnight IST tomorrow: when a day's limits have started again. */
export function tomorrowIst(at: Date = new Date()): Date {
  return new Date(istMidnight(at).getTime() + DAY_MS + 5 * 60_000);
}

/** Milliseconds since midnight IST. */
export function msIntoIstDay(at: Date = new Date()): number {
  return at.getTime() - istMidnight(at).getTime();
}
