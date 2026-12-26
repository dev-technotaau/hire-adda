import { redis } from '../../config/redis';
import { istDay, msIntoIstDay } from '../ist';

/**
 * Discovery's pace: a day's checks spread evenly over the day (26 Dec 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * An hourly batch used to go out as fast as it could: on 19 Nov 2026 one of
 * them checked 1,168 websites in 15 minutes. Discovery now looks every five
 * minutes at how much is due by the clock: 300 a day is one about every five
 * minutes, 50 a day one about every half hour. What a slow check held up is
 * made up within its hour, a little at a time; what an hour didn't use is
 * gone, so nothing is ever caught up in a burst after a stop.
 */

/** How often discovery's jobs look (housekeeping.ts). */
export const PACE_TICK_MINUTES = 5;
/** The website checks' name here; a source's name probes have one each (discover.ts) */
export const WEBSITE_CHECKS = 'websites';
const TICK_MS = PACE_TICK_MINUTES * 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/** How many of `perDay`, spread evenly from midnight, are due by `ms` into the day. */
const dueBy = (perDay: number, ms: number): number => Math.floor((perDay * ms) / DAY_MS);

/** What is due of this hour's share, up to the next look. Every hour's together make the day's. */
export function dueThisHour(perDay: number, now: Date = new Date()): number {
  const ms = msIntoIstDay(now);
  const nextLook = (Math.floor(ms / TICK_MS) + 1) * TICK_MS;
  return dueBy(perDay, nextLook) - dueBy(perDay, Math.floor(ms / HOUR_MS) * HOUR_MS);
}

/** The most one look may start: twice an even share, so a held-up hour never turns into a burst. */
export function mostAtOnce(perDay: number): number {
  return 2 * Math.ceil((perDay * TICK_MS) / DAY_MS);
}

const paceKey = (name: string, now: Date): string => `ingest:pace:${name}:${istDay(now)}`;

/**
 * Take a number of the day's `perDay`, never past it, shared by every process.
 * Nothing when the count can't be kept.
 */
async function take(
  name: string,
  perDay: number,
  wanted: (doneThisHour: number) => number,
  now: Date
): Promise<number> {
  if (perDay <= 0) return 0;
  const day = paceKey(name, now);
  const hour = `${day}:${Math.floor(msIntoIstDay(now) / HOUR_MS)}`;
  try {
    const [inHour, inDay] = (await redis.mget(hour, day)).map((n) => Number(n ?? 0));
    const count = Math.min(wanted(inHour ?? 0), perDay - (inDay ?? 0));
    if (count <= 0) return 0;
    const before = (await redis.incrby(day, count)) - count;
    await redis
      .multi()
      .expire(day, 2 * 86_400)
      .incrby(hour, count)
      .expire(hour, 2 * 3_600)
      .exec();
    // Another process may have taken some in between: only what was still left
    return Math.max(0, Math.min(count, perDay - before));
  } catch {
    return 0;
  }
}

/** Take what is due now of `perDay` a day for the work called `name`: how many to start. */
export function takeDue(name: string, perDay: number, now: Date = new Date()): Promise<number> {
  return take(
    name,
    perDay,
    (done) => Math.min(dueThisHour(perDay, now) - done, mostAtOnce(perDay)),
    now
  );
}

/** Someone asks for some now ("Discover now"): up to `count` of what the day has left. */
export function takeNow(
  name: string,
  perDay: number,
  count: number,
  now: Date = new Date()
): Promise<number> {
  return take(name, perDay, () => count, now);
}

/** How many of the day's were taken so far (the Overview page). */
export async function takenToday(name: string, now: Date = new Date()): Promise<number> {
  return Number((await redis.get(paceKey(name, now))) ?? 0);
}
