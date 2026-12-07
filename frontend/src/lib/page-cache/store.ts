/**
 * The page cache's memory: one per server process, least recently used first
 * out, capped in bytes. Bodies are Buffers, outside the JavaScript heap, so the
 * cap counts against the pod's memory limit (4 Gi), not the 2 GB heap.
 *
 * The store and its counters live on globalThis: Next.js may evaluate the proxy
 * module more than once, and /api/metrics reads the counters from another
 * bundle (lib/server-metrics.ts).
 */
import type { PreparedBody } from './nonce';

export interface StoredPage extends PreparedBody {
  status: number;
  /** Response headers to replay (the per-visitor ones are rebuilt). */
  headers: [string, string][];
  storedAt: number;
  expiresAt: number;
}

export type PageCacheEvent =
  | 'hit'
  | 'miss'
  | 'bypass'
  | 'store'
  | 'not_stored'
  | 'fill_error'
  | 'evict'
  | 'expired'
  | 'too_large';

export interface PageCacheStats {
  events: Record<PageCacheEvent, number>;
  bytes: number;
  entries: number;
}

class PageStore {
  private readonly pages = new Map<string, StoredPage>();
  private readonly fills = new Map<string, Promise<StoredPage | null>>();
  private bytes = 0;

  constructor(
    public maxBytes: number,
    public maxEntryBytes: number,
    readonly stats: PageCacheStats,
  ) {}

  get(key: string, now = Date.now()): StoredPage | undefined {
    const page = this.pages.get(key);
    if (!page) return undefined;
    if (page.expiresAt <= now) {
      this.drop(key, page);
      this.stats.events.expired += 1;
      return undefined;
    }
    // Most recently used goes to the end.
    this.pages.delete(key);
    this.pages.set(key, page);
    return page;
  }

  set(key: string, page: StoredPage): boolean {
    const size = page.body.length;
    if (size > this.maxEntryBytes || size > this.maxBytes) {
      this.stats.events.too_large += 1;
      return false;
    }
    const old = this.pages.get(key);
    if (old) this.drop(key, old);
    while (this.bytes + size > this.maxBytes && this.pages.size) {
      const [oldestKey, oldest] = this.pages.entries().next().value as [string, StoredPage];
      this.drop(oldestKey, oldest);
      this.stats.events.evict += 1;
    }
    this.pages.set(key, page);
    this.bytes += size;
    this.sync();
    return true;
  }

  /** One fill per key at a time: concurrent misses share it. */
  fill(key: string, run: () => Promise<StoredPage | null>): Promise<StoredPage | null> {
    const pending = this.fills.get(key);
    if (pending) return pending;
    const p = run().finally(() => this.fills.delete(key));
    this.fills.set(key, p);
    return p;
  }

  clear(): void {
    this.pages.clear();
    this.fills.clear();
    this.bytes = 0;
    this.sync();
  }

  private drop(key: string, page: StoredPage): void {
    this.pages.delete(key);
    this.bytes -= page.body.length;
    this.sync();
  }

  private sync(): void {
    this.stats.bytes = this.bytes;
    this.stats.entries = this.pages.size;
  }
}

function emptyStats(): PageCacheStats {
  return {
    events: {
      hit: 0,
      miss: 0,
      bypass: 0,
      store: 0,
      not_stored: 0,
      fill_error: 0,
      evict: 0,
      expired: 0,
      too_large: 0,
    },
    bytes: 0,
    entries: 0,
  };
}

const scope = globalThis as typeof globalThis & {
  __hireAddaPageCacheStats?: PageCacheStats;
  __hireAddaPageStore?: PageStore;
};

/** The process's counters (read by /api/metrics even while the cache is off). */
export function pageCacheStats(): PageCacheStats {
  if (!scope.__hireAddaPageCacheStats) scope.__hireAddaPageCacheStats = emptyStats();
  return scope.__hireAddaPageCacheStats;
}

export function pageStore(maxBytes: number, maxEntryBytes: number): PageStore {
  if (!scope.__hireAddaPageStore) {
    scope.__hireAddaPageStore = new PageStore(maxBytes, maxEntryBytes, pageCacheStats());
  } else {
    // The limits can change between requests (environment); new values apply
    // from the next insert.
    scope.__hireAddaPageStore.maxBytes = maxBytes;
    scope.__hireAddaPageStore.maxEntryBytes = maxEntryBytes;
  }
  return scope.__hireAddaPageStore;
}

export type { PageStore };
