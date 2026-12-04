/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * The counts and the limits on public actions (PLAN.md 7.6, 8).
 */
import { fakeDb } from './fake-db';
import { fakeRedis } from './fake-redis';

const db = fakeDb();
const cache = fakeRedis();
const env: Record<string, string> = {
  NODE_ENV: 'production',
  JWT_SECRET: 'a-test-secret-that-is-long-enough-to-use',
  CF_TURNSTILE_SECRET_KEY: 'a-test-key',
};
let passes = true;

jest.mock('../../config/prisma', () => ({
  __esModule: true,
  default: db.prisma,
  prisma: db.prisma,
}));
jest.mock('../../config/redis', () => ({ __esModule: true, redis: cache.redis }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../config/env', () => ({ env }));
jest.mock('../../services/cache-tags', () => ({
  COMMUNITY_TAG: 'community',
  COMMUNITY_SETTINGS_TAG: 'community-settings',
  tagVersions: jest.fn(async () => null),
}));
jest.mock('../../middleware/auth', () => ({
  extractAccessToken: (req: any) => req.token,
}));
jest.mock('../../utils/jwt', () => ({
  verifyAccessToken: (token: string) => {
    if (token === 'expired') throw new Error('expired');
    return { role: token };
  },
}));
jest.mock('../../middleware/turnstile', () => ({
  askTurnstile: jest.fn(async () => passes),
}));

import { addCounts, recordEvents, saveCounts, spend } from '../counts';
import { firstTime, guard, whoIs, type Who } from '../guard';

const NOW = new Date('2026-11-30T10:00:00Z');
const CODE = '3f2b8c1e-7a45-4d0e-9b61-5f0c2a7d8e90';
const PHONE =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36';

const person = (over: Partial<Who> = {}): Who => ({
  browser: 'browser-1',
  ipKey: 'address-1',
  person: true,
  staff: false,
  device: 'mobile',
  ...over,
});
const request = (headers: Record<string, string> = {}, token?: string): any => ({
  ip: '203.0.113.7',
  token,
  get: (name: string) => ({ 'user-agent': PHONE, ...headers })[name.toLowerCase()],
});
const makePost = async (over: object = {}): Promise<string> =>
  (
    await db.prisma.communityPost.create({
      data: {
        status: 'PUBLISHED',
        slug: `post-${Math.random()}`,
        feedAt: NOW,
        hiddenByReportsAt: null,
        ...over,
      },
    })
  ).id;

beforeEach(() => {
  db.reset();
  cache.reset();
  passes = true;
  env.NODE_ENV = 'production';
});

describe('adding to a post’s counts', () => {
  it('changes the total and the day together, and nothing else', async () => {
    await addCounts(db.prisma as any, '2026-11-30', [
      { id: 'a', counts: { useful: -1, notUseful: 1 } },
    ]);
    const [total, day] = db.executed;
    expect(total.sql).toContain('UPDATE "CommunityPost" AS p');
    expect(total.sql).toContain('"usefulCount" = GREATEST(0, p."usefulCount" + v."useful")');
    expect(total.sql).not.toContain('updatedAt');
    expect(total.sql).not.toContain('viewCount');
    expect(day.sql).toContain('INSERT INTO "CommunityPostDaily"');
    expect(day.sql).toContain('ON CONFLICT ("postId", "day") DO UPDATE');
    expect(total.values).toEqual(['a', -1, 1]);
    expect(day.values).toEqual([new Date('2026-11-30T00:00:00.000Z'), 'a', -1, 1]);
  });

  it('does nothing when there’s nothing to add', async () => {
    await addCounts(db.prisma as any, '2026-11-30', [{ id: 'a', counts: { views: 0 } }]);
    expect(db.executed).toEqual([]);
  });
});

describe('views', () => {
  it('collect in Redis, and are saved every minute with their visitors', async () => {
    const id = await makePost();
    const view = [{ id, type: 'view' as const }];
    await recordEvents([...view, ...view], person(), NOW);
    await recordEvents(view, person({ browser: 'browser-2' }), NOW);
    expect(cache.read('community:views:2026-11-30')).toEqual({ [id]: '2' });
    expect(db.executed).toEqual([]);
    expect(cache.expiry(`community:visitors:2026-11-30:${id}`)).toBe(2 * 24 * 3600);

    expect(await saveCounts(NOW)).toEqual({ views: 2 });
    expect(db.executed[0].values).toEqual([id, 2, 2]);
    expect(cache.read('community:views:2026-11-30')).toBeUndefined();
    // Nothing new: nothing is saved twice
    expect(await saveCounts(NOW)).toEqual({ views: 0 });
    expect(db.executed).toHaveLength(2);
  });

  it('never count a visitor of the day twice', async () => {
    const id = await makePost();
    await db.prisma.communityPostDaily.create({
      data: { postId: id, day: new Date('2026-11-30T00:00:00.000Z'), visitors: 1 },
    });
    await recordEvents([{ id, type: 'view' }], person(), NOW);
    await saveCounts(NOW);
    // One more view, from someone already counted
    expect(db.executed[0].sql).toContain('viewCount');
    expect(db.executed[0].sql).not.toContain('visitorCount');
  });

  it('save the last minute of a day just after midnight in India', async () => {
    const id = await makePost();
    const late = new Date('2026-11-30T18:29:30Z');
    await recordEvents([{ id, type: 'view' }], person(), late);
    expect(await saveCounts(new Date('2026-11-30T18:31:00Z'))).toEqual({ views: 1 });
    expect(db.executed[1].values[0]).toEqual(new Date('2026-11-30T00:00:00.000Z'));
  });

  it('are put back when they can’t be saved', async () => {
    const id = await makePost();
    await recordEvents([{ id, type: 'view' }], person(), NOW);
    db.prisma.$transaction.mockRejectedValueOnce(new Error('down'));
    expect(await saveCounts(NOW)).toEqual({ views: 0 });
    expect(cache.read('community:views:2026-11-30')).toEqual({ [id]: '1' });
    expect(await saveCounts(NOW)).toEqual({ views: 1 });
  });

  it('only count people, on posts visitors can see', async () => {
    const id = await makePost();
    const hidden = await makePost({ hiddenByReportsAt: NOW });
    const draft = await makePost({ status: 'DRAFT' });
    const view = (post: string) => ({ id: post, type: 'view' as const });
    await recordEvents([view(id)], person({ staff: true }), NOW);
    await recordEvents([view(id)], person({ person: false }), NOW);
    await recordEvents([view(hidden), view(draft), view('nothing')], person(), NOW);
    expect(cache.keys().filter((k) => k.startsWith('community:views'))).toEqual([]);
  });

  it('stop counting when one browser or address adds far too many', async () => {
    const ids = await Promise.all(Array.from({ length: 40 }, () => makePost()));
    const views = ids.map((id) => ({ id, type: 'view' as const }));
    for (let i = 0; i < 20; i++) await recordEvents(views, person(), NOW);
    const total = Object.values(
      cache.read('community:views:2026-11-30') as Record<string, string>
    ).reduce((sum, n) => sum + Number(n), 0);
    expect(total).toBe(600);
    expect(cache.expiry('community:spent:views:b:browser-1')).toBe(3600);
  });

  it('limit shares and opens in the same way, but never because of Redis', async () => {
    for (let i = 0; i < 60; i++) expect(await spend('shares', person(), 1)).toBe(true);
    expect(await spend('shares', person(), 1)).toBe(false);
    expect(await spend('opens', person(), 1)).toBe(true);
    // The address has its own limit, for someone who clears their browser
    const allowed = [];
    for (let i = 0; i < 1_600; i++) {
      allowed.push(await spend('shares', person({ browser: `new-${i}` }), 1));
    }
    expect(allowed.filter(Boolean).length).toBeLessThan(1_500);
    cache.fail('incrby');
    expect(await spend('opens', person(), 1)).toBe(true);
    cache.redis.status = 'end';
    expect(await spend('shares', person(), 1)).toBe(true);
  });

  it('count clicks straight away, each kind once for a post in a request', async () => {
    const id = await makePost();
    await recordEvents(
      [
        { id, type: 'call' },
        { id, type: 'call' },
        { id, type: 'apply' },
      ],
      person(),
      NOW
    );
    expect(db.executed[0].sql).toContain('"callCount"');
    expect(db.executed[0].sql).toContain('"applyCount"');
    expect(db.executed[0].values).toEqual([id, 1, 1]);
  });

  it('never get in the way, whatever goes wrong', async () => {
    const id = await makePost();
    cache.fail('hincrby');
    await expect(recordEvents([{ id, type: 'view' }], person(), NOW)).resolves.toBeUndefined();
    cache.redis.status = 'end';
    await expect(recordEvents([{ id, type: 'view' }], person(), NOW)).resolves.toBeUndefined();
    expect(await saveCounts(NOW)).toEqual({ views: 0 });
  });
});

describe('who a request is from', () => {
  it('is known by a code it sends, or by its address and kind of browser', () => {
    const coded = whoIs(request(), CODE);
    expect(coded.browser).toBe(whoIs(request(), CODE.toUpperCase()).browser);
    expect(coded.browser).not.toContain(CODE);
    expect(whoIs(request()).browser).not.toBe(coded.browser);
    expect(JSON.stringify(whoIs(request()))).not.toContain('203.0.113.7');
  });

  it('leaves out bots and staff, and nobody else', () => {
    expect(whoIs(request())).toMatchObject({ person: true, staff: false, device: 'mobile' });
    expect(whoIs(request({ 'user-agent': 'Googlebot/2.1' })).person).toBe(false);
    expect(whoIs(request({ 'user-agent': 'WhatsApp/2.23' })).person).toBe(false);
    expect(whoIs(request({}, 'SUPER_ADMIN')).staff).toBe(true);
    expect(whoIs(request({}, 'ADMIN')).staff).toBe(true);
    expect(whoIs(request({}, 'CANDIDATE')).staff).toBe(false);
    expect(whoIs(request({}, 'expired')).staff).toBe(false);
  });
});

describe('limits', () => {
  const times = async (n: number, run: () => Promise<unknown>) => {
    for (let i = 0; i < n; i++) await run();
  };

  it('ask for a check after unusual use, then not again for a while', async () => {
    const who = person();
    await times(20, () => guard(request(), 'contact', who));
    await expect(guard(request(), 'contact', who)).rejects.toMatchObject({
      statusCode: 403,
      code: 'COMMUNITY_CHECK_NEEDED',
    });
    const answered = request({ 'cf-turnstile-response': 'answer' });
    passes = false;
    await expect(guard(answered, 'contact', who)).rejects.toMatchObject({
      code: 'COMMUNITY_CHECK_NEEDED',
    });
    passes = true;
    await guard(answered, 'contact', who);
    await times(10, () => guard(request(), 'contact', who));
    // Passing is for this browser only
    const other = person({ browser: 'browser-2' });
    await guard(request(), 'contact', other);
  });

  it('let people on one network all take part', async () => {
    for (let i = 0; i < 250; i++) {
      await guard(request(), 'contact', person({ browser: `phone-${i}` }));
    }
    // A script changing its code each time is asked too
    await times(51, () =>
      guard(request(), 'contact', person({ browser: `script-${Math.random()}` })).catch(
        () => undefined
      )
    );
    await expect(
      guard(request(), 'contact', person({ browser: 'script-last' }))
    ).rejects.toMatchObject({ code: 'COMMUNITY_CHECK_NEEDED' });
  });

  it('always ask before a report', async () => {
    await expect(guard(request(), 'report', person())).rejects.toMatchObject({
      code: 'COMMUNITY_CHECK_NEEDED',
    });
    const answered = request({ 'cf-turnstile-response': 'answer' });
    await guard(answered, 'report', person());
    await expect(guard(request(), 'report', person())).rejects.toMatchObject({
      code: 'COMMUNITY_CHECK_NEEDED',
    });
  });

  it('refuse far too many, even with the check', async () => {
    const answered = request({ 'cf-turnstile-response': 'answer' });
    await times(80, () => guard(answered, 'contact', person()));
    await expect(guard(answered, 'contact', person())).rejects.toMatchObject({
      statusCode: 429,
      code: 'COMMUNITY_TOO_MANY',
    });
  });

  it('need no check away from the live site, and don’t block anyone without Redis', async () => {
    env.NODE_ENV = 'development';
    delete env.CF_TURNSTILE_SECRET_KEY;
    await guard(request(), 'report', person());
    env.NODE_ENV = 'production';
    env.CF_TURNSTILE_SECRET_KEY = 'a-test-key';
    cache.redis.status = 'end';
    await times(100, () => guard(request(), 'contact', person()));
  });

  it('know the first time of something, for a while', async () => {
    expect(await firstTime('feedback', person(), 60)).toBe(true);
    expect(await firstTime('feedback', person(), 60)).toBe(false);
    expect(await firstTime('feedback', person({ browser: 'another' }), 60)).toBe(true);
    expect(await firstTime('something-else', person(), 60)).toBe(true);
  });
});
