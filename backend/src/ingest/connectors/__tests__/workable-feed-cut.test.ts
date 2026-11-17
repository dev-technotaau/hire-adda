/**
 * Workable's server ends every download of its feed about 61 seconds after the
 * request (17 Nov 2026), so no download is ever whole and 10 of 10 discovery
 * runs had failed. A cut download is read as far as it got.
 */
const boards = jest.fn();
const createSeed = jest.fn();
const markSeeds = jest.fn();

jest.mock('../../../config/prisma', () => ({
  prisma: {
    jobSourceBoard: { findMany: (...args: unknown[]) => boards(...args) },
    ingestDiscoverySeed: {
      create: (...args: unknown[]) => createSeed(...args),
      updateMany: (...args: unknown[]) => markSeeds(...args),
    },
  },
}));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import fs from 'fs';
import os from 'os';
import path from 'path';
import { Prisma } from '@prisma/client';
import type { BoardRef } from '../../types';
import type { FetchContext } from '../types';
import {
  MIN_PARTIAL_FEED_BYTES,
  WORKABLE_SEARCH_SITEMAP,
  seedFromIndiaSearch,
  tallyFeed,
  workableConnector,
  workableSearchCompanies,
} from '../workable';

beforeEach(() => {
  createSeed.mockReset().mockResolvedValue({});
  markSeeds.mockReset().mockResolvedValue({ count: 1 });
});

/** Two jobs of a Workable India search page, as its job list carries them */
const SEARCH_PAGE =
  '<html><script>window.x={"jobs":[' +
  '{"id":"1","title":"Data Analyst","company":{"id":"a","title":"Mrsool","website":"https://mrsool.co/","image":"x","url":"https://jobs.workable.com/company/a/jobs-at-mrsool"}},' +
  '{"id":"2","title":"Engineer","company":{"id":"b","title":"PriceLabs","website":"http://pricelabs.co","image":"y","url":"https://jobs.workable.com/company/b/jobs-at-pricelabs"}},' +
  '{"id":"3","title":"Analyst","company":{"id":"a","title":"Mrsool","website":"https://mrsool.co/","image":"x","url":"https://jobs.workable.com/company/a/jobs-at-mrsool"}},' +
  '{"id":"4","title":"Writer","company":{"id":"c","title":"No Site","website":"","image":"z"}}' +
  ']}</script></html>';
const SEARCH_SITEMAP =
  '<urlset><url><loc>https://jobs.workable.com/search/india/data-analyst-jobs</loc></url>' +
  '<url><loc>https://jobs.workable.com/search/germany/data-analyst-jobs</loc></url></urlset>';

describe("Workable's India search", () => {
  it('names each employer once, with its own website', () => {
    expect(workableSearchCompanies(SEARCH_PAGE)).toEqual([
      { name: 'Mrsool', website: 'https://mrsool.co/' },
      { name: 'PriceLabs', website: 'http://pricelabs.co' },
    ]);
  });

  it("marks an employer it already knows for Workable's name probes, name and origin kept", async () => {
    createSeed.mockImplementation(async ({ data }: { data: { domain: string } }) => {
      if (data.domain === 'pricelabs.co') {
        throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: 'test',
        });
      }
      return {};
    });
    const log = jest.fn();
    const ctx = {
      http: {
        request: async (url: string) =>
          url === WORKABLE_SEARCH_SITEMAP
            ? { outcome: 'ok', status: 200, body: SEARCH_SITEMAP, bytes: SEARCH_SITEMAP.length }
            : { outcome: 'ok', status: 200, body: SEARCH_PAGE, bytes: SEARCH_PAGE.length },
      },
      log,
      observe: jest.fn(),
    } as unknown as FetchContext;
    await seedFromIndiaSearch(ctx);
    expect(createSeed.mock.calls[0][0].data).toMatchObject({
      name: 'Mrsool',
      origin: 'workable-search',
      workableListedAt: expect.any(Date),
    });
    expect(markSeeds).toHaveBeenCalledTimes(1);
    expect(markSeeds).toHaveBeenCalledWith({
      where: { domain: 'pricelabs.co' },
      data: { workableListedAt: expect.any(Date) },
    });
    expect(log).toHaveBeenCalledWith(
      "Workable's India search: 1 pages, 2 employers, 1 new discovery seeds, " +
        "1 known ones marked for Workable's name probes"
    );
  });
});

const DAY = 86_400_000;
const when = (daysAgo: number) => new Date(Date.now() - daysAgo * DAY).toUTCString();
const jobXml = (company: string, code: string, country: string, daysAgo: number) =>
  `<job><title><![CDATA[Engineer]]></title><date><![CDATA[${when(daysAgo)}]]></date>` +
  `<url><![CDATA[https://apply.workable.com/j/${code}]]></url>` +
  `<company><![CDATA[${company}]]></company><city><![CDATA[Pune]]></city>` +
  `<country><![CDATA[${country}]]></country></job>`;
/** Oldest first, as the feed is; cut part-way through its last job */
const CUT_FEED =
  '<?xml version="1.0" encoding="utf-8"?><source><publisher>Workable</publisher>' +
  jobXml('Acme', 'A1', 'IN', 90) +
  jobXml('Elsewhere Ltd', 'E1', 'US', 60) +
  jobXml('Acme', 'A2', 'IN', 20) +
  jobXml('Beta', 'B1', 'IN', 10) +
  '<job><title><![CDATA[Cut off]]></title><date><![CDATA[' +
  when(1) +
  ']]></date><url><![CDATA[https://apply.workable.com/j/C';

function tmpFile(text: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workable-feed-'));
  const file = path.join(dir, 'feed.xml');
  fs.writeFileSync(file, text);
  return file;
}

describe('tallyFeed', () => {
  it('reads a cut file up to its last whole job', async () => {
    const file = tmpFile(CUT_FEED);
    const { companies, jobs, reached } = await tallyFeed(file, Date.now(), 45);
    expect(jobs).toBe(4);
    expect(reached).toBe(when(10));
    expect([...companies.keys()].sort()).toEqual(['acme', 'beta']);
    expect(companies.get('acme')).toMatchObject({ indiaJobs: 2, freshIndiaJobs: 1 });
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
  });
});

describe('Workable discovery', () => {
  function context(download: { outcome: string; status: number; bytes: number }) {
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'workable-run-'));
    const log = jest.fn();
    const ctx = {
      info: { config: {}, board: null },
      http: {
        download: async (_url: string, file: string) => {
          fs.writeFileSync(file, CUT_FEED);
          return { ...download, error: 'TypeError: terminated (UND_ERR_SOCKET)' };
        },
        request: async (url: string) =>
          url === WORKABLE_SEARCH_SITEMAP
            ? { outcome: 'ok', status: 200, body: SEARCH_SITEMAP, bytes: SEARCH_SITEMAP.length }
            : url.includes('/search/')
              ? { outcome: 'ok', status: 200, body: SEARCH_PAGE, bytes: SEARCH_PAGE.length }
              : {
                  outcome: 'ok',
                  status: 301,
                  location: url.replace('/j/', `/${url.endsWith('B1') ? 'beta-co' : 'acme'}/j/`),
                },
      },
      log,
      observe: jest.fn(),
      workDir,
    } as unknown as FetchContext;
    return { ctx, log, workDir };
  }

  async function discovered(ctx: FetchContext): Promise<BoardRef[]> {
    const out: BoardRef[] = [];
    for await (const ref of workableConnector.listBoards!(ctx)) out.push(ref);
    return out;
  }

  it('reads a download the server cut, and finds the accounts it names', async () => {
    boards.mockResolvedValue([{ boardKey: 'acme', displayName: 'Acme' }]);
    const { ctx, log, workDir } = context({
      outcome: 'network_error',
      status: 200,
      bytes: MIN_PARTIAL_FEED_BYTES + 1,
    });
    const refs = await discovered(ctx);
    expect(refs.map((r) => r.boardKey).sort()).toEqual(['acme', 'beta-co']);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('cut by the server'));
    // India's search first: its employers became discovery seeds (Germany's page unread)
    expect(createSeed).toHaveBeenCalledTimes(2);
    expect(createSeed.mock.calls[0][0]).toEqual({
      data: {
        name: 'Mrsool',
        website: 'https://mrsool.co/',
        domain: 'mrsool.co',
        scope: 'INDIA',
        origin: 'workable-search',
        workableListedAt: expect.any(Date),
      },
    });
    expect(log).toHaveBeenCalledWith(
      "Workable's India search: 1 pages, 2 employers, 2 new discovery seeds, " +
        "0 known ones marked for Workable's name probes"
    );
    // The download is removed after it is read
    expect(fs.readdirSync(workDir)).toEqual([]);
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  it('fails when the cut came too early, or nothing came', async () => {
    for (const download of [
      { outcome: 'network_error', status: 200, bytes: MIN_PARTIAL_FEED_BYTES - 1 },
      { outcome: 'network_error', status: 0, bytes: 0 },
      { outcome: 'rate_limited', status: 429, bytes: 0 },
    ]) {
      const { ctx, workDir } = context(download);
      await expect(discovered(ctx)).rejects.toThrow('Workable feed:');
      expect(fs.readdirSync(workDir)).toEqual([]);
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  });
});
