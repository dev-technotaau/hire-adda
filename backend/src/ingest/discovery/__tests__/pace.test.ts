/**
 * Discovery's pace (owner decision, 23 Nov 2026): a day's checks spread evenly,
 * never a burst. On 19 Nov 2026 one hourly batch checked 1,168 websites in 15
 * minutes.
 */
import { fakeRedis } from '../../../community/__tests__/fake-redis';

const cache = fakeRedis();
jest.mock('../../../config/redis', () => ({ redis: cache.redis }));

import { PACE_TICK_MINUTES, mostAtOnce, takeDue, takeNow, takenToday } from '../pace';

const LOOKS = (24 * 60) / PACE_TICK_MINUTES;
/** The housekeeping job's looks on 27 Dec 2026 (IST), a few seconds late as cron is */
const look = (n: number) =>
  new Date(Date.parse('2026-12-26T18:30:00Z') + n * PACE_TICK_MINUTES * 60_000 + 3_000);

/** What each look takes over a day; `missed` looks don't happen */
async function day(perDay: number, missed: (n: number) => boolean = () => false) {
  const taken: number[] = [];
  for (let n = 0; n < LOOKS; n++) {
    taken.push(missed(n) ? 0 : await takeDue('websites', perDay, look(n)));
  }
  return { taken, total: taken.reduce((a, b) => a + b, 0) };
}

beforeEach(() => cache.reset());

describe('a day of looks', () => {
  it.each([1, 24, 50, 100, 300, 1_000])('takes exactly %i, evenly', async (perDay) => {
    const { taken, total } = await day(perDay);
    expect(total).toBe(perDay);
    // No look starts more than one above an even share
    expect(Math.max(...taken)).toBeLessThanOrEqual(Math.ceil(perDay / LOOKS) + 1);
    // Nor any hour
    for (let hour = 0; hour < 24; hour++) {
      const inHour = taken.slice(hour * 12, hour * 12 + 12).reduce((a, b) => a + b, 0);
      expect(inHour).toBeLessThanOrEqual(Math.ceil(perDay / 24));
    }
    expect(await takenToday('websites', look(LOOKS - 1))).toBe(perDay);
  });

  it('never catches up on what a stop left out', async () => {
    // Stopped from 6 am to noon
    const { taken, total } = await day(300, (n) => n >= 72 && n < 144);
    expect(total).toBe(225);
    expect(Math.max(...taken)).toBeLessThanOrEqual(mostAtOnce(300));
  });

  it('makes up a held-up look within its hour, a little at a time', async () => {
    // A slow batch: nothing from minute 0 to 40 of every hour
    const { taken, total } = await day(300, (n) => n % 12 < 8);
    expect(Math.max(...taken)).toBeLessThanOrEqual(mostAtOnce(300));
    expect(total).toBe(300);
  });
});

it('takes nothing when it is off, and nothing when the count can’t be kept', async () => {
  expect(await takeDue('websites', 0, look(20))).toBe(0);
  cache.fail('mget');
  expect(await takeDue('websites', 1_000, look(20))).toBe(0);
  cache.fail('incrby');
  expect(await takeNow('websites', 1_000, 10, look(20))).toBe(0);
});

it("gives someone who asks a few at once, out of the same day's number", async () => {
  expect(await takeNow('websites', 50, 10, look(0))).toBe(10);
  // The clock waits until the hour's own share is more than what they took
  const { total } = await day(50);
  expect(total).toBeLessThanOrEqual(40);
  expect(await takenToday('websites', look(LOOKS - 1))).toBeLessThanOrEqual(50);
  await cache.redis.set('ingest:pace:websites:2026-12-27', '46');
  expect(await takeNow('websites', 50, 10, look(100))).toBe(4);
  expect(await takeNow('websites', 50, 10, look(100))).toBe(0);
});

it('never goes past the day when several processes take at once', async () => {
  const taken = await Promise.all(
    Array.from({ length: 12 }, () => takeNow('websites', 50, 10, look(30)))
  );
  expect(taken.reduce((a, b) => a + b, 0)).toBe(50);
});

it('keeps each kind of work apart, and the days', async () => {
  await takeNow('websites', 50, 50, look(0));
  expect(await takeNow('names:lever', 100, 10, look(0))).toBe(10);
  expect(await takeNow('websites', 50, 10, look(LOOKS))).toBe(10);
});
