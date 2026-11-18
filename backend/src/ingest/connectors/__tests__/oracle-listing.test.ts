/**
 * Oracle Recruiting lists: read newest first to the real end, never to the
 * first short page (17 Nov 2026: Kotak's runs stopped at 1,699 of 12,130 jobs
 * when Oracle answered 99 rows mid-list, and closed every job past that point).
 * Held jobs are kept by their place on the list, with their details read once
 * a week, so a board of 10,000 India jobs doesn't cost 10,000 requests a run.
 */
const smembers = jest.fn();
const sadd = jest.fn();
const findLinks = jest.fn();

jest.mock('../../../config/redis', () => ({
  redis: {
    smembers: (...args: unknown[]) => smembers(...args),
    sadd: (...args: unknown[]) => sadd(...args),
    expire: jest.fn().mockResolvedValue(1),
  },
}));
jest.mock('../../../config/prisma', () => ({
  prisma: { externalJobLink: { findMany: (...args: unknown[]) => findLinks(...args) } },
}));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import type { FetchContext } from '../types';
import type { RawJob } from '../../types';
import { oracleConnector, oracleJobKey, oracleRequisitionId, weeklyReadDay } from '../partners';

const HOST = 'hcbt.fa.em2.oraclecloud.com';
const BOARD = `${HOST}|CX`;
const DAY = 86_400_000;
const today = Math.floor((Date.now() + 330 * 60_000) / DAY);

/** A job's id as the board stores it: its key and the requisition number */
const key = (id: string) => `${BOARD}|${id}`;
/** The requisition number of a yielded item */
const rid = (item: RawJob) => (item.externalId ?? '').slice(BOARD.length + 1);
/** Records as the board stores them: ids with the board's key, at this board's addresses */
const stored = <T extends { externalId: string }>(rows: T[]) =>
  rows.map((r) => ({
    applyUrl: `https://${HOST}/hcmUI/CandidateExperience/en/sites/CX/job/${r.externalId}`,
    ...r,
    externalId: key(r.externalId),
  }));

interface Req {
  Id: string;
  Title?: string;
  PrimaryLocation?: string;
  PrimaryLocationCountry?: string;
}
const india = (id: string): Req => ({
  Id: id,
  Title: `Role ${id}`,
  PrimaryLocation: 'Mumbai, Maharashtra, India',
  PrimaryLocationCountry: 'IN',
});
const abroad = (id: string): Req => ({
  Id: id,
  Title: `Role ${id}`,
  PrimaryLocation: 'London, United Kingdom',
  PrimaryLocationCountry: 'GB',
});

/**
 * A fake Oracle: `pages` are the list pages in order (each page what one
 * request answers), `total` its TotalJobsCount. Detail requests answer for any id.
 */
function oracleSite(opts: { pages: Req[][]; total: number | null; failDetails?: string[] }) {
  const requests: string[] = [];
  const getJson = async (url: string) => {
    requests.push(url);
    const finder = decodeURIComponent(new URL(url).searchParams.get('finder') ?? '');
    if (url.includes('recruitingCEJobRequisitionDetails')) {
      const id = finder.match(/Id="([^"]+)"/)?.[1] ?? '';
      if (opts.failDetails?.includes(id)) {
        return { res: { outcome: 'http_error', status: 500, bytes: 0 }, data: null };
      }
      return {
        res: { outcome: 'ok', status: 200, bytes: 100 },
        data: { items: [{ Id: id, ExternalDescriptionStr: `<p>About ${id}</p>` }] },
      };
    }
    const offset = Number(finder.match(/offset=(\d+)/)?.[1] ?? 0);
    const list = opts.pages[offset / 100] ?? [];
    return {
      res: { outcome: 'ok', status: 200, bytes: 1000 },
      data: { items: [{ TotalJobsCount: opts.total, requisitionList: list }] },
    };
  };
  return { requests, getJson };
}

function context(site: ReturnType<typeof oracleSite>) {
  const partial = jest.fn();
  const ctx = {
    info: {
      sourceId: 's1',
      sourceKey: 'oracle-recruiting',
      kind: 'ORACLE_RECRUITING',
      medium: 'JSON_API',
      config: {},
      credentials: null,
      board: {
        id: 'b1',
        boardKey: `${HOST}|CX`,
        etag: null,
        lastModified: null,
        careersUrl: null,
        primaryDomain: null,
        displayName: 'Kotak Mahindra Bank',
      },
    },
    http: { getJson: site.getJson },
    log: jest.fn(),
    issue: jest.fn(),
    observe: jest.fn(),
    partialListing: partial,
    conditional: { etag: null, lastModified: null, set: jest.fn(), notModified: jest.fn() },
    workDir: '/tmp',
  } as unknown as FetchContext;
  return { ctx, partial };
}

async function read(ctx: FetchContext): Promise<RawJob[]> {
  const out: RawJob[] = [];
  for await (const item of oracleConnector.fetch(ctx)) out.push(item);
  return out;
}

const page = (from: number, count: number, make = india) =>
  Array.from({ length: count }, (_, i) => make(String(from + i)));

beforeEach(() => {
  smembers.mockReset().mockResolvedValue([]);
  sadd.mockReset().mockResolvedValue(1);
  findLinks.mockReset().mockResolvedValue([]);
});

describe('Oracle Recruiting lists', () => {
  it('reads past a short page to the end, newest first, and the list is whole', async () => {
    // Oracle's short page mid-list: 99 rows at offset 100 of 250
    const site = oracleSite({ pages: [page(1, 100), page(101, 99), page(201, 50)], total: 250 });
    const { ctx, partial } = context(site);
    const items = await read(ctx);
    expect(new Set(items.map((i) => i.externalId)).size).toBe(249);
    const lists = site.requests.filter((u) => u.includes('recruitingCEJobRequisitions?'));
    expect(lists).toHaveLength(3);
    expect(decodeURIComponent(lists[0])).toContain('sortBy=POSTING_DATES_DESC');
    // 249 of 250 is within what a list may be short of mid-read
    expect(partial).not.toHaveBeenCalled();
  });

  it('calls a list partial when Oracle counts more than it serves, so nothing closes as missing', async () => {
    const site = oracleSite({ pages: [page(1, 100), page(101, 100)], total: 12_130 });
    const { ctx, partial } = context(site);
    await read(ctx);
    expect(partial).toHaveBeenCalledTimes(1);
    expect(partial.mock.calls[0][0]).toMatch(/200 of the 12130 jobs/);
  });

  it('asks no details for a job outside India, or for a held live job on its other days', async () => {
    const held = ['1', '2', '3'].find((id) => !weeklyReadDay(id, today))!;
    findLinks.mockResolvedValue(
      stored([
        { externalId: held, state: 'ACTIVE', contentHash: 'h', closedAt: null, jobPostId: 'j1' },
      ])
    );
    const site = oracleSite({ pages: [[india(held), abroad('900'), india('901')]], total: 3 });
    const { ctx } = context(site);
    const items = await read(ctx);
    const details = site.requests.filter((u) => u.includes('Details'));
    // Only the new India job's details
    expect(details).toHaveLength(1);
    expect(decodeURIComponent(details[0])).toContain('Id="901"');
    expect(items.find((i) => i.externalId === key(held))?.listedOnly).toBe(true);
    expect(items.find((i) => i.externalId === key('900'))?.listedOnly).toBeUndefined();
  });

  it("reads a held job's details on its weekly day, once that day", async () => {
    const due = Array.from({ length: 30 }, (_, i) => String(i + 1)).find((id) =>
      weeklyReadDay(id, today)
    )!;
    const row = {
      externalId: due,
      state: 'ACTIVE',
      contentHash: 'h',
      closedAt: null,
      jobPostId: 'j',
    };
    findLinks.mockResolvedValue(stored([row]));
    let site = oracleSite({ pages: [[india(due)]], total: 1 });
    let { ctx } = context(site);
    let items = await read(ctx);
    expect(items[0].listedOnly).toBeUndefined();
    expect(sadd).toHaveBeenCalledWith(
      expect.stringContaining(`ingest:oracle:read:${HOST}:CX:`),
      due
    );
    // Read already today: the next run keeps it by its place on the list
    smembers.mockResolvedValue([due]);
    site = oracleSite({ pages: [[india(due)]], total: 1 });
    ({ ctx } = context(site));
    items = await read(ctx);
    expect(items[0].listedOnly).toBe(true);
    expect(site.requests.filter((u) => u.includes('Details'))).toHaveLength(0);
  });

  it('reads a closed job still listed so it can come back, a share of the live jobs a run', async () => {
    const live = Array.from({ length: 100 }, (_, i) => ({
      externalId: `L${i}`,
      state: 'ACTIVE',
      contentHash: 'h',
      closedAt: null,
      jobPostId: `j${i}`,
    })).filter((r) => !weeklyReadDay(r.externalId, today));
    const closed = Array.from({ length: 40 }, (_, i) => ({
      externalId: `C${i}`,
      state: 'CLOSED',
      contentHash: 'h',
      closedAt: new Date(Date.now() - 3 * DAY),
      jobPostId: `jc${i}`,
    }));
    const stale = {
      externalId: 'OLD',
      state: 'CLOSED',
      contentHash: 'h',
      closedAt: new Date(Date.now() - 40 * DAY),
      jobPostId: 'jo',
    };
    findLinks.mockResolvedValue(stored([...live, ...closed, stale]));
    const list = [...live, ...closed, stale].map((r) => india(r.externalId));
    const site = oracleSite({ pages: [list.slice(0, 100), list.slice(100)], total: list.length });
    const { ctx } = context(site);
    const items = await read(ctx);
    const reread = items.filter((i) => rid(i).startsWith('C') && !i.listedOnly);
    // 20% of the live jobs: under the guard that holds a run changing 30%
    expect(reread).toHaveLength(Math.floor(live.length * 0.2));
    // Closed over 30 days ago: it can't come back, so it isn't read
    expect(items.find((i) => rid(i) === 'OLD')).toBeUndefined();
  });

  it("reads few enough back on a small board that the guard doesn't hold its run", async () => {
    // 19 live jobs: 10 back at once is 53%, over the guard's 30% (18 Nov 2026)
    const live = Array.from({ length: 60 }, (_, i) => ({
      externalId: `L${i}`,
      state: 'ACTIVE',
      contentHash: 'h',
      closedAt: null,
      jobPostId: `j${i}`,
    }))
      .filter((r) => !weeklyReadDay(r.externalId, today))
      .slice(0, 19);
    const closed = Array.from({ length: 15 }, (_, i) => ({
      externalId: `C${i}`,
      state: 'CLOSED',
      contentHash: 'h',
      closedAt: new Date(Date.now() - 3 * DAY),
      jobPostId: `jc${i}`,
    }));
    findLinks.mockResolvedValue(stored([...live, ...closed]));
    const site = oracleSite({
      pages: [[...live, ...closed].map((r) => india(r.externalId))],
      total: live.length + closed.length,
    });
    const { ctx } = context(site);
    const items = await read(ctx);
    expect(live).toHaveLength(19);
    expect(items.filter((i) => rid(i).startsWith('C') && !i.listedOnly)).toHaveLength(3);
  });

  it('keeps a held job by its place when its details fail, and skips a new one', async () => {
    // A held job due its weekly read today (one id in seven is)
    const id = Array.from({ length: 50 }, (_, i) => String(i + 5)).find((x) =>
      weeklyReadDay(x, today)
    )!;
    findLinks.mockResolvedValue(
      stored([
        { externalId: id, state: 'ACTIVE', contentHash: 'h', closedAt: null, jobPostId: 'j' },
      ])
    );
    const site = oracleSite({
      pages: [[india(id), india('77')]],
      total: 2,
      failDetails: [id, '77'],
    });
    const { ctx } = context(site);
    const items = await read(ctx);
    expect(items.find((i) => i.externalId === key(id))?.listedOnly).toBe(true);
    expect(items.find((i) => rid(i) === '77')).toBeUndefined();
  });

  it("keys a job by its board, so another employer's same requisition number is another record", async () => {
    // Williams-Sonoma's 13511 and Jubilant's 13511 were one record that both
    // boards' runs wrote over, hourly (18 Nov 2026)
    const site = oracleSite({ pages: [[india('13511')]], total: 1 });
    const { ctx } = context(site);
    const [only] = await read(ctx);
    expect(only.externalId).toBe(`${HOST}|CX|13511`);
    expect(oracleJobKey('ehac.fa.us6.oraclecloud.com|CX_1', '13511')).not.toBe(only.externalId);
    // The id it had before, so the board's record under it moves (runner/process.ts)
    expect(only.formerExternalId).toBe('13511');
    expect(oracleRequisitionId(BOARD, only.externalId!)).toBe('13511');
    expect(oracleRequisitionId(BOARD, '13511')).toBe('13511');
  });

  it('knows its records still stored under the requisition number alone', async () => {
    const held = ['1', '2', '3'].find((id) => !weeklyReadDay(id, today))!;
    findLinks.mockResolvedValue([
      {
        externalId: held,
        state: 'ACTIVE',
        contentHash: 'h',
        closedAt: null,
        jobPostId: 'j1',
        applyUrl: `https://${HOST}/hcmUI/CandidateExperience/en/sites/CX/job/${held}`,
      },
    ]);
    const site = oracleSite({ pages: [[india(held)]], total: 1 });
    const { ctx } = context(site);
    const items = await read(ctx);
    // Held, so kept by its place on the list: no detail request
    expect(site.requests.filter((u) => u.includes('Details'))).toHaveLength(0);
    expect(items[0]).toMatchObject({
      externalId: key(held),
      formerExternalId: held,
      listedOnly: true,
    });
  });

  it("reads first the live jobs holding another site's job, within the run's share of changes", async () => {
    // 25 live jobs, 8 written over by another employer's runs (Williams-Sonoma, 18 Nov 2026)
    const live = stored(
      Array.from({ length: 80 }, (_, i) => ({
        externalId: `L${i}`,
        state: 'ACTIVE',
        contentHash: 'h',
        closedAt: null,
        jobPostId: `j${i}`,
      }))
        .filter((r) => !weeklyReadDay(r.externalId, today))
        .slice(0, 25)
    );
    const other =
      'https://fa-exph-saasfaprod1.fa.ocs.oraclecloud.com/hcmUI/CandidateExperience/en/sites/jubilant/job/';
    for (const r of live.slice(0, 8)) {
      r.applyUrl = `${other}${rid({ externalId: r.externalId } as RawJob)}`;
    }
    const closed = stored(
      Array.from({ length: 4 }, (_, i) => ({
        externalId: `C${i}`,
        state: 'CLOSED',
        contentHash: 'h',
        closedAt: new Date(Date.now() - 3 * DAY),
        jobPostId: `jc${i}`,
      }))
    );
    findLinks.mockResolvedValue([...live, ...closed]);
    const list = [...live, ...closed].map((r) =>
      india(rid({ externalId: r.externalId } as RawJob))
    );
    const site = oracleSite({ pages: [list], total: list.length });
    const { ctx } = context(site);
    const items = await read(ctx);
    expect(live).toHaveLength(25);
    // A fifth of the 25 live jobs a run (two thirds of the guard's 30%): 5 put
    // right now, 3 kept by their place till the next run, none read back yet
    const foreignIds = new Set(live.slice(0, 8).map((r) => r.externalId));
    const foreign = items.filter((i) => foreignIds.has(i.externalId!));
    expect(foreign.filter((i) => !i.listedOnly)).toHaveLength(5);
    expect(foreign.filter((i) => i.listedOnly)).toHaveLength(3);
    expect(items.filter((i) => rid(i).startsWith('C'))).toHaveLength(0);
    expect(site.requests.filter((u) => u.includes('Details'))).toHaveLength(5);
  });

  it('a connection test reads one page and calls nothing partial', async () => {
    const site = oracleSite({ pages: [page(1, 100), page(101, 100)], total: 5000 });
    const { ctx, partial } = context(site);
    const result = await oracleConnector.testConnection(ctx);
    expect(result.ok).toBe(true);
    expect(site.requests.filter((u) => u.includes('recruitingCEJobRequisitions?'))).toHaveLength(1);
    expect(partial).not.toHaveBeenCalled();
  });
});
