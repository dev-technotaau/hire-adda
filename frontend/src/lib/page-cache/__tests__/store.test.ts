/** @jest-environment node */
import { pageCacheStats, pageStore, type StoredPage } from '../store';

function page(bytes: number, ttlMs = 60_000, now = Date.now()): StoredPage {
  return {
    body: Buffer.alloc(bytes, 'a'),
    offsets: [0],
    status: 200,
    headers: [],
    storedAt: now,
    expiresAt: now + ttlMs,
  };
}

describe('page store', () => {
  const store = pageStore(1000, 600);
  beforeEach(() => {
    store.maxBytes = 1000;
    store.maxEntryBytes = 600;
    store.clear();
    for (const k of Object.keys(pageCacheStats().events)) pageCacheStats().events[k as 'hit'] = 0;
  });

  it('keeps pages within the byte cap, dropping the least recently used', () => {
    store.set('a', page(400));
    store.set('b', page(400));
    store.get('a'); // a is now the most recent
    store.set('c', page(400));
    expect(store.get('b')).toBeUndefined();
    expect(store.get('a')).toBeDefined();
    expect(store.get('c')).toBeDefined();
    expect(pageCacheStats()).toMatchObject({ bytes: 800, entries: 2 });
    expect(pageCacheStats().events.evict).toBe(1);
  });

  it('refuses a page larger than one entry may be', () => {
    expect(store.set('big', page(700))).toBe(false);
    expect(pageCacheStats().events.too_large).toBe(1);
    expect(pageCacheStats().entries).toBe(0);
  });

  it('forgets expired pages', () => {
    const now = Date.now();
    store.set('old', page(100, 1000, now - 5000));
    expect(store.get('old', now)).toBeUndefined();
    expect(pageCacheStats().events.expired).toBe(1);
    expect(pageCacheStats().bytes).toBe(0);
  });

  it('replaces a page under the same key without double-counting', () => {
    store.set('k', page(300));
    store.set('k', page(200));
    expect(pageCacheStats()).toMatchObject({ bytes: 200, entries: 1 });
  });

  it('runs one fill per key at a time', async () => {
    let runs = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const run = async () => {
      runs += 1;
      await gate;
      return page(10);
    };
    const first = store.fill('x', run);
    const second = store.fill('x', run);
    release();
    const [a, b] = await Promise.all([first, second]);
    expect(runs).toBe(1);
    expect(a).toBe(b);
    // Once done, the next miss fills again.
    await store.fill('x', run);
    expect(runs).toBe(2);
  });

  it('a failed fill does not block the next one', async () => {
    await expect(store.fill('y', async () => Promise.reject(new Error('boom')))).rejects.toThrow(
      'boom',
    );
    await expect(store.fill('y', async () => page(5))).resolves.toMatchObject({ status: 200 });
  });
});
