/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Insights (PLAN.md 6.9): the days it covers, what's compared, its groups
 * and its exports. Its SQL is tried on a real database, not here.
 */
import { countGroups, fakeDb } from './fake-db';

const db = fakeDb();
const audited: any[] = [];

jest.mock('../../config/prisma', () => ({
  __esModule: true,
  default: db.prisma,
  prisma: db.prisma,
}));
jest.mock('../../config/redis', () => ({ __esModule: true, redis: { status: 'end' } }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../services/audit.service', () => ({
  AuditService: {
    log: jest.fn(async (entry: any) => {
      audited.push(entry);
    }),
  },
}));
jest.mock('../../services/cache-tags', () => ({
  COMMUNITY_SETTINGS_TAG: 'community-settings',
  tagVersions: jest.fn(async () => null),
}));

import {
  exportInput,
  exportInsights,
  insights,
  insightsPosts,
  periodBefore,
  periodQuery,
  postsQuery,
  SPLITS,
  splitBy,
} from '../insights';
import { staff, uuid } from './fixtures';

const on = (day: string) => new Date(`${day}T00:00:00.000Z`);
const daily = (postId: string, day: string, counts: object) =>
  db.prisma.communityPostDaily.create({ data: { postId, day: on(day), ...counts } });
const post = (n: number, over: object = {}) =>
  db.prisma.communityPost.create({
    data: { id: uuid(n), type: 'REQUIREMENT', status: 'PUBLISHED', headline: `Post ${n}`, ...over },
  });

beforeEach(() => {
  db.reset();
  audited.length = 0;
  for (const name of ['communityPostDaily', 'communityFeedback'] as const) {
    db.prisma[name].groupBy = jest.fn(async (args: any) =>
      countGroups(db.tables[name].rows(), args)
    );
  }
});

describe('the days', () => {
  it('are in order, real, and up to a year', () => {
    const ok = (from: string, to: string) => periodQuery.safeParse({ from, to }).success;
    expect(ok('2026-12-01', '2026-12-01')).toBe(true);
    expect(ok('2026-12-02', '2026-12-01')).toBe(false);
    expect(ok('2026-02-30', '2026-03-01')).toBe(false);
    expect(ok('2025-12-01', '2026-12-01')).toBe(true);
    expect(ok('2025-11-30', '2026-12-01')).toBe(false);
    const posts = postsQuery.parse({ from: '2026-12-01', to: '2026-12-02', page: '2' });
    expect(posts).toMatchObject({ sort: 'views', page: 2, pageSize: 10 });
  });

  it('are compared with as many before them', () => {
    expect(periodBefore({ from: '2026-12-01', to: '2026-12-01' })).toEqual({
      from: '2026-11-30',
      to: '2026-11-30',
    });
    expect(periodBefore({ from: '2026-03-01', to: '2026-03-28' })).toEqual({
      from: '2026-02-01',
      to: '2026-02-28',
    });
  });
});

describe('what happened', () => {
  it('adds up both periods, with every day in order, in India time', async () => {
    // Published at half past midnight on the 2nd in India, which is still the 1st in UTC
    await post(1, { publishedAt: new Date('2026-12-01T19:00:00Z') });
    await post(2, { publishedAt: new Date('2026-11-28T10:00:00Z') });
    await daily(uuid(1), '2026-12-02', { views: 10, contacts: 2, useful: 3, notUseful: 1 });
    await daily(uuid(2), '2026-12-01', { views: 5 });
    await daily(uuid(2), '2026-11-29', { views: 7 });
    await daily(uuid(2), '2026-11-20', { views: 99 });
    for (const [rating, createdAt] of [
      [3, '2026-12-02T10:00:00Z'],
      [3, '2026-12-02T11:00:00Z'],
      [1, '2026-11-30T10:00:00Z'],
    ] as const) {
      await db.prisma.communityFeedback.create({
        data: { rating, createdAt: new Date(createdAt) },
      });
    }
    const times = [{ weekday: 3, hour: 0, posts: 1, views: 10, contacts: 2 }];
    db.onQuery.answer = (sql) => (sql.includes('ISODOW') ? times : undefined);

    const found = await insights({ from: '2026-12-01', to: '2026-12-03' });
    expect(found.before).toEqual({ from: '2026-11-28', to: '2026-11-30' });
    expect(found.totals).toMatchObject({
      posts: 1,
      views: 15,
      contacts: 2,
      shares: 0,
      feedback: [0, 0, 2],
    });
    expect(found.totalsBefore).toMatchObject({ posts: 1, views: 7, feedback: [1, 0, 0] });
    expect(found.days.map((d) => [d.day, d.posts, d.views])).toEqual([
      ['2026-12-01', 0, 5],
      ['2026-12-02', 1, 10],
      ['2026-12-03', 0, 0],
    ]);
    expect(found.daysBefore).toHaveLength(3);
    expect(found.times).toEqual(times);
  });

  it('is zero, not missing, when nothing happened', async () => {
    const found = await insights({ from: '2026-12-01', to: '2026-12-01' });
    expect(found.totals).toMatchObject({ posts: 0, views: 0, votes: 0, feedback: [0, 0, 0] });
  });
});

describe('the posts', () => {
  it('have the most first, a page at a time, without anyone’s contact details', async () => {
    await post(1, { headline: 'Call 98765 43210 for a job' });
    await post(2);
    await post(3);
    await daily(uuid(1), '2026-12-01', { views: 5, contacts: 9 });
    await daily(uuid(1), '2026-12-02', { views: 5 });
    await daily(uuid(2), '2026-12-01', { views: 20 });
    await daily(uuid(3), '2026-11-01', { views: 900 });
    // Deleted for good since
    await daily(uuid(9), '2026-12-01', { views: 1 });

    const query = { from: '2026-12-01', to: '2026-12-02', page: 1, pageSize: 2 };
    const byViews = await insightsPosts({ ...query, sort: 'views' });
    expect(byViews).toMatchObject({ total: 3, page: 1 });
    expect(byViews.rows.map((row) => [row.id, row.views])).toEqual([
      [uuid(2), 20],
      [uuid(1), 10],
    ]);
    expect(byViews.rows[1].headline).not.toContain('98765');
    const [most] = (await insightsPosts({ ...query, sort: 'contacts' })).rows;
    expect(most.id).toBe(uuid(1));
    expect((await insightsPosts({ ...query, sort: 'views', page: 9 })).page).toBe(2);
  });
});

describe('groups', () => {
  const group = (key: string) => ({ key, label: key, posts: 1, views: 1 });
  const answer = (...keys: string[]) => {
    db.onQuery.answer = (sql) => (sql.includes('CROSS JOIN LATERAL') ? keys.map(group) : undefined);
  };
  const when = { from: '2026-12-01', to: '2026-12-02' };
  const labels = async (by: (typeof SPLITS)[number]) =>
    (await splitBy(when, by)).rows.map((row) => row.label);

  it('have a name people know, whatever they’re saved as', async () => {
    answer('REQUIREMENT', 'SOCIAL');
    expect(await labels('type')).toEqual(['Requirements', 'Social posts']);
    answer('', 'Priya Sharma');
    expect(await labels('publisher')).toEqual(['Hire Adda', 'Priya Sharma']);
    expect(await labels('source')).toEqual(['Not given', 'Priya Sharma']);
    await db.prisma.user.create({ data: { id: uuid(1), firstName: 'Asha', lastName: 'Verma' } });
    answer(uuid(1), uuid(2), '');
    expect(await labels('author')).toEqual(['Asha Verma', 'Deleted account', 'Not known']);
    // Someone who can see Insights may not be able to see posts
    answer('Noida group, Ravi 98765 43210');
    expect(await labels('source')).toEqual(['Noida group, Ravi [contact hidden]']);
  });

  it('only ever ask about the days they’re for', async () => {
    for (const by of SPLITS) {
      db.executed.length = 0;
      await splitBy(when, by);
      const [query] = db.executed;
      expect(query.values.filter((v) => v instanceof Date)).toEqual([
        on('2026-12-01'),
        on('2026-12-02'),
      ]);
    }
  });
});

describe('exports', () => {
  const when = { from: '2026-12-01', to: '2026-12-02' };
  const viewer = staff(uuid(1), ['community.insights.view']);

  it('are CSV files Excel opens properly, and are recorded', async () => {
    await post(1, { headline: '=HYPERLINK("x"), नोएडा', publishedAt: on('2026-12-01') });
    await daily(uuid(1), '2026-12-01', { views: 5 });
    const posts = await exportInsights({ ...when, what: 'posts' }, viewer);
    expect(posts.charCodeAt(0)).toBe(0xfeff);
    const [heading, row, rest] = posts.slice(1).split('\r\n');
    expect(heading).toMatch(/^Post,Headline,Type,Published,Views,Visitors,Contact taps/);
    // Excel would run a cell that starts with "="
    expect(row).toMatch(/^CF-\d+,"'=HYPERLINK\(""x""\), नोएडा",Requirement,2026-12-01,5,0/);
    expect(rest).toBe('');

    const days = await exportInsights({ ...when, what: 'days' }, viewer);
    expect(days.trim().split('\r\n')).toHaveLength(3);
    expect(audited.map((entry) => [entry.action, entry.details.what, entry.details.rows])).toEqual([
      ['COMMUNITY_INSIGHTS_EXPORTED', 'posts', 1],
      ['COMMUNITY_INSIGHTS_EXPORTED', 'days', 2],
    ]);
  });

  it('need permission, for something there is', async () => {
    await expect(
      exportInsights({ ...when, what: 'days' }, staff(uuid(2), ['community.posts.view']))
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(audited).toEqual([]);
    const ok = (what: string) => exportInput.safeParse({ ...when, what }).success;
    expect([...SPLITS, 'days', 'posts'].every(ok)).toBe(true);
    expect(ok('people')).toBe(false);
  });
});
