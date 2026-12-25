/**
 * "Trending in the last 24 hours" (utils/trending.ts). It was one tally whose
 * expiry every view pushed back, so it never expired (24 Dec 2026).
 */
const tallies = new Map<string, Map<string, number>>();
const redis = {
  zincrby: jest.fn(async (key: string, by: number, member: string) => {
    const tally = tallies.get(key) ?? tallies.set(key, new Map()).get(key)!;
    tally.set(member, (tally.get(member) ?? 0) + by);
  }),
  expire: jest.fn(),
  zunionstore: jest.fn(async (to: string, _n: number, ...keys: string[]) => {
    const all = new Map<string, number>();
    for (const key of keys) {
      for (const [m, n] of tallies.get(key) ?? []) all.set(m, (all.get(m) ?? 0) + n);
    }
    tallies.set(to, all);
  }),
  zrevrange: jest.fn(async (key: string, from: number, to: number) =>
    [...(tallies.get(key) ?? [])]
      .sort((a, b) => b[1] - a[1])
      .slice(from, to + 1)
      .flatMap(([m, n]) => [m, String(n)])
  ),
};
jest.mock('../../config/redis', () => ({ __esModule: true, default: redis }));
jest.mock('../../config/prisma', () => ({ __esModule: true, default: {} }));

import { getTrendingJobs, trackJobView } from '../trending';

const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-24T10:30:00Z');

it('counts the last 24 hours and forgets what was before', async () => {
  for (let i = 0; i < 9; i++) await trackJobView('old', NOW - 26 * HOUR);
  await trackJobView('yesterday', NOW - 20 * HOUR);
  await trackJobView('yesterday', NOW - 2 * HOUR);
  await trackJobView('now', NOW);
  expect(await getTrendingJobs(5, NOW)).toEqual([
    { jobId: 'yesterday', score: 2 },
    { jobId: 'now', score: 1 },
  ]);
});

it('lets each hour go a day later, however many views come after', async () => {
  await trackJobView('a', NOW);
  const [key, seconds] = redis.expire.mock.calls[0];
  expect(seconds).toBe(25 * 3600);
  await trackJobView('a', NOW + HOUR);
  expect(redis.expire.mock.calls.at(-1)![0]).not.toBe(key);
});
