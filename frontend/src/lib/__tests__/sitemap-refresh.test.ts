/**
 * The hourly sitemap self-refresh (lib/sitemap-refresh.ts, 5 Nov 2026): it
 * runs at :20 UTC, asks for every file one at a time, and waits for a file
 * served from its old copy until the new copy is the one served.
 */
jest.mock('@/lib/sitemap-shards', () => ({ getShardIds: jest.fn(async () => [0, 2]) }));

import { nextRefreshAt, refreshSitemaps } from '../sitemap-refresh';

type CacheState = 'HIT' | 'MISS' | 'STALE' | 500;

const answer = (state: CacheState) =>
  ({
    ok: state !== 500,
    status: state === 500 ? 500 : 200,
    headers: { get: (name: string) => (name === 'x-nextjs-cache' && state !== 500 ? state : null) },
    body: { cancel: jest.fn(async () => undefined) },
  }) as unknown as Response;

/** Each path's answers, in order; the last one repeats. */
function serve(byPath: Record<string, CacheState[]>) {
  const seen: string[] = [];
  global.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input)).pathname;
    seen.push(path);
    const states = byPath[path] ?? ['HIT'];
    const state = states.length > 1 ? states.shift()! : states[0];
    return answer(state);
  }) as unknown as typeof fetch;
  return seen;
}

beforeEach(() => {
  jest.spyOn(console, 'info').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('nextRefreshAt', () => {
  const at = (iso: string) => new Date(nextRefreshAt(Date.parse(iso))).toISOString();

  it('runs at the next :20 UTC', () => {
    expect(at('2026-11-05T12:05:00.000Z')).toBe('2026-11-05T12:20:00.000Z');
    expect(at('2026-11-05T12:20:00.000Z')).toBe('2026-11-05T13:20:00.000Z');
    expect(at('2026-11-05T12:45:10.000Z')).toBe('2026-11-05T13:20:00.000Z');
    expect(at('2026-11-05T23:30:00.000Z')).toBe('2026-11-06T00:20:00.000Z');
  });
});

describe('refreshSitemaps', () => {
  it('asks for every file and waits for one served from its old copy', async () => {
    jest.useFakeTimers();
    const seen = serve({
      '/sitemap/0.xml': ['HIT'],
      '/sitemap/2.xml': ['STALE', 'STALE', 'HIT'],
      '/sitemap-news.xml': ['MISS'],
    });
    const run = refreshSitemaps('http://127.0.0.1:3000');
    await jest.advanceTimersByTimeAsync(20_000);
    await expect(run).resolves.toEqual({ files: 3, rendered: 2, fresh: 1, failed: 0 });
    // One at a time, in order, the stale one asked again until fresh.
    expect(seen).toEqual([
      '/sitemap/0.xml',
      '/sitemap/2.xml',
      '/sitemap/2.xml',
      '/sitemap/2.xml',
      '/sitemap-news.xml',
    ]);
  });

  it('carries on past a file that fails', async () => {
    serve({ '/sitemap/0.xml': [500], '/sitemap/2.xml': ['HIT'], '/sitemap-news.xml': ['HIT'] });
    await expect(refreshSitemaps('http://127.0.0.1:3000')).resolves.toEqual({
      files: 3,
      rendered: 0,
      fresh: 2,
      failed: 1,
    });
  });
});
