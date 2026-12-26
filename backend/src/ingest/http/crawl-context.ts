import { AsyncLocalStorage } from 'async_hooks';

/**
 * What a request is for (26 Dec 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Whoever starts work that reaches other sites says what it is for, once
 * (`crawlAs`), and every request made inside carries it: the engine's client
 * reads it to know which limits count it, whether a stopped engine holds it
 * back, and what the request log says. A request nobody named is ordinary
 * scheduled work: the strictest rules.
 */

export type CrawlPurpose =
  /** A source's or board's run */
  | 'board'
  /** Website checks, name probes, lookups of an employer's website */
  | 'discovery'
  /** Is a listed job still open? */
  | 'link-check'
  /** The government notice pages */
  | 'government'
  /** An employer's logo and website */
  | 'logo'
  /** A rejected job's own page, read again */
  | 'recheck'
  /** "Connect your ATS": does the employer's website link to the board? */
  | 'connect'
  /** Test connection, a dry run, Check now, Fetch again */
  | 'test'
  /** A link's preview in the community feed */
  | 'preview'
  | 'other';

export interface CrawlContext {
  purpose: CrawlPurpose;
  /**
   * Someone at Hire Adda asked for exactly this and waits for it: it goes
   * whatever the engine's state (a dry run, Test connection, Check now). The
   * daily limits still count it.
   */
  person?: boolean;
  /** Work already begun is finished while the engine is PAUSED (a board's run); the rest stops */
  finishWhenPaused?: boolean;
  /** The source's key, for the request log */
  source?: string;
  runId?: string;
  /** Credentials a source sends in its address: never written to the log */
  secrets?: string[];
}

const storage = new AsyncLocalStorage<CrawlContext>();
const UNNAMED: CrawlContext = { purpose: 'other' };

/** What the request being made now is for. */
export function crawlContext(): CrawlContext {
  return storage.getStore() ?? UNNAMED;
}

/** Run `fn` with every request in it made for `context`. */
export function crawlAs<T>(context: CrawlContext, fn: () => Promise<T>): Promise<T> {
  return storage.run(context, fn);
}
