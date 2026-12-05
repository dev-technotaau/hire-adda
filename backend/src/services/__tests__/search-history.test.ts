/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Search history (search-history.service.ts), 4 Dec 2026. A search is its
 * filters with the words and the place searched, so the homepage's searches
 * (which send those two apart from their filters) are told apart; a row saved
 * before then under its filters alone is taken over by the same search, never
 * by another one. Each row keeps the page its search shows, which the popular
 * searches sitemap lists: every page once, a file at a time by a hash of its
 * address. The sweep fills the page of rows saved before, keeping their dates.
 */
import { createHash } from 'node:crypto';

interface Row {
  id: string;
  userId: string | null;
  sessionId: string | null;
  searchType: 'JOB' | 'COMPANY' | 'CANDIDATE';
  filters: unknown;
  filtersHash: string;
  query: string | null;
  location: string | null;
  resultsCount: number;
  matchCount: number | null;
  pagePath: string | null;
  pageHash: string | null;
  lastSeenAt: Date;
  hits: number;
  createdAt: Date;
  updatedAt: Date;
}

const EARLIER = new Date('2026-11-20T10:00:00Z');
const WRITTEN = new Date('2026-12-04T10:00:00Z');

let rows: Row[] = [];
let made = 0;

const row = (fields: Partial<Row>): Row => ({
  id: `r${++made}`,
  userId: null,
  sessionId: null,
  searchType: 'JOB',
  filters: {},
  filtersHash: 'h',
  query: null,
  location: null,
  resultsCount: 0,
  matchCount: null,
  pagePath: null,
  pageHash: null,
  lastSeenAt: EARLIER,
  hits: 1,
  createdAt: EARLIER,
  updatedAt: EARLIER,
  ...fields,
});

/** Whether a row matches a where: equal fields (null for null), `in` lists */
const matches = (r: any, where: Record<string, any> = {}) =>
  Object.entries(where).every(([key, want]) =>
    want && typeof want === 'object' && !(want instanceof Date)
      ? !('in' in want) || want.in.includes(r[key])
      : (r[key] ?? null) === want
  );

/** A Prisma update: `increment`s added, the rest set, and `updatedAt` moved (@updatedAt) */
function write(r: any, data: Record<string, any>) {
  for (const [key, value] of Object.entries(data)) {
    r[key] =
      value && typeof value === 'object' && 'increment' in value ? r[key] + value.increment : value;
  }
  r.updatedAt = WRITTEN;
}

const searchHistory = {
  findFirst: jest.fn(async ({ where }: any) => rows.find((r) => matches(r, where)) ?? null),
  findMany: jest.fn(async ({ where, skip = 0, take }: any = {}) =>
    rows.filter((r) => matches(r, where)).slice(skip, take === undefined ? undefined : skip + take)
  ),
  upsert: jest.fn(async ({ where, create, update }: any) => {
    const found = rows.find((r) =>
      matches(r, where.user_unique_search ?? where.session_unique_search)
    );
    if (found) {
      write(found, update);
      return found;
    }
    const created = row({ ...create, createdAt: WRITTEN, updatedAt: WRITTEN });
    rows.push(created);
    return created;
  }),
  update: jest.fn(async ({ where, data }: any) => {
    const found = rows.find((r) => r.id === where.id);
    if (!found) throw new Error(`No row ${where.id}`);
    write(found, data);
    return found;
  }),
  delete: jest.fn(async ({ where }: any) => {
    rows = rows.filter((r) => r.id !== where.id);
  }),
  deleteMany: jest.fn(async ({ where }: any) => {
    const before = rows.length;
    rows = rows.filter((r) => !matches(r, where));
    return { count: before - rows.length };
  }),
  groupBy: jest.fn(),
};

/** Raw SQL: the page fill's UPDATE, which leaves `updatedAt` alone */
const executeRaw = jest.fn(
  async (_sql: TemplateStringsArray, path: string, hash: string, ids: { values: string[] }) => {
    let count = 0;
    for (const r of rows) {
      if (ids.values.includes(r.id) && r.pageHash === null) {
        r.pagePath = path;
        r.pageHash = hash;
        count += 1;
      }
    }
    return count;
  }
);
const queryRaw = jest.fn();
const db = { searchHistory, $executeRaw: executeRaw, $queryRaw: queryRaw };

jest.mock('../../config/prisma', () => ({ __esModule: true, default: db, prisma: db }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../config/feature-flags', () => ({ isFeatureEnabled: async () => false }));
jest.mock('../search.service', () => ({ searchService: {} }));

import {
  computeFiltersHash,
  countPopularPages,
  fillSearchPages,
  listPopularPagesInBucket,
  migrateGuestHistory,
  recordSearch,
  searchIdentity,
  searchPagePath,
  topPopularPages,
} from '../search-history.service';

const md5 = (text: string) => createHash('md5').update(text).digest('hex');
const GUEST = '0b6e5a52-5f43-4c6b-9a4e-2f0d8c1e7a10';
const USER = 'u-1';

beforeEach(() => {
  jest.clearAllMocks();
  rows = [];
  made = 0;
});

describe('what makes a search one (4 Dec 2026)', () => {
  it('keeps a listing page search’s hash: its filters hold its words and place', () => {
    const filters = { q: 'nurse', location: 'Pune', jobType: 'FULL_TIME' };
    expect(computeFiltersHash(searchIdentity({ filters, query: 'nurse', location: 'Pune' }))).toBe(
      computeFiltersHash(filters)
    );
  });

  it('tells the homepage’s searches apart by their words and place', () => {
    const nurse = computeFiltersHash(searchIdentity({ filters: {}, query: 'nurse' }));
    const driver = computeFiltersHash(
      searchIdentity({ filters: {}, query: 'driver', location: 'Pune' })
    );
    expect(nurse).not.toBe(driver);
    expect(nurse).not.toBe(computeFiltersHash({}));
    // The same search made on the listing page is the same one
    expect(driver).toBe(computeFiltersHash({ q: 'driver', location: 'Pune' }));
  });
});

describe('the page a search shows', () => {
  const job = (
    query: string | null,
    filters: Record<string, unknown> = {},
    location: string | null = null
  ) => searchPagePath({ searchType: 'JOB', filters, query, location });

  it('is its landing page, whatever the address leaves out', () => {
    expect(job('Nurse', {}, 'Pune')).toBe('/jobs/nurse-jobs-in-pune');
    expect(job(' nurse ', { salaryMin: '20000', sort: 'recent' }, 'pune')).toBe(
      '/jobs/nurse-jobs-in-pune'
    );
    expect(job('nurse', { location: 'Pune' })).toBe('/jobs/nurse-jobs-in-pune');
  });

  it('reads the experience the homepage and the listing pages save', () => {
    expect(job('nurse', { experienceMin: 2 })).toBe('/jobs/nurse-jobs-for-2-years-experience');
    expect(job('nurse', { experienceMin: '2' })).toBe('/jobs/nurse-jobs-for-2-years-experience');
    expect(job('nurse', { experienceMin: '2.5' })).toBe('/jobs/nurse');
  });

  it('leaves out words no address can be made of, and is the plain listing without any', () => {
    expect(job('+++', {}, 'Pune')).toBe('/jobs/in/pune');
    expect(job(null, { salaryMin: '20000' })).toBe('/jobs');
  });

  it('is a company search’s page, and none for any other kind', () => {
    expect(
      searchPagePath({
        searchType: 'COMPANY',
        filters: { q: 'acme' },
        query: 'acme',
        location: 'Pune',
      })
    ).toBe('/companies/in/pune');
    expect(searchPagePath({ searchType: 'CANDIDATE', filters: {}, query: 'nurse' })).toBe('');
  });
});

describe('recording a search', () => {
  it('keeps two homepage searches as two, each with its page', async () => {
    await recordSearch({ sessionId: GUEST, searchType: 'JOB', filters: {}, query: 'nurse' });
    await recordSearch({
      sessionId: GUEST,
      searchType: 'JOB',
      filters: {},
      query: 'driver',
      location: 'Pune',
    });
    expect(rows.map((r) => [r.query, r.location, r.pagePath, r.pageHash])).toEqual([
      ['nurse', null, '/jobs/nurse', md5('/jobs/nurse')],
      ['driver', 'Pune', '/jobs/driver-jobs-in-pune', md5('/jobs/driver-jobs-in-pune')],
    ]);
  });

  it('counts a search made again on the same row', async () => {
    const search = { userId: USER, searchType: 'JOB' as const, filters: {}, query: 'nurse' };
    await recordSearch(search);
    await recordSearch(search);
    expect(rows).toHaveLength(1);
    expect(rows[0].hits).toBe(2);
  });

  it('takes over the row the same search was saved in before 4 Dec 2026', async () => {
    rows.push(
      row({
        sessionId: GUEST,
        filtersHash: computeFiltersHash({}),
        query: 'driver',
        location: 'Pune',
        hits: 3,
      })
    );
    await recordSearch({
      sessionId: GUEST,
      searchType: 'JOB',
      filters: {},
      query: 'driver',
      location: 'Pune',
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      hits: 4,
      filtersHash: computeFiltersHash({ q: 'driver', location: 'Pune' }),
      pagePath: '/jobs/driver-jobs-in-pune',
    });
  });

  it('leaves a row saved before then that holds another search as it is', async () => {
    rows.push(
      row({
        sessionId: GUEST,
        filtersHash: computeFiltersHash({}),
        query: 'driver',
        location: 'Pune',
        hits: 3,
      })
    );
    await recordSearch({ sessionId: GUEST, searchType: 'JOB', filters: {}, query: 'nurse' });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      query: 'driver',
      filtersHash: computeFiltersHash({}),
      hits: 3,
    });
    expect(rows[1]).toMatchObject({ query: 'nurse', hits: 1 });
  });

  it('never looks for an earlier row for a listing page’s search', async () => {
    await recordSearch({
      userId: USER,
      searchType: 'JOB',
      filters: { q: 'nurse', location: 'Pune' },
      query: 'nurse',
      location: 'Pune',
    });
    expect(searchHistory.findFirst).not.toHaveBeenCalled();
    expect(rows[0].filtersHash).toBe(computeFiltersHash({ q: 'nurse', location: 'Pune' }));
  });
});

describe('a guest’s history when they sign in', () => {
  it('merges a search the user saved before 4 Dec 2026 under another hash', async () => {
    rows.push(
      row({
        userId: USER,
        filtersHash: computeFiltersHash({}),
        query: 'driver',
        location: 'Pune',
        hits: 3,
      })
    );
    await recordSearch({
      sessionId: GUEST,
      searchType: 'JOB',
      filters: {},
      query: 'driver',
      location: 'Pune',
    });
    await recordSearch({ sessionId: GUEST, searchType: 'JOB', filters: {}, query: 'nurse' });
    expect(await migrateGuestHistory(GUEST, USER)).toEqual({ migrated: 1, dedup: 1 });
    expect(rows.map((r) => [r.userId, r.sessionId, r.query, r.hits])).toEqual([
      [USER, null, 'driver', 4],
      [USER, null, 'nurse', 1],
    ]);
  });

  it('merges two guest rows of one search under different hashes', async () => {
    rows.push(
      row({
        sessionId: GUEST,
        filtersHash: computeFiltersHash({}),
        query: 'driver',
        location: 'Pune',
        hits: 2,
      }),
      row({
        sessionId: GUEST,
        filtersHash: computeFiltersHash({ q: 'driver', location: 'Pune' }),
        query: 'driver',
        location: 'Pune',
      })
    );
    expect(await migrateGuestHistory(GUEST, USER)).toEqual({ migrated: 1, dedup: 1 });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userId: USER, sessionId: null, hits: 3 });
  });
});

describe('filling the page of rows saved before (the sweep)', () => {
  it('gives each its page a batch at a time, one write a page, keeping its dates', async () => {
    for (let i = 0; i < 1203; i += 1) {
      rows.push(row({ sessionId: `s-${i}`, query: i % 2 ? 'nurse' : 'driver', location: 'Pune' }));
    }
    rows.push(row({ sessionId: 's-x', pagePath: '/jobs/it-jobs', pageHash: md5('/jobs/it-jobs') }));
    expect(await fillSearchPages()).toBe(1203);
    expect(rows.every((r) => r.pagePath !== null && r.pageHash === md5(r.pagePath))).toBe(true);
    expect(rows.filter((r) => r.pagePath === '/jobs/nurse-jobs-in-pune')).toHaveLength(601);
    expect(rows.every((r) => r.updatedAt === EARLIER)).toBe(true);
    // 500, 500 and 203 rows, each batch two pages
    expect(executeRaw).toHaveBeenCalledTimes(6);
    expect(searchHistory.update).not.toHaveBeenCalled();
  });

  it('stops at its most for a run, and the next run goes on', async () => {
    for (let i = 0; i < 30; i += 1) rows.push(row({ sessionId: `s-${i}`, query: 'nurse' }));
    expect(await fillSearchPages(20)).toBe(20);
    expect(rows.filter((r) => r.pageHash === null)).toHaveLength(10);
    expect(await fillSearchPages()).toBe(10);
    expect(await fillSearchPages()).toBe(0);
  });
});

describe('the popular searches the sitemap lists', () => {
  const groups = [
    {
      pageHash: 'a17',
      _min: { pagePath: '/jobs/nurse-jobs-in-pune' },
      _max: { updatedAt: EARLIER },
    },
    { pageHash: 'a3c', _min: { pagePath: '/jobs/it-jobs' }, _max: { updatedAt: null } },
  ];

  it('reads a file’s pages by the range of their hashes, each once, after the last one', async () => {
    searchHistory.groupBy.mockResolvedValue(groups);
    const page = await listPopularPagesInBucket({
      range: { gte: 'a', lt: 'b' },
      after: 'a0f',
      limit: 2,
    });
    expect(searchHistory.groupBy).toHaveBeenCalledWith({
      by: ['pageHash'],
      where: {
        pageHash: { not: null, gte: 'a', lt: 'b', gt: 'a0f' },
        pagePath: { notIn: ['', '/jobs', '/companies'] },
      },
      _min: { pagePath: true },
      _max: { updatedAt: true },
      orderBy: { pageHash: 'asc' },
      take: 2,
    });
    expect(page).toEqual({
      items: [
        { path: '/jobs/nurse-jobs-in-pune', updatedAt: EARLIER },
        { path: '/jobs/it-jobs', updatedAt: null },
      ],
      cursor: 'a3c',
    });
  });

  it('ends a file on a page shorter than asked', async () => {
    searchHistory.groupBy.mockResolvedValue(groups);
    const page = await listPopularPagesInBucket({ range: {}, after: null, limit: 2000 });
    expect(page.cursor).toBeNull();
    expect(searchHistory.groupBy.mock.calls[0][0].where.pageHash).toEqual({ not: null });
  });

  it('counts the different pages, the plain listings left out', async () => {
    queryRaw.mockResolvedValue([{ pages: BigInt(12_345) }]);
    expect(await countPopularPages()).toBe(12_345);
    const [sql, notListed] = queryRaw.mock.calls[0];
    expect(sql.join('?')).toContain('count(DISTINCT "pageHash")');
    expect(notListed.values).toEqual(['', '/jobs', '/companies']);
  });

  it('gives a sitemap from before the split the most searched pages, most first', async () => {
    searchHistory.groupBy.mockResolvedValue(groups);
    expect(await topPopularPages(5000)).toHaveLength(2);
    expect(searchHistory.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        by: ['pageHash'],
        _sum: { hits: true },
        orderBy: { _sum: { hits: 'desc' } },
        take: 5000,
      })
    );
  });
});
