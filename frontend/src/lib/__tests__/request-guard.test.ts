/** @jest-environment node */
/**
 * request-guard.cjs, each pod's ceiling (12 Nov 2026), and the one request it
 * never holds to the per-address rate (10 Dec 2026): the pod's own hourly
 * sitemap refresh, straight to itself. On a new pod its renders came faster
 * than 3 a second, and 231 of 282 files got 429.
 *
 * The guard patches http.Server.prototype.emit when it loads. Each test loads
 * a fresh one with small numbers, and the prototype is put back after.
 */
jest.mock('@/lib/sitemap-shards', () => ({
  getShardIds: jest.fn(async () => Array.from({ length: 40 }, (_, id) => id)),
}));

import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { refreshSitemaps, SITEMAP_REFRESH_USER_AGENT } from '../sitemap-refresh';

/** What the guard reads of a request. */
interface GuardedRequest {
  url?: string;
  method?: string;
  headers: http.IncomingHttpHeaders;
  socket?: { remoteAddress?: string };
}

interface Guard {
  kindOf(req: GuardedRequest): 'file' | 'image' | 'api' | 'page';
  isProbe(req: GuardedRequest): boolean;
  isOwnSitemapRefresh(req: GuardedRequest): boolean;
  SITEMAP_REFRESH_USER_AGENT: string;
}

const hadOwnEmit = Object.prototype.hasOwnProperty.call(http.Server.prototype, 'emit');
const realEmit = http.Server.prototype.emit;

/** A fresh copy of the guard, installed on http.Server unless REQUEST_GUARD is 'off'. */
function loadGuard(env: Record<string, string>): Guard {
  Object.assign(process.env, env);
  let guard: Guard | undefined;
  try {
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- the guard is CommonJS, preloaded by node
      guard = require('../../../request-guard.cjs') as Guard;
    });
  } finally {
    for (const name of Object.keys(env)) delete process.env[name];
  }
  return guard!;
}

afterEach(() => {
  if (hadOwnEmit) http.Server.prototype.emit = realEmit;
  else delete (http.Server.prototype as { emit?: unknown }).emit;
  jest.restoreAllMocks();
});

const own = { 'user-agent': SITEMAP_REFRESH_USER_AGENT };

describe('isOwnSitemapRefresh', () => {
  let guard: Guard;
  beforeAll(() => {
    guard = loadGuard({ REQUEST_GUARD: 'off' });
  });

  const refresh = (
    headers: http.IncomingHttpHeaders = {},
    remoteAddress = '127.0.0.1',
  ): GuardedRequest => ({
    url: '/sitemap/3.xml',
    method: 'GET',
    headers: { ...own, ...headers },
    socket: { remoteAddress },
  });

  it.each<[string, GuardedRequest, boolean]>([
    ['the refresh, IPv4 loopback', refresh(), true],
    ['the refresh, IPv6 loopback', refresh({}, '::1'), true],
    ['the refresh, IPv4-mapped loopback', refresh({}, '::ffff:127.0.0.1'), true],
    ['its words from another pod', refresh({}, '10.42.0.17'), false],
    ['its words through the front door', refresh({ 'x-forwarded-for': '203.0.113.9' }), false],
    ['its words on a visitor’s behalf', refresh({ 'x-real-ip': '203.0.113.9' }), false],
    ['the page cache’s fills', refresh({ 'user-agent': 'hireadda-page-cache/1' }), false],
    ['no user agent', refresh({ 'user-agent': undefined }), false],
    ['a longer user agent', refresh({ 'user-agent': `${SITEMAP_REFRESH_USER_AGENT}/2` }), false],
    ['no address', { ...refresh(), socket: {} }, false],
    ['no socket', { ...refresh(), socket: undefined }, false],
  ])('%s → %s', (_, req, expected) => {
    expect(guard.isOwnSitemapRefresh(req)).toBe(expected);
  });

  it('names the refresh as sitemap-refresh.ts does', () => {
    expect(guard.SITEMAP_REFRESH_USER_AGENT).toBe(SITEMAP_REFRESH_USER_AGENT);
  });

  it('sitemap files are page renders, so the rate would apply', () => {
    expect(guard.kindOf(refresh())).toBe('page');
    expect(guard.kindOf({ ...refresh(), url: '/sitemap-news.xml' })).toBe('page');
  });
});

/** A server behind a fresh guard. `/hold` is answered only when the test lets it go. */
async function guardedServer(env: Record<string, string>) {
  loadGuard(env);
  const held: http.ServerResponse[] = [];
  const agents = new Set<string>();
  const server = http.createServer((req, res) => {
    agents.add(String(req.headers['user-agent']));
    if (req.url === '/hold') {
      held.push(res);
      return;
    }
    res.setHeader('x-nextjs-cache', 'HIT');
    res.end('<urlset/>');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    port,
    held,
    agents,
    async close() {
      for (const res of held.splice(0)) res.end();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

/** One request on its own connection, from 127.0.0.1: the status it got. */
function ask(port: number, path: string, headers: http.OutgoingHttpHeaders): Promise<number> {
  return new Promise((resolve, reject) => {
    http
      .get({ host: '127.0.0.1', port, path, agent: false, headers }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      })
      .on('error', reject);
  });
}

/** `count` requests one after another: their statuses. */
async function askInTurn(
  count: number,
  port: number,
  path: string,
  headers: http.OutgoingHttpHeaders,
): Promise<number[]> {
  const statuses: number[] = [];
  for (let i = 0; i < count; i++) statuses.push(await ask(port, path, headers));
  return statuses;
}

async function until(check: () => boolean, ms = 2_000): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error(`not so after ${ms} ms`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

describe('the guard, installed', () => {
  // 5 at once, and next to nothing back while a test runs
  const rate = { REQUEST_GUARD_BURST: '5', REQUEST_GUARD_RATE: '0.01' };

  it('lets the refresh past the per-address rate, and nothing else', async () => {
    const server = await guardedServer(rate);
    try {
      // The refresh: 20 files in a row, well past 5
      expect(await askInTurn(20, server.port, '/sitemap/0.xml', own)).toEqual(Array(20).fill(200));

      // Anything else from 127.0.0.1, here the page cache's fills, still has its 5
      expect(
        await askInTurn(6, server.port, '/jobs', { 'user-agent': 'hireadda-page-cache/1' }),
      ).toEqual([200, 200, 200, 200, 200, 429]);

      // The refresh goes on with 127.0.0.1's 5 spent
      expect(await ask(server.port, '/sitemap-news.xml', own)).toBe(200);

      // Its words through the front door are charged as usual (127.0.0.1: spent)
      expect(
        await ask(server.port, '/sitemap/1.xml', { ...own, 'x-forwarded-for': '198.51.100.7' }),
      ).toBe(429);

      // ...and on a visitor's behalf, to the visitor
      expect(
        await askInTurn(6, server.port, '/sitemap/2.xml', { ...own, 'x-real-ip': '203.0.113.9' }),
      ).toEqual([200, 200, 200, 200, 200, 429]);
    } finally {
      await server.close();
    }
  });

  it('still counts the refresh against the pod’s ceiling', async () => {
    const server = await guardedServer({ REQUEST_GUARD_PAGES: '2' });
    try {
      const first = ask(server.port, '/hold', own);
      const second = ask(server.port, '/hold', own);
      await until(() => server.held.length === 2);
      expect(await ask(server.port, '/sitemap/0.xml', own)).toBe(503);

      for (const res of server.held.splice(0)) res.end();
      await expect(Promise.all([first, second])).resolves.toEqual([200, 200]);
    } finally {
      await server.close();
    }
  });

  it('the real refresh gets every file from a guarded server', async () => {
    jest.spyOn(console, 'info').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const server = await guardedServer(rate);
    try {
      // 40 files and the news file, eight times the 5 one address may have
      await expect(refreshSitemaps({ base: `http://127.0.0.1:${server.port}` })).resolves.toEqual({
        files: 41,
        rendered: 0,
        fresh: 41,
        failed: 0,
      });
      expect([...server.agents]).toEqual([SITEMAP_REFRESH_USER_AGENT]);
      expect(console.warn).not.toHaveBeenCalled();
    } finally {
      await server.close();
    }
  });
});
