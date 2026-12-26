/**
 * The crawler's daily limits (PLAN.md §6, 26 Dec 2026). On 19 Nov 2026 it asked
 * 10,000 unrelated websites for 129,830 pages that don't exist, and the server
 * was suspended: no job, setting or race may ever take it there again.
 */
import { fakeRedis } from '../../community/__tests__/fake-redis';

const cache = fakeRedis();
/** Every website contacted: the "IngestWebsite" table */
const sites = new Map<string, { day: string | null; purpose: string | null }>();
const sentNotices: Date[] = [];
const locks: string[] = [];
let queue: Promise<void> = Promise.resolve();

/** A query takes a moment, so callers that don't wait for each other overlap */
const moment = () => new Promise((resolve) => setImmediate(resolve));
const table = {
  findUnique: async ({ where }: { where: { site: string } }) => {
    await moment();
    return sites.has(where.site) ? { site: where.site } : null;
  },
  count: async ({ where }: { where: { day: string } }) => {
    await moment();
    return [...sites.values()].filter((s) => s.day === where.day).length;
  },
  create: async ({ data }: { data: { site: string; day: string; purpose: string } }) => {
    await moment();
    if (sites.has(data.site)) throw new Error('unique constraint');
    sites.set(data.site, { day: data.day, purpose: data.purpose });
  },
};

jest.mock('../../config/redis', () => ({ redis: cache.redis }));
jest.mock('../../config/prisma', () => ({
  prisma: {
    ingestWebsite: table,
    employerNotice: {
      count: async ({ where }: { where: { sentAt: { gte: Date } } }) =>
        sentNotices.filter((at) => at >= where.sentAt.gte).length,
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      let release = () => undefined as void;
      try {
        return await fn({
          ingestWebsite: table,
          // The advisory lock: whoever has it goes on, the rest wait for its transaction to end
          $executeRaw: (sql: TemplateStringsArray) => {
            locks.push(sql.join(''));
            const before = queue;
            queue = new Promise((resolve) => (release = resolve));
            return before;
          },
        });
      } finally {
        release();
      }
    },
  },
}));
const settings = {
  newWebsitesPerDay: 300,
  missingPagesPerDay: 3_000,
  noticesPerDay: 20,
  livenessBudgetPerDay: 50_000,
};
jest.mock('../policy/global-settings', () => ({ getGlobalSettings: async () => settings }));

import { CrawlHeldError } from '../http/held';
import {
  claimWebsite,
  countMissingPage,
  discoveryHeld,
  forgetWebsitesForTests,
  limitUse,
  linkChecksKey,
  missingPagesAllowed,
  newWebsitesLeftForDiscovery,
  noticesLeft,
  returnNotice,
  takeNotice,
  websiteOf,
} from '../limits';
import type { CrawlPurpose } from '../http/crawl-context';

/** Noon in India on 27 Dec 2026 */
const NOON = new Date('2026-12-27T06:30:00Z');

/** The hold a claim met, or null when it was let through */
const claim = (host: string, purpose: CrawlPurpose = 'board') =>
  claimWebsite(host, purpose).then(
    () => null,
    (err: unknown) => {
      if (err instanceof CrawlHeldError) return err.reason;
      throw err;
    }
  );
const claimMany = async (from: number, to: number, purpose: CrawlPurpose) => {
  const held: number[] = [];
  for (let i = from; i <= to; i++) if (await claim(`employer${i}.in`, purpose)) held.push(i);
  return held;
};

beforeEach(() => {
  jest.useFakeTimers({ now: NOON, doNotFake: ['setImmediate', 'nextTick'] });
  cache.reset();
  sites.clear();
  sentNotices.length = 0;
  locks.length = 0;
  forgetWebsitesForTests();
  Object.assign(settings, { newWebsitesPerDay: 300, missingPagesPerDay: 3_000, noticesPerDay: 20 });
});
afterEach(() => jest.useRealTimers());

describe('websiteOf', () => {
  it.each([
    ['www.acme.in', 'acme.in'],
    ['Careers.Acme.IN', 'acme.in'],
    ['acme.co.in.', 'acme.co.in'],
    // Customers of one hosting service are different websites
    ['acme.github.io', 'acme.github.io'],
    ['other.github.io', 'other.github.io'],
    // A platform every employer's board is on is one
    ['api.lever.co', 'lever-api'],
    ['acme.wd3.myworkdayjobs.com', 'workday'],
    ['bravo.wd5.myworkdayjobs.com', 'workday'],
  ])('%s is %s', (host, site) => expect(websiteOf(host)).toBe(site));
});

describe('new websites', () => {
  it('lets 300 go in a day and refuses the 301st, whoever asks; known ones still go', async () => {
    expect(await claimMany(1, 300, 'board')).toEqual([]);
    for (const purpose of ['board', 'discovery', 'logo', 'test', 'preview'] as const) {
      expect(await claim('one-more.in', purpose)).toBe('new_websites');
    }
    expect(sites.size).toBe(300);
    // Contacted before: by any of its hosts, for anything
    expect(await claim('careers.employer7.in', 'link-check')).toBeNull();
    forgetWebsitesForTests();
    expect(await claim('www.employer7.in', 'discovery')).toBeNull();
  });

  it('keeps a quarter of them for boards, logos and people', async () => {
    expect(await newWebsitesLeftForDiscovery()).toBe(225);
    expect(await claimMany(1, 226, 'discovery')).toEqual([226]);
    expect(await newWebsitesLeftForDiscovery()).toBe(0);
    expect(await discoveryHeld({ websites: true })).toMatch(/tomorrow/);
    // Discovery's other work asks no new website
    expect(await discoveryHeld()).toBeNull();
    expect(await claimMany(1_001, 1_075, 'board')).toEqual([]);
    expect(await claim('one-more.in', 'board')).toBe('new_websites');
  });

  it("never gives the day's last places to more than there are, however many ask at once", async () => {
    settings.newWebsitesPerDay = 10;
    const answers = await Promise.all(
      Array.from({ length: 40 }, (_, i) => claim(`employer${i}.in`))
    );
    expect(answers.filter((a) => a === null)).toHaveLength(10);
    expect(sites.size).toBe(10);
    expect(new Set(locks)).toEqual(
      new Set(["SELECT pg_advisory_xact_lock(hashtext('ingest:new-websites'))"])
    );
  });

  it('counts one website once when its hosts are asked at the same time', async () => {
    const answers = await Promise.all(
      ['acme.in', 'www.acme.in', 'jobs.acme.in'].map((h) => claim(h))
    );
    expect(answers).toEqual([null, null, null]);
    expect([...sites.keys()]).toEqual(['acme.in']);
  });

  it('begins again at midnight in India', async () => {
    settings.newWebsitesPerDay = 1;
    jest.setSystemTime(new Date('2026-12-27T18:29:00Z')); // 23:59 IST
    expect(await claim('acme.in')).toBeNull();
    expect(await claim('bravo.in')).toBe('new_websites');
    jest.setSystemTime(new Date('2026-12-27T18:31:00Z')); // 00:01 IST on the 28th
    expect(await claim('bravo.in')).toBeNull();
    expect(sites.get('bravo.in')).toEqual({ day: '2026-12-28', purpose: 'board' });
  });

  it('lets none go at 0', async () => {
    settings.newWebsitesPerDay = 0;
    expect(await claim('acme.in')).toBe('new_websites');
  });
});

describe('missing pages', () => {
  it('hold discovery back until tomorrow once the day has met its number', async () => {
    settings.missingPagesPerDay = 3;
    for (let i = 0; i < 2; i++) await countMissingPage();
    await expect(missingPagesAllowed()).resolves.toBeUndefined();
    await countMissingPage();
    await expect(missingPagesAllowed()).rejects.toMatchObject({ reason: 'missing_pages' });
    expect(await discoveryHeld()).toMatch(/3 missing pages/);
    jest.setSystemTime(new Date(NOON.getTime() + 86_400_000));
    await expect(missingPagesAllowed()).resolves.toBeUndefined();
  });

  it("hold it back too when the day's count can't be read", async () => {
    cache.fail('get');
    await expect(missingPagesAllowed()).rejects.toMatchObject({ reason: 'missing_pages' });
  });
});

describe('employer notices', () => {
  it('go 20 a day, the ones already sent that day counted', async () => {
    // Two today, one yesterday
    sentNotices.push(NOON, NOON, new Date('2026-12-26T06:30:00Z'));
    expect(await noticesLeft()).toBe(18);
    const taken = await Promise.all(Array.from({ length: 25 }, () => takeNotice()));
    expect(taken.filter(Boolean)).toHaveLength(18);
    expect(await noticesLeft()).toBe(0);
    // One that wasn't sent after all can go again
    await returnNotice();
    expect(await takeNotice()).toBe(true);
    expect(await takeNotice()).toBe(false);
  });

  it("wait when the day's count can't be read", async () => {
    cache.fail('get');
    expect(await takeNotice()).toBe(false);
    expect(await noticesLeft()).toBe(0);
  });
});

describe('what the Overview page and the alerts are told', () => {
  const use = async (key: string) => (await limitUse()).find((u) => u.key === key);

  it("shows the day's use of each limit, checks past their budget not counted", async () => {
    await claimMany(1, 4, 'board');
    await countMissingPage();
    sentNotices.push(NOON);
    await cache.redis.set(linkChecksKey('2026-12-27'), '50012');
    expect(await limitUse()).toEqual([
      { key: 'new_websites', used: 4, max: 300, daysReached: 0 },
      { key: 'missing_pages', used: 1, max: 3_000, daysReached: 0 },
      { key: 'notices', used: 1, max: 20, daysReached: 0 },
      { key: 'link_checks', used: 50_000, max: 50_000, daysReached: 1 },
    ]);
  });

  it('counts the days running a limit was reached: two of them page someone', async () => {
    settings.newWebsitesPerDay = 2;
    for (const day of [0, 1, 2]) {
      jest.setSystemTime(new Date(NOON.getTime() + day * 86_400_000));
      await claimMany(day * 10 + 1, day * 10 + 2, 'board');
      expect((await use('new_websites'))?.daysReached).toBe(day + 1);
    }
    // The next morning, not reached yet: still the three days up to yesterday
    jest.setSystemTime(new Date(NOON.getTime() + 3 * 86_400_000));
    expect((await use('new_websites'))?.daysReached).toBe(3);
    // A day without: the count starts over
    jest.setSystemTime(new Date(NOON.getTime() + 4 * 86_400_000));
    expect((await use('new_websites'))?.daysReached).toBe(0);
  });

  it('a limit switched off (0) is not one reached', async () => {
    settings.noticesPerDay = 0;
    expect(await use('notices')).toEqual({ key: 'notices', used: 0, max: 0, daysReached: 0 });
  });
});
