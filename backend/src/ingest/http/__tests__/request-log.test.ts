/**
 * The crawler's own log (owner decision, 23 Dec 2026): every request it makes,
 * kept 180 days, so that a complaint can be answered with what was asked, when,
 * and what came back. On 19 Nov 2026 it couldn't be.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';
import zlib from 'zlib';

const stored = new Map<string, Buffer>();
const storage = { up: true, configured: true };
jest.mock('../../../services/storage.service', () => ({
  isR2Configured: () => storage.configured,
  putBufferToR2: async (data: Buffer, key: string) => {
    if (!storage.up) throw new Error('storage is away');
    stored.set(key, data);
  },
  listObjectKeys: async (prefix: string, token?: string) => {
    // Two a page, as a full bucket would be read
    const keys = [...stored.keys()].filter((k) => k.startsWith(prefix)).sort();
    const from = Number(token ?? 0);
    return {
      objects: keys.slice(from, from + 2).map((key) => ({ key })),
      nextToken: from + 2 < keys.length ? String(from + 2) : undefined,
    };
  },
  getObjectStream: async (key: string) => ({ body: Readable.from([stored.get(key)!]) }),
  downloadFileFromR2: async (key: string) => stored.get(key)!,
  deleteFileFromR2: async (key: string) => void stored.delete(key),
  r2ObjectMissing: async (key: string) => !stored.has(key),
}));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import type { CrawlContext } from '../crawl-context';
import {
  bundleRequestLog,
  closeRequestLog,
  findRequests,
  logRequest,
  loggedUrl,
  requestLogFits,
  requestLogWaitSeconds,
  resetRequestLogForTests,
  shipRequestLog,
} from '../request-log';

const BOARD: CrawlContext = { purpose: 'board', source: 'lever', runId: 'run-1' };
const NOON = new Date('2026-12-27T12:00:00Z');
let dir: string;
const folder = () => path.join(dir, 'request-log');
const waiting = () => (fs.existsSync(folder()) ? fs.readdirSync(folder()) : []);

const ask = (url: string, at = NOON, over: Partial<{ status: number; error: string }> = {}) =>
  logRequest(
    { at, method: 'GET', url, status: over.status ?? 200, bytes: 10, ms: 5, error: over.error },
    BOARD
  );
/** A stored file's lines */
const lines = (key: string) =>
  zlib
    .gunzipSync(stored.get(key)!)
    .toString('utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { url: string });
const urls = (key: string) => lines(key).map((line) => line.url);
const parts = () => [...stored.keys()].filter((key) => key.includes('/parts/')).sort();

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'request-log-test-'));
  process.env.INGEST_WORK_DIR = dir;
  Object.assign(storage, { up: true, configured: true });
  stored.clear();
  await resetRequestLogForTests();
});
afterEach(async () => {
  await resetRequestLogForTests();
  fs.rmSync(dir, { recursive: true, force: true });
  delete process.env.INGEST_WORK_DIR;
});

describe('an address in the log', () => {
  it.each([
    ['https://a.in/jobs?page=2&location=Pune', 'https://a.in/jobs?page=2&location=Pune'],
    ['https://a.in/j?api_key=abc123&page=2', 'https://a.in/j?api_key=***&page=2'],
    [
      'https://a.in/j?access_token=x&Signature=y&q=z',
      'https://a.in/j?access_token=***&Signature=***&q=z',
    ],
    ['https://a.in/j?app_id=1&app_key=2', 'https://a.in/j?app_id=***&app_key=***'],
    [
      'https://b.s3.amazonaws.com/f?X-Amz-Signature=q&X-Amz-Date=1',
      'https://b.s3.amazonaws.com/f?X-Amz-Signature=***&X-Amz-Date=1',
    ],
  ])('%s', (url, kept) => expect(loggedUrl(url)).toBe(kept));

  it("never holds the source's own key, wherever it stands", () => {
    expect(loggedUrl('https://jooble.org/api/s3cr3t-key/search', ['s3cr3t-key'])).toBe(
      'https://jooble.org/api/***/search'
    );
    expect(loggedUrl('https://a.in/j?u=a%2Fb%3Dcd', ['a/b=cd'])).toBe('https://a.in/j?u=***');
  });

  it('is cut when it is endless', () => {
    expect(loggedUrl(`https://a.in/${'x'.repeat(5_000)}`)).toHaveLength(2_001);
  });
});

describe('storing', () => {
  it('puts every line in the private bucket, a file a UTC day, and nothing stays behind', async () => {
    ask('https://a.in/1', new Date('2026-12-26T23:59:59Z'));
    ask('https://a.in/2', new Date('2026-12-27T00:00:01Z'), { status: 404 });
    ask('https://a.in/3', new Date('2026-12-27T00:00:02Z'), { status: 0, error: 'ECONNREFUSED' });
    expect(await shipRequestLog()).toBe(2);
    expect(parts().map((key) => key.split('/').slice(0, 3).join('/'))).toEqual([
      'crawler-log/parts/2026-12-26',
      'crawler-log/parts/2026-12-27',
    ]);
    expect(lines(parts()[1]!)).toEqual([
      {
        at: '2026-12-27T00:00:01.000Z',
        method: 'GET',
        url: 'https://a.in/2',
        status: 404,
        bytes: 10,
        ms: 5,
        for: 'board',
        source: 'lever',
        run: 'run-1',
      },
      expect.objectContaining({ url: 'https://a.in/3', status: 0, error: 'ECONNREFUSED' }),
    ]);
    expect(waiting()).toEqual([]);
    expect(requestLogWaitSeconds()).toBe(0);
  });

  it('keeps on disk what can’t be stored, says how long it waits, and stores it later', async () => {
    storage.up = false;
    ask('https://a.in/1');
    expect(await shipRequestLog()).toBe(0);
    ask('https://a.in/2');
    expect(await shipRequestLog()).toBe(0);
    expect(waiting().length).toBeGreaterThan(0);
    expect(requestLogWaitSeconds(Date.now() + 7_200_000)).toBeGreaterThan(7_100);
    expect(requestLogFits()).toBe(true);

    storage.up = true;
    await shipRequestLog();
    expect(waiting()).toEqual([]);
    expect(requestLogWaitSeconds(Date.now() + 7_200_000)).toBe(0);
    expect(parts().flatMap(urls).sort()).toEqual(['https://a.in/1', 'https://a.in/2']);
  });

  it('stores what a container that was restarted left behind, and all of it on shutdown', async () => {
    fs.mkdirSync(folder(), { recursive: true });
    fs.writeFileSync(
      path.join(folder(), '2026-12-26T10-00-00-000Z-0a1b2c3d.ndjson'),
      '{"at":"2026-12-26T10:00:00.000Z","url":"https://left.in/"}\n'
    );
    ask('https://a.in/1');
    await closeRequestLog();
    expect(parts().flatMap(urls).sort()).toEqual(['https://a.in/1', 'https://left.in/']);
    expect(waiting()).toEqual([]);
  });

  it('has no more room once 20,000 lines wait: requests stop rather than go unrecorded', async () => {
    for (let i = 0; i < 20_000; i++) ask(`https://a.in/${i}`);
    expect(requestLogFits()).toBe(false);
    await shipRequestLog();
    expect(requestLogFits()).toBe(true);
    expect(parts().reduce((n, key) => n + lines(key).length, 0)).toBe(20_000);
  });
});

describe('the nightly bundle', () => {
  const at = (time: string) => new Date(`2026-12-${time}Z`);
  const NIGHT = new Date('2026-12-28T01:10:00Z');
  const DAY_27 = 'crawler-log/2026/2026-12-27.ndjson.gz';

  it('makes each finished day one file, leaves today’s parts, and takes in a late one', async () => {
    ask('https://a.in/1', at('27T10:00:00'));
    await shipRequestLog();
    ask('https://a.in/2', at('27T11:00:00'));
    await shipRequestLog();
    ask('https://a.in/today', at('28T00:30:00'));
    await shipRequestLog();
    expect(await bundleRequestLog(NIGHT)).toEqual({ days: 1, parts: 2, deleted: 0 });
    expect(urls(DAY_27).sort()).toEqual(['https://a.in/1', 'https://a.in/2']);
    expect(parts()).toHaveLength(1);

    // Stored late: a pod that couldn't reach the bucket for a while
    ask('https://a.in/late', at('27T23:00:00'));
    await shipRequestLog();
    await bundleRequestLog(NIGHT);
    expect(urls(DAY_27).sort()).toEqual(['https://a.in/1', 'https://a.in/2', 'https://a.in/late']);
  });

  it('holds no line twice when a night ended between the file and its parts', async () => {
    ask('https://a.in/1', at('27T10:00:00'));
    await shipRequestLog();
    const [part] = parts();
    const kept = stored.get(part!)!;
    await bundleRequestLog(NIGHT);
    // The part was still there, and another came
    stored.set(part!, kept);
    ask('https://a.in/2', at('27T12:00:00'));
    await shipRequestLog();
    await bundleRequestLog(NIGHT);
    expect(urls(DAY_27).sort()).toEqual(['https://a.in/1', 'https://a.in/2']);
    expect(parts()).toEqual([]);
  });

  it('deletes days past 180, and no other', async () => {
    const day = (key: string) => stored.set(`crawler-log/${key}.ndjson.gz`, zlib.gzipSync('{}\n'));
    day('2026/2026-06-30');
    day('2026/2026-07-01');
    day('2026/2026-12-20');
    stored.set('ingest/exports/x.csv', Buffer.from('x'));
    expect(await bundleRequestLog(NIGHT)).toMatchObject({ deleted: 1 });
    expect([...stored.keys()].sort()).toEqual([
      'crawler-log/2026/2026-07-01.ndjson.gz',
      'crawler-log/2026/2026-12-20.ndjson.gz',
      'ingest/exports/x.csv',
    ]);
  });
});

describe('answering a complaint', () => {
  beforeEach(async () => {
    ask('https://www.acme.in/careers', new Date('2026-12-26T10:00:00Z'));
    ask('https://notacme.in/careers', new Date('2026-12-26T10:00:01Z'));
    await shipRequestLog();
    await bundleRequestLog(NOON);
    ask('https://jobs.acme.in/1', new Date('2026-12-27T09:00:00Z'), { status: 404 });
    ask('https://jobs.acme.in/2', new Date('2026-12-27T11:00:00Z'), {
      status: 0,
      error: 'ETIMEDOUT',
    });
    ask('https://b.in/?from=acme.in', new Date('2026-12-27T11:00:00Z'));
    await shipRequestLog();
  });

  it('finds what was asked of a site and its other hosts, on whole days and today', async () => {
    const found = await findRequests({
      site: 'https://ACME.in/',
      from: new Date('2026-12-26T00:00:00Z'),
      to: NOON,
    });
    expect(found.lines.map((line) => line.url)).toEqual([
      'https://www.acme.in/careers',
      'https://jobs.acme.in/1',
      'https://jobs.acme.in/2',
    ]);
    expect(found).toMatchObject({
      total: 3,
      more: false,
      byStatus: { '200': 1, '404': 1, ETIMEDOUT: 1 },
    });
  });

  it('keeps to the times asked for, and counts what it doesn’t show', async () => {
    const from = new Date('2026-12-27T08:00:00Z');
    expect(
      (await findRequests({ site: 'acme.in', from, to: new Date('2026-12-27T10:00:00Z') })).total
    ).toBe(1);
    const all = await findRequests({ from: new Date('2026-12-26T00:00:00Z'), to: NOON, limit: 2 });
    expect(all).toMatchObject({ total: 5, more: true });
    expect(all.lines).toHaveLength(2);
  });
});
