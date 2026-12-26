/**
 * The websites contacted before the limit on new ones (26 Dec 2026) are known
 * from the start: 3,752 active boards would otherwise have used up the day's new
 * websites in their first hour, and most would have waited days.
 */
const boards = jest.fn();
const seeds = jest.fn();
const queryRaw = jest.fn();
const createMany = jest.fn();
const marker = { row: null as unknown };
const upsert = jest.fn();

jest.mock('../../config/prisma', () => ({
  prisma: {
    systemConfig: {
      findUnique: async () => marker.row,
      upsert: (args: unknown) => upsert(args),
    },
    jobSourceBoard: { findMany: (args: unknown) => boards(args) },
    ingestDiscoverySeed: { findMany: (args: unknown) => seeds(args) },
    $queryRaw: (sql: TemplateStringsArray) => queryRaw(sql.join('')),
    ingestWebsite: { createMany: (args: unknown) => createMany(args) },
  },
}));
jest.mock('../../config/redis', () => ({ redis: {} }));
jest.mock('../../config/logger', () => ({ __esModule: true, default: { info: jest.fn() } }));

import { rememberContactedWebsites } from '../known-websites';

beforeEach(() => {
  jest.resetAllMocks();
  marker.row = null;
  boards.mockResolvedValue([]);
  seeds.mockResolvedValue([]);
  queryRaw.mockResolvedValue([]);
  createMany.mockImplementation(async ({ data }: { data: unknown[] }) => ({ count: data.length }));
});

const known = () =>
  createMany.mock.calls.flatMap(([args]) => args.data as Array<{ site: string; day?: string }>);

it('fills in the boards read, the websites checked, the job pages and the companies, as of no day', async () => {
  boards.mockResolvedValue([
    { boardKey: 'acme', careersUrl: null, config: null },
    { boardKey: 'careers.bravo.in', careersUrl: 'https://www.bravo.in/jobs', config: null },
    { boardKey: 'iabiiz.fa.ocs.oraclecloud.com|CX_1', careersUrl: null, config: {} },
    {
      boardKey: 'jobs.jobvite.com/charlie',
      careersUrl: null,
      config: {
        sitemapUrls: ['https://cdn.charlie.net/jobs.xml'],
        feed: 'http://feeds.delta.in/x',
      },
    },
  ]);
  seeds.mockResolvedValue([{ website: 'https://www.echo.co.in/', careersUrl: null }]);
  queryRaw.mockImplementation(async (sql: string) =>
    sql.includes('ExternalJobLink')
      ? [{ host: 'jobs.lever.co' }, { host: 'www.foxtrot.in' }, { host: null }]
      : [{ url: 'https://golf.in/about' }, { url: 'nonsense' }]
  );

  const added = await rememberContactedWebsites();
  const sites = known().map((row) => row.site);
  expect(sites).toEqual(
    expect.arrayContaining([
      'bravo.in',
      'oraclecloud.com',
      'jobvite.com',
      'charlie.net',
      'delta.in',
      'echo.co.in',
      'foxtrot.in',
      'golf.in',
      'wikipedia.org',
      'lever-jobs',
      'lever-api',
      'workday',
    ])
  );
  expect(added).toBe(sites.length);
  expect(new Set(sites).size).toBe(sites.length);
  // On no day: none of them counts toward today's
  for (const row of known()) expect(row).toEqual({ site: row.site, purpose: 'before' });
  // Only what was really contacted: a board read, or counted when it was found. The rest is new
  expect(boards.mock.calls[0][0].where).toEqual({
    OR: [{ lastFetchAt: { not: null } }, { lastIndiaCount: { not: null } }],
  });
  expect(seeds.mock.calls[0][0].where).toEqual({ lastFingerprintAt: { not: null } });
  expect(upsert.mock.calls[0][0].where).toEqual({ key: 'ingest.websites.known' });
});

it('does it once', async () => {
  marker.row = { key: 'ingest.websites.known' };
  expect(await rememberContactedWebsites()).toBe(0);
  expect(boards).not.toHaveBeenCalled();
  expect(createMany).not.toHaveBeenCalled();
});

it('is tried again when it didn’t finish: the marker comes last', async () => {
  createMany.mockRejectedValueOnce(new Error('the database is away'));
  await expect(rememberContactedWebsites()).rejects.toThrow('away');
  expect(upsert).not.toHaveBeenCalled();
});
