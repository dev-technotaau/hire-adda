/**
 * Downloading a whole feed to disk: uncompressed, the bytes must match
 * Content-Length; compressed (the Workable feed, 5 Nov 2026), Content-Length
 * counts the compressed bytes, so only the file's closing tag says it is whole.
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
jest.mock('../robots', () => ({
  checkRobots: async () => ({ ok: true }),
  robotsSitemaps: async () => [],
}));
jest.mock('../safe-host', () => ({ unsafeUrlReason: async () => null }));
jest.mock('../../metrics', () => ({ ingestHttpRequests: { inc: jest.fn() } }));

import { IngestHttpClient } from '../client';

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
