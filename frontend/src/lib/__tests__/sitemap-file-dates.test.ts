/** @jest-environment node */
/**
 * Each sitemap file's own date (10 Dec 2026): lib/sitemap-file-dates.ts keeps
 * a fingerprint of what each file lists with the moment that content first
 * appeared, app/sitemap.ts notes every render, and the index gives each file
 * that date (lib/sitemap-shards.ts getFileLastmods). Without Redis, or while it
 * can't answer, every file keeps its list's date and nothing fails. Since the
 * same day the static file's pages are dated by the release, not by each
 * pod's start, so its content is the same in every pod.
 */
jest.mock('next/navigation', () => ({ unstable_rethrow: jest.fn() }));
jest.mock('@/services/curated.service', () => ({
  fetchCuratedCounts: jest.fn(async () => ({ counts: {}, allCompanies: null })),
}));
// The production image has neither git nor the page sources: every static page
// falls back to the release's date
jest.mock('node:child_process', () => ({
  execSync: () => {
    throw new Error('no git in the image');
  },
}));
jest.mock('node:fs', () => ({
  ...jest.requireActual<typeof import('node:fs')>('node:fs'),
  statSync: () => {
    throw new Error('no src in the image');
  },
}));

/** The Redis the fake client talks to */
const mockRedis = {
  hashes: new Map<string, Map<string, string>>(),
  status: 'ready',
  failing: false,
  /** The client can't be made at all (an address it can't read) */
  unmakeable: false,
  /** Becomes ready this many ms after it's made, from `connecting` */
  readyAfterMs: null as number | null,
  clients: [] as Array<{ url: string; options: Record<string, unknown> }>,
  reads: 0,
};

jest.mock('ioredis', () => {
  const { EventEmitter } = jest.requireActual<typeof import('node:events')>('node:events');
  class FakeRedis extends EventEmitter {
    status: string;
    constructor(url: string, options: Record<string, unknown>) {
      super();
      if (mockRedis.unmakeable) throw new Error('Invalid URL');
      this.status = mockRedis.status;
      mockRedis.clients.push({ url, options });
      const after = mockRedis.readyAfterMs;
      if (after !== null) {
        this.status = 'connecting';
        const timer = setTimeout(() => {
          this.status = 'ready';
          this.emit('ready');
        }, after);
        timer.unref?.();
      }
    }
    private hash(key: string) {
      if (mockRedis.failing) throw new Error('Connection is closed.');
      let hash = mockRedis.hashes.get(key);
      if (!hash) {
        hash = new Map();
        mockRedis.hashes.set(key, hash);
      }
      return hash;
    }
    async hget(key: string, field: string) {
      return this.hash(key).get(field) ?? null;
    }
    async hset(key: string, field: string, value: string) {
      this.hash(key).set(field, value);
      return 1;
    }
    async hmget(key: string, ...fields: string[]) {
      mockRedis.reads++;
      const hash = this.hash(key);
      return fields.map((field) => hash.get(field) ?? null);
    }
  }
  return { __esModule: true, default: FakeRedis };
});

const KEY = 'sitemap:file-changed:v1:hireadda.in';
const RELEASED = '2026-12-09T16:49:47.000Z';
const LIST_DATES = { jobs: '2026-11-29T21:55:00.688Z', jobLandings: '2026-12-10T05:07:30.288Z' };

const respond = (status: number, body?: unknown) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;
const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
  const url = new URL(String(input));
  if (url.pathname.endsWith('/public/sitemap-lastmod')) return respond(200, { data: LIST_DATES });
  return respond(404);
});

const env = process.env as Record<string, string | undefined>;
const saved = {
  CACHE_REDIS_URL: env.CACHE_REDIS_URL,
  NEXT_PUBLIC_APP_URL: env.NEXT_PUBLIC_APP_URL,
  NEXT_PUBLIC_SITE_LAST_MODIFIED: env.NEXT_PUBLIC_SITE_LAST_MODIFIED,
};

beforeEach(() => {
  jest.resetModules();
  jest.useRealTimers();
  mockRedis.hashes.clear();
  mockRedis.status = 'ready';
  mockRedis.failing = false;
  mockRedis.unmakeable = false;
  mockRedis.readyAfterMs = null;
  mockRedis.clients = [];
  mockRedis.reads = 0;
  fetchMock.mockClear();
  global.fetch = fetchMock as unknown as typeof fetch;
  delete env.NEXT_PHASE;
  env.CACHE_REDIS_URL = 'redis://redis:6379';
  env.NEXT_PUBLIC_APP_URL = 'https://hireadda.in';
  env.NEXT_PUBLIC_SITE_LAST_MODIFIED = RELEASED;
});

afterAll(() => {
  jest.useRealTimers();
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
});

const loadDates = () => import('@/lib/sitemap-file-dates');

describe('contentFingerprint', () => {
  it('is the same for the same content, and moves with any change to it', async () => {
    const { contentFingerprint } = await loadDates();
    const file = [{ url: 'https://hireadda.in/jobs/a', lastModified: new Date(RELEASED) }];
    const same = [{ url: 'https://hireadda.in/jobs/a', lastModified: new Date(RELEASED) }];
    expect(contentFingerprint(file)).toBe(contentFingerprint(same));
    expect(contentFingerprint(file)).toMatch(/^[0-9a-f]{32}$/);
    // A page's date, a page more, a page fewer: each is a change
    const later = [{ ...file[0], lastModified: new Date('2026-12-10T00:00:00.000Z') }];
    expect(contentFingerprint(later)).not.toBe(contentFingerprint(file));
    expect(contentFingerprint([...file, { url: 'https://hireadda.in/jobs/b' }])).not.toBe(
      contentFingerprint(file),
    );
    expect(contentFingerprint([])).not.toBe(contentFingerprint(file));
  });
});

describe('noteFileContent', () => {
  const now = (iso: string) => new Date(iso);

  it('starts a file at its list’s date, keeps it while the content stays, and moves it when it changes', async () => {
    const { noteFileContent } = await loadDates();
    const first = '2026-12-10T05:07:30.288Z';
    await expect(
      noteFileContent(3100, 'aaa', first, now('2026-12-10T06:20:00.000Z')),
    ).resolves.toBe(first);
    // The same content an hour later, and from another pod: unchanged
    await expect(
      noteFileContent(3100, 'aaa', 'ignored', now('2026-12-10T07:20:00.000Z')),
    ).resolves.toBe(first);
    // Different content: now
    await expect(
      noteFileContent(3100, 'bbb', 'ignored', now('2026-12-10T08:20:00.000Z')),
    ).resolves.toBe('2026-12-10T08:20:00.000Z');
    await expect(
      noteFileContent(3100, 'bbb', 'ignored', now('2026-12-10T09:20:00.000Z')),
    ).resolves.toBe('2026-12-10T08:20:00.000Z');
    expect(mockRedis.hashes.get(KEY)?.get('3100')).toBe('bbb 2026-12-10T08:20:00.000Z');
  });

  it('keeps one hash per site address, on the cache handler’s Redis, under its own name', async () => {
    const { noteFileContent } = await loadDates();
    await noteFileContent(0, 'aaa', RELEASED);
    expect([...mockRedis.hashes.keys()]).toEqual([KEY]);
    expect(mockRedis.clients).toEqual([
      expect.objectContaining({
        url: 'redis://redis:6379',
        options: expect.objectContaining({
          connectionName: 'sitemap-file-dates',
          enableOfflineQueue: false,
          commandTimeout: 1_000,
        }),
      }),
    ]);
  });

  it('keeps nothing without Redis, while a build runs, or while Redis is away, and never throws', async () => {
    delete env.CACHE_REDIS_URL;
    let dates = await loadDates();
    await expect(dates.noteFileContent(0, 'aaa', RELEASED)).resolves.toBeNull();
    await expect(dates.fileChangeDates([0])).resolves.toEqual(new Map());

    jest.resetModules();
    env.CACHE_REDIS_URL = 'redis://redis:6379';
    env.NEXT_PHASE = 'phase-production-build';
    dates = await loadDates();
    await expect(dates.noteFileContent(0, 'aaa', RELEASED)).resolves.toBeNull();
    delete env.NEXT_PHASE;
    expect(mockRedis.clients).toEqual([]);

    jest.resetModules();
    mockRedis.status = 'reconnecting';
    dates = await loadDates();
    await expect(dates.noteFileContent(0, 'aaa', RELEASED)).resolves.toBeNull();
    await expect(dates.fileChangeDates([0])).resolves.toEqual(new Map());

    jest.resetModules();
    mockRedis.status = 'ready';
    mockRedis.failing = true;
    dates = await loadDates();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(dates.noteFileContent(0, 'aaa', RELEASED)).resolves.toBeNull();
    await expect(dates.fileChangeDates([0])).resolves.toEqual(new Map());
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('the connection', () => {
  it('waits a moment for a first connection that is still opening', async () => {
    mockRedis.readyAfterMs = 50;
    const { noteFileContent } = await loadDates();
    await expect(noteFileContent(0, 'aaa', RELEASED)).resolves.toBe(RELEASED);
  });

  it('gives up on a first connection that takes too long, without failing', async () => {
    mockRedis.readyAfterMs = 5_000;
    const { noteFileContent } = await loadDates();
    const started = Date.now();
    await expect(noteFileContent(0, 'aaa', RELEASED)).resolves.toBeNull();
    expect(Date.now() - started).toBeLessThan(1_500);
    expect(mockRedis.hashes.size).toBe(0);
  });

  it('keeps nothing when the client can’t be made, and the index keeps its lists’ dates', async () => {
    mockRedis.unmakeable = true;
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { fileChangeDates, noteFileContent } = await loadDates();
    await expect(noteFileContent(0, 'aaa', RELEASED)).resolves.toBeNull();
    await expect(fileChangeDates([0, 2])).resolves.toEqual(new Map());
    const { getFileLastmods } = await import('@/lib/sitemap-shards');
    await expect(getFileLastmods([0, 2])).resolves.toEqual({ 0: RELEASED, 2: LIST_DATES.jobs });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('fileChangeDates', () => {
  it('gives the noted files their dates, leaves the rest out, and reads in batches', async () => {
    const { fileChangeDates, noteFileContent } = await loadDates();
    await noteFileContent(2, 'aaa', LIST_DATES.jobs);
    await noteFileContent(3100, 'bbb', LIST_DATES.jobLandings);
    mockRedis.hashes.get(KEY)?.set('3101', 'not a date');
    const dates = await fileChangeDates([2, 3100, 3101, 3102]);
    expect(dates).toEqual(
      new Map([
        [2, LIST_DATES.jobs],
        [3100, LIST_DATES.jobLandings],
      ]),
    );
    mockRedis.reads = 0;
    await fileChangeDates(Array.from({ length: 2_500 }, (_, i) => 10_000 + i));
    expect(mockRedis.reads).toBe(3);
  });
});

describe('the index’s dates (lib/sitemap-shards.ts)', () => {
  it('gives a noted file its own date, and any other its list’s', async () => {
    const { noteFileContent } = await loadDates();
    await noteFileContent(3101, 'ccc', '2026-12-01T00:00:00.000Z');
    const { getFileLastmods } = await import('@/lib/sitemap-shards');
    await expect(getFileLastmods([0, 2, 3100, 3101])).resolves.toEqual({
      0: RELEASED,
      2: LIST_DATES.jobs,
      3100: LIST_DATES.jobLandings,
      3101: '2026-12-01T00:00:00.000Z',
    });
  });

  it('notes a file at its list’s date first, and holds a file up no longer than a moment', async () => {
    const { noteSitemapFile } = await import('@/lib/sitemap-shards');
    await noteSitemapFile(3100, [{ url: 'https://hireadda.in/jobs/a' }]);
    expect(mockRedis.hashes.get(KEY)?.get('3100')).toMatch(
      /^[0-9a-f]{32} 2026-12-10T05:07:30.288Z$/,
    );
    // Redis away: nothing kept, nothing thrown
    mockRedis.failing = true;
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(noteSitemapFile(3101, [])).resolves.toBeUndefined();
    warn.mockRestore();
  });
});

describe('a sitemap file’s render (app/sitemap.ts)', () => {
  /** Renders the static file as a pod started at `startedAt` would */
  async function renderStatic(startedAt: string) {
    jest.resetModules();
    jest.useFakeTimers({
      doNotFake: [
        'setTimeout',
        'clearTimeout',
        'setInterval',
        'clearInterval',
        'setImmediate',
        'clearImmediate',
        'nextTick',
        'queueMicrotask',
        'hrtime',
        'performance',
      ],
    });
    jest.setSystemTime(new Date(startedAt));
    const { default: sitemap } = await import('@/app/sitemap');
    const entries = await sitemap({ id: 0 });
    jest.useRealTimers();
    return entries;
  }

  it('dates the static pages by the release, so two pods render the same file', async () => {
    const first = await renderStatic('2026-12-09T16:53:00.000Z');
    const second = await renderStatic('2026-12-10T02:10:00.000Z');
    expect(first.length).toBeGreaterThan(30);
    for (const entry of first) expect(entry.lastModified).toEqual(new Date(RELEASED));
    expect(second).toEqual(first);
  });

  it('notes what it rendered, and keeps the date while the file stays the same', async () => {
    await renderStatic('2026-12-09T16:53:00.000Z');
    const noted = mockRedis.hashes.get(KEY)?.get('0');
    // First noted at the date the index gave it before: the release
    expect(noted).toMatch(new RegExp(`^[0-9a-f]{32} ${RELEASED}$`));
    await renderStatic('2026-12-10T02:10:00.000Z');
    expect(mockRedis.hashes.get(KEY)?.get('0')).toBe(noted);
  });
});
