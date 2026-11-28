/**
 * The pod's fetch cache is swept (cache-handler.cjs, 23 Nov 2026): Next.js
 * never removes a cached fetch, and crawlers left 479k files (7.4 GB) in each
 * pod after 3 days. Old entries go, then the oldest until the rest fit; any
 * other file in the folder stays. (It runs in the default jsdom environment:
 * src/test/setup.tsx mocks window, so a node environment can't load it.)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

jest.mock('next/dist/server/lib/incremental-cache/file-system-cache', () => ({
  __esModule: true,
  default: class {},
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports -- the handler is CommonJS
const { sweepFetchCache } = require('../../../cache-handler.cjs') as {
  sweepFetchCache: (
    dir: string,
    limits: { maxAgeMs: number; maxBytes: number; now?: number },
  ) => Promise<{ removed: number; kept: number; keptBytes: number }>;
};

const NOW = Date.UTC(2026, 10, 24, 12, 0, 0);
const MINUTE = 60_000;
let dir: string;

/** A cached fetch (named by a 64-hex key) of `bytes`, last written `minutesAgo` */
function entry(index: number, bytes: number, minutesAgo: number): string {
  const name = index.toString(16).padStart(64, '0');
  const file = path.join(dir, name);
  fs.writeFileSync(file, 'x'.repeat(bytes));
  const at = new Date(NOW - minutesAgo * MINUTE);
  fs.utimesSync(file, at, at);
  return name;
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fetch-cache-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

it('removes entries older than the limit and keeps the fresh ones', async () => {
  const old = entry(1, 100, 180);
  const fresh = entry(2, 100, 30);
  const result = await sweepFetchCache(dir, {
    maxAgeMs: 120 * MINUTE,
    maxBytes: 10_000,
    now: NOW,
  });
  expect(result).toEqual({ removed: 1, kept: 1, keptBytes: 100 });
  expect(fs.readdirSync(dir)).toEqual([fresh]);
  expect(fs.existsSync(path.join(dir, old))).toBe(false);
});

it('then removes the oldest until the rest fit', async () => {
  entry(1, 400, 50);
  entry(2, 400, 40);
  const newer = entry(3, 400, 20);
  const newest = entry(4, 400, 10);
  const result = await sweepFetchCache(dir, { maxAgeMs: 120 * MINUTE, maxBytes: 1000, now: NOW });
  expect(result).toEqual({ removed: 2, kept: 2, keptBytes: 800 });
  expect(fs.readdirSync(dir).sort()).toEqual([newer, newest].sort());
});

it('leaves anything that is not a cached fetch alone', async () => {
  fs.writeFileSync(path.join(dir, 'tags-manifest.json'), '{}');
  fs.writeFileSync(path.join(dir, 'partial.tmp'), 'x');
  const old = new Date(NOW - 1000 * MINUTE);
  fs.utimesSync(path.join(dir, 'tags-manifest.json'), old, old);
  fs.utimesSync(path.join(dir, 'partial.tmp'), old, old);
  const result = await sweepFetchCache(dir, { maxAgeMs: MINUTE, maxBytes: 1, now: NOW });
  expect(result.removed).toBe(0);
  expect(fs.readdirSync(dir).sort()).toEqual(['partial.tmp', 'tags-manifest.json']);
});

it('a pod with no fetch cache yet has nothing to do', async () => {
  const result = await sweepFetchCache(path.join(dir, 'missing'), {
    maxAgeMs: MINUTE,
    maxBytes: 1,
    now: NOW,
  });
  expect(result).toEqual({ removed: 0, kept: 0, keptBytes: 0 });
});
