/**
 * Downloading a whole feed to disk: uncompressed, the bytes must match
 * Content-Length; compressed (the Workable feed, 5 Nov 2026), Content-Length
 * counts the compressed bytes, so only the file's closing tag says it is whole.
 * A redirect is followed one hop at a time, each checked as a request's is, and
 * the source's own headers stay with its own host.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';

jest.mock('../identity', () => ({ BOT_FROM: 'bot@example.com', BOT_USER_AGENT: 'TestBot/1.0' }));
jest.mock('../pacing', () => ({
  bucketFor: () => ({ key: 'test', intervalMs: 0 }),
  getCooldown: async () => null,
  reserveSlot: async () => 0,
  setCooldown: async () => undefined,
  sleep: async () => undefined,
}));
jest.mock('../circuit', () => ({
  circuitAllows: async () => ({ allowed: true }),
  recordOutcome: async () => undefined,
  tripCircuit: async () => undefined,
}));
const refusedByRobots = new Set<string>();
jest.mock('../robots', () => ({
  checkRobots: async (url: string) =>
    refusedByRobots.has(url)
      ? { ok: false, outcome: 'robots_disallowed', reason: 'robots.txt says no' }
      : { ok: true },
  robotsSitemaps: async () => [],
}));
jest.mock('../safe-host', () => ({ urlShapeReason: () => null, hostVerdict: async () => ({}) }));
jest.mock('../../metrics', () => ({ ingestHttpRequests: { inc: jest.fn() } }));
jest.mock('../../../utils/egress-proxy', () => ({
  egressState: () => ({ mode: 'direct' }),
  egressFetch: (url: string, init: RequestInit) => fetch(url, init),
}));
const asked: string[] = [];
/** The engine's answer when a download asks to go on; and what cuts it off meanwhile */
const engine = { held: null as Error | null, cut: null as ((reason: Error) => void) | null };
jest.mock('../guard', () => ({
  mayAsk: async (host: string) => {
    if (engine.held) throw engine.held;
    asked.push(host);
  },
  stillMayAsk: async () => undefined,
  noteAnswer: async () => undefined,
  whileAllowed: (controller: AbortController) => {
    engine.cut = (reason) => controller.abort(reason);
    return () => undefined;
  },
  cutOffBy: (controller: AbortController) =>
    controller.signal.aborted && (controller.signal.reason as Error)?.name === 'CrawlHeldError'
      ? controller.signal.reason
      : null,
}));
const logged: Array<{ url: string; status: number; bytes: number; error?: string }> = [];
jest.mock('../request-log', () => ({
  logRequest: (line: { url: string; status: number; bytes: number; error?: string }) => {
    logged.push({ url: line.url, status: line.status, bytes: line.bytes, error: line.error });
  },
}));

import { IngestHttpClient } from '../client';
import { CrawlHeldError } from '../held';

const FEED = '<source>\n<job><title>Data Analyst</title></job>\n</source>\n';
const closes = (tail: string) => tail.includes('</source>');

let dir: string;
let fetchMock: jest.SpyInstance;

/** What fetch hands back: the body already decoded, the headers as the server sent them. */
function answer(body: string, headers: Record<string, string>) {
  fetchMock.mockResolvedValueOnce(new Response(body, { status: 200, headers }));
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'download-test-'));
  fetchMock = jest.spyOn(global, 'fetch');
  asked.length = 0;
  logged.length = 0;
  refusedByRobots.clear();
  engine.held = null;
});

afterEach(() => {
  fetchMock.mockRestore();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('IngestHttpClient.download', () => {
  it('asks for the file as it is unless told otherwise, and checks its length', async () => {
    answer(FEED, { 'content-length': String(Buffer.byteLength(FEED) + 10) });
    const file = path.join(dir, 'feed.xml');
    const dl = await new IngestHttpClient().download('https://feeds.example.com/feed.xml', file, {
      complete: closes,
    });
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect((init.headers as Record<string, string>)['Accept-Encoding']).toBe('identity');
    expect(dl.outcome).toBe('network_error');
    expect(dl.error).toMatch(/^incomplete: \d+ of \d+ bytes$/);
  });

  it('takes a compressed file by its closing tag, not by Content-Length', async () => {
    answer(FEED, { 'content-encoding': 'gzip', 'content-length': '20' });
    const file = path.join(dir, 'feed.xml');
    const dl = await new IngestHttpClient().download('https://feeds.example.com/feed.xml', file, {
      compressed: true,
      complete: closes,
    });
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect((init.headers as Record<string, string>)['Accept-Encoding']).toBe('gzip, br');
    expect(dl).toMatchObject({ outcome: 'ok', encoding: 'gzip', bytes: Buffer.byteLength(FEED) });
    expect(dl.expectedBytes).toBeUndefined();
    expect(fs.readFileSync(file, 'utf8')).toBe(FEED);
  });

  it('calls a compressed file that stops early incomplete', async () => {
    answer(FEED.slice(0, 30), { 'content-encoding': 'br' });
    const dl = await new IngestHttpClient().download(
      'https://feeds.example.com/feed.xml',
      path.join(dir, 'feed.xml'),
      { compressed: true, complete: closes }
    );
    expect(dl.outcome).toBe('network_error');
    expect(dl.error).toBe('incomplete: the file ends before its closing tag (sent br)');
  });

  it('still checks the length when a server sends the file as it is anyway', async () => {
    answer(FEED, { 'content-length': String(Buffer.byteLength(FEED)) });
    const dl = await new IngestHttpClient().download(
      'https://feeds.example.com/feed.xml',
      path.join(dir, 'feed.xml'),
      { compressed: true, complete: closes }
    );
    expect(dl).toMatchObject({
      outcome: 'ok',
      encoding: null,
      expectedBytes: Buffer.byteLength(FEED),
    });
  });
});

describe('IngestHttpClient.download: redirects, stops and the log', () => {
  const START = 'https://feeds.example.com/feed.xml';
  const STORE = 'https://cdn.example.net/files/feed.xml';
  const goesTo = (location: string) =>
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 302, headers: { location } }));
  const download = (options = {}) =>
    new IngestHttpClient().download(START, path.join(dir, 'feed.xml'), {
      complete: closes,
      ...options,
    });

  it('follows a redirect as a request of its own, and keeps the source’s key at home', async () => {
    goesTo(STORE);
    answer(FEED, {});
    const dl = await download({ headers: { Authorization: 'Bearer secret' } });
    expect(dl.outcome).toBe('ok');
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([START, STORE]);
    // Each host is asked about first: its limits, its robots.txt
    expect(asked).toEqual(['feeds.example.com', 'cdn.example.net']);
    const [first, second] = fetchMock.mock.calls.map(([, init]) => init as RequestInit);
    expect(first).toMatchObject({ redirect: 'manual' });
    expect((first!.headers as Record<string, string>).Authorization).toBe('Bearer secret');
    expect((second!.headers as Record<string, string>).Authorization).toBeUndefined();
    expect(logged).toEqual([
      { url: START, status: 302, bytes: 0, error: undefined },
      { url: STORE, status: 200, bytes: Buffer.byteLength(FEED), error: undefined },
    ]);
  });

  it('stops at a redirect that host’s robots.txt refuses, and at a long chain', async () => {
    goesTo(STORE);
    refusedByRobots.add(STORE);
    expect((await download()).outcome).toBe('robots_disallowed');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    refusedByRobots.clear();
    for (let i = 0; i < 6; i++) goesTo(`${STORE}?hop=${i}`);
    expect(await download()).toMatchObject({ outcome: 'http_error', error: 'redirected too far' });
    expect(fetchMock).toHaveBeenCalledTimes(7);
  });

  it('asks nothing while the engine holds it back', async () => {
    engine.held = new CrawlHeldError('stopped', 'The engine is stopped');
    await expect(download()).rejects.toBe(engine.held);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(logged).toEqual([]);
  });

  it('is cut off by a stop, and says so in the log: the site did nothing wrong', async () => {
    const stop = new CrawlHeldError('stopped', 'The engine is stopped');
    fetchMock.mockImplementationOnce(async (_url: string, init: RequestInit) => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(FEED.slice(0, 20)));
          init.signal!.addEventListener('abort', () => controller.error(init.signal!.reason));
        },
      });
      setTimeout(() => engine.cut!(stop), 20);
      return new Response(body, { status: 200 });
    });
    await expect(download()).rejects.toBe(stop);
    expect(logged).toEqual([{ url: START, status: 200, bytes: 20, error: 'stopped' }]);
  });
});
