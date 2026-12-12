/**
 * Pages kept as Markdown (lib/agent/markdown-page.ts): one store per server
 * process, least recently used out first, capped in bytes. Bodies are
 * Buffers, outside the JavaScript heap (the frontend's heap was the scarce
 * part in Nov 2026), so the cap counts against the pod's memory, like the
 * page cache's (lib/page-cache/store.ts).
 *
 * The store and its counters live on globalThis: Next.js may load the proxy
 * module more than once, and /api/metrics reads the counters from another
 * bundle (lib/server-metrics.ts).
 */

export interface StoredMarkdown {
  body: Buffer;
  etag: string;
  tokens: number;
  expiresAt: number;
  /** The page's indexing rules as X-Robots-Tag says them (lib/agent/robots.ts), if any */
  robots?: string | null;
  /** Whether the page keeps search engines out */
  noindex?: boolean;
  /** The canonical address the page names, for the Link header */
  canonical?: string | null;
  /** The page's HTML, in bytes: the AI agents dashboard's token savings (lib/agent/traffic.ts) */
  htmlBytes?: number;
}

export type AgentMarkdownEvent =
  /** Answered from a kept copy */
  | 'hit'
  /** Rendered and converted */
  | 'miss'
  /** Answered 304: the agent's copy is current */
  | 'not_modified'
  | 'store'
  /** Rendered but not kept (not a 200, a search's page, too big) */
  | 'not_stored'
  /** Too many renders at once: the HTML page went out instead */
  | 'busy'
  /** The render failed, timed out or wasn't HTML: the HTML page went out instead */
  | 'fallback'
  | 'evict'
  | 'expired';

export interface AgentMarkdownStats {
  events: Record<AgentMarkdownEvent, number>;
  bytes: number;
  entries: number;
}

class MarkdownStore {
  private readonly pages = new Map<string, StoredMarkdown>();
  private readonly renders = new Map<string, Promise<unknown>>();
  private bytes = 0;
  /** Renders running now, in this process */
  running = 0;

  constructor(
    public maxBytes: number,
    public maxEntryBytes: number,
    readonly stats: AgentMarkdownStats,
  ) {}

  get(key: string, now = Date.now()): StoredMarkdown | undefined {
    const page = this.pages.get(key);
    if (!page) return undefined;
    if (page.expiresAt <= now) {
      this.drop(key, page);
      this.stats.events.expired += 1;
      return undefined;
    }
    this.pages.delete(key);
    this.pages.set(key, page);
    return page;
  }

  set(key: string, page: StoredMarkdown): boolean {
    const size = page.body.length;
    if (size > this.maxEntryBytes || size > this.maxBytes) return false;
    const old = this.pages.get(key);
    if (old) this.drop(key, old);
    while (this.bytes + size > this.maxBytes && this.pages.size > 0) {
      const [oldestKey, oldest] = this.pages.entries().next().value as [string, StoredMarkdown];
      this.drop(oldestKey, oldest);
      this.stats.events.evict += 1;
    }
    this.pages.set(key, page);
    this.bytes += size;
    this.sync();
    return true;
  }

  /** One render per key at a time: agents asking for the same page at once share it. */
  once<T>(key: string, run: () => Promise<T>): Promise<T> {
    const pending = this.renders.get(key);
    if (pending) return pending as Promise<T>;
    const p = run().finally(() => this.renders.delete(key));
    this.renders.set(key, p);
    return p;
  }

  clear(): void {
    this.pages.clear();
    this.renders.clear();
    this.bytes = 0;
    this.running = 0;
    this.sync();
  }

  private drop(key: string, page: StoredMarkdown): void {
    this.pages.delete(key);
    this.bytes -= page.body.length;
    this.sync();
  }

  private sync(): void {
    this.stats.bytes = this.bytes;
    this.stats.entries = this.pages.size;
  }
}

function emptyStats(): AgentMarkdownStats {
  return {
    events: {
      hit: 0,
      miss: 0,
      not_modified: 0,
      store: 0,
      not_stored: 0,
      busy: 0,
      fallback: 0,
      evict: 0,
      expired: 0,
    },
    bytes: 0,
    entries: 0,
  };
}

/** What the agent search (/.well-known/search) answered, since the process started */
export type AgentSearchEvent =
  | 'answered'
  | 'nothing_found'
  /** Some sources failed; the rest answered */
  | 'partial'
  | 'docs'
  | 'bad_request'
  | 'rate_limited'
  /** The API couldn't answer and nothing else could */
  | 'unavailable';

const scope = globalThis as typeof globalThis & {
  __hireAddaAgentMarkdownStats?: AgentMarkdownStats;
  __hireAddaAgentMarkdownStore?: MarkdownStore;
  __hireAddaAgentSearchEvents?: Record<AgentSearchEvent, number>;
};

/** The process's Markdown counters (read by /api/metrics) */
export function agentMarkdownStats(): AgentMarkdownStats {
  if (!scope.__hireAddaAgentMarkdownStats) scope.__hireAddaAgentMarkdownStats = emptyStats();
  return scope.__hireAddaAgentMarkdownStats;
}

export function markdownStore(maxBytes: number, maxEntryBytes: number): MarkdownStore {
  if (!scope.__hireAddaAgentMarkdownStore) {
    scope.__hireAddaAgentMarkdownStore = new MarkdownStore(
      maxBytes,
      maxEntryBytes,
      agentMarkdownStats(),
    );
  } else {
    scope.__hireAddaAgentMarkdownStore.maxBytes = maxBytes;
    scope.__hireAddaAgentMarkdownStore.maxEntryBytes = maxEntryBytes;
  }
  return scope.__hireAddaAgentMarkdownStore;
}

/** The process's search counters (read by /api/metrics) */
export function agentSearchEvents(): Record<AgentSearchEvent, number> {
  if (!scope.__hireAddaAgentSearchEvents) {
    scope.__hireAddaAgentSearchEvents = {
      answered: 0,
      nothing_found: 0,
      partial: 0,
      docs: 0,
      bad_request: 0,
      rate_limited: 0,
      unavailable: 0,
    };
  }
  return scope.__hireAddaAgentSearchEvents;
}

export type { MarkdownStore };
