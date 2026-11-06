/**
 * The hourly sitemap self-refresh (lib/sitemap-refresh.ts, 5 Nov 2026): it
 * runs at :20 UTC, asks for every file one at a time, and waits for a file
 * served from its old copy until the new copy is the one served. Every run
 * ends and none stops the next (6 Nov 2026: each pod's first run waited
 * forever on its second file, and no run followed).
 */
jest.mock('@/lib/sitemap-shards', () => ({ getShardIds: jest.fn(async () => [0, 2]) }));

import {
  createRefresher,
  nextRefreshAt,
  refreshSitemaps,
  scheduleHourly,
  type AskServer,
} from '../sitemap-refresh';

type CacheState = 'HIT' | 'MISS' | 'STALE' | 500 | 'NO ANSWER';

/** Each path's answers, in order; the last one repeats. */
function serve(byPath: Record<string, CacheState[]>) {
  const seen: string[] = [];
  const ask: AskServer = async (url) => {
    const path = new URL(url).pathname;
    seen.push(path);
    const states = byPath[path] ?? ['HIT'];
    const state = states.length > 1 ? states.shift()! : states[0];
    if (state === 'NO ANSWER') return new Promise<never>(() => undefined);
    if (state === 500) throw new Error('answered 500');
    return state;
  };
  return { seen, ask };
}

const base = 'http://127.0.0.1:3000';
const never = () => new Promise<never>(() => undefined);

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
    const { seen, ask } = serve({
      '/sitemap/0.xml': ['HIT'],
      '/sitemap/2.xml': ['STALE', 'STALE', 'HIT'],
      '/sitemap-news.xml': ['MISS'],
    });
    const run = refreshSitemaps({ base, ask });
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
    const { ask } = serve({
      '/sitemap/0.xml': [500],
      '/sitemap/2.xml': ['HIT'],
      '/sitemap-news.xml': ['HIT'],
    });
    await expect(refreshSitemaps({ base, ask })).resolves.toEqual({
      files: 3,
      rendered: 0,
      fresh: 2,
      failed: 1,
    });
  });

  it('ends the run at a file that gets no answer, and names it', async () => {
    jest.useFakeTimers();
    const { seen, ask } = serve({ '/sitemap/2.xml': ['NO ANSWER'] });
    const run = refreshSitemaps({ base, ask });
    await jest.advanceTimersByTimeAsync(61_000);
    await expect(run).resolves.toEqual({
      files: 3,
      rendered: 0,
      fresh: 1,
      failed: 1,
      stoppedAt: '/sitemap/2.xml',
    });
    expect(seen).toEqual(['/sitemap/0.xml', '/sitemap/2.xml']);
    expect(console.warn).toHaveBeenCalledWith(
      '[sitemap-refresh] /sitemap/2.xml:',
      'the file: no answer in 60 s',
    );
  });
});

describe('scheduleHourly', () => {
  it('sets the next run before one starts, so a run that never ends stops nothing', async () => {
    jest.useFakeTimers({ now: Date.parse('2026-11-06T12:05:00.000Z') });
    const task = jest.fn(never);
    scheduleHourly(task, Date.now());
    await jest.advanceTimersByTimeAsync(14 * 60_000); // 12:19 UTC
    expect(task).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(60_000); // 12:20
    expect(task).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(60 * 60_000); // 13:20
    expect(task).toHaveBeenCalledTimes(2);
  });
});

describe('createRefresher', () => {
  it('reports a run still going and skips, and replaces one gone for hours', async () => {
    jest.useFakeTimers({ now: Date.parse('2026-11-06T12:20:00.000Z') });
    let step: (s: string) => void = () => undefined;
    const refresh = jest.fn(({ onStep }: { onStep: (s: string) => void }) => {
      step = onStep;
      return never();
    });
    const tick = createRefresher(refresh);
    void tick();
    step('/sitemap/1.xml');

    await jest.advanceTimersByTimeAsync(60 * 60_000);
    await tick();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(console.warn).toHaveBeenCalledWith(
      '[sitemap-refresh] skipped: the run started 2026-11-06T12:20:00.000Z is still on /sitemap/1.xml',
    );

    await jest.advanceTimersByTimeAsync(3 * 60 * 60_000);
    void tick();
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining('never ended (last on /sitemap/1.xml); starting another'),
    );
  });
});
