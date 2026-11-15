import robotsParser from 'robots-parser';
import { redis } from '../../config/redis';
import { ROBOTS_TOKEN } from './identity';
import { TtlCache } from './ttl-cache';

/**
 * robots.txt, fetched once per host a day and shared through Redis (rule L1)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * RFC 9309: a 4xx robots.txt means no rules; a 5xx, 429 or unreachable one
 * means stay away (re-checked within the hour). Redirects are followed. The
 * HireAddaBot group applies, else `*`; Crawl-delay slows the host's pacing.
 * When the engine itself is holding the host back (its circuit is open, or
 * it is cooling down after a Retry-After) nothing is cached: the next request
 * asks again.
 */

const RULES_TTL_S = 24 * 60 * 60;
const UNREACHABLE_TTL_S = 60 * 60;
const PARSED_TTL_MS = 10 * 60_000;
/** Hosts kept parsed in memory; the rest are a Redis read away. */
const PARSED_MAX = 500;
/** A refusal's reason; the runner reads it in a board's last error (weekly re-checks). */
export const ROBOTS_DISALLOWED_REASON = 'robots.txt disallows HireAddaBot';

type StoredVerdict =
  | { kind: 'rules'; url: string; body: string }
  | { kind: 'allow-all' }
  | { kind: 'unreachable'; reason: string };

export type RobotsCheck =
  | { ok: true; crawlDelayMs?: number }
  | { ok: false; outcome: 'robots_disallowed' | 'robots_unreachable'; reason?: string };

/** What the client gives the robots cache to fetch robots.txt with. */
export type RobotsFetcher = (url: string) => Promise<{
  outcome: string;
  status: number;
  url: string;
  body: string;
  location?: string;
  error?: string;
}>;

/** Outcomes that say the engine held the request back, not what the host answered. */
const SELF_IMPOSED = new Set(['circuit_open', 'rate_limited', 'unsafe_host']);

/** What stays in memory: the parsed rules say all that the body of robots.txt did. */
interface ParsedRobots {
  robots: ReturnType<typeof robotsParser> | null;
  verdict: { kind: 'rules' } | Exclude<StoredVerdict, { kind: 'rules' }>;
}

const parsed = new TtlCache<ParsedRobots>(PARSED_TTL_MS, PARSED_MAX);
const inflight = new Map<string, Promise<{ verdict: StoredVerdict; cacheable: boolean }>>();

const cacheKey = (origin: string) => `ingest:robots:${origin}`;

async function loadVerdict(
  origin: string,
  fetcher: RobotsFetcher
): Promise<{ verdict: StoredVerdict; cacheable: boolean }> {
  try {
    const raw = await redis.get(cacheKey(origin));
    if (raw) return { verdict: JSON.parse(raw) as StoredVerdict, cacheable: true };
  } catch {
    // Fall through to a fresh fetch.
  }
  let res = await fetcher(`${origin}/robots.txt`);
  for (let hop = 0; res.location && hop < 5; hop++) {
    res = await fetcher(new URL(res.location, res.url).toString());
  }
  if (SELF_IMPOSED.has(res.outcome)) {
    return {
      verdict: { kind: 'unreachable', reason: res.error ?? res.outcome },
      cacheable: false,
    };
  }
  let verdict: StoredVerdict;
  let ttl = RULES_TTL_S;
  if (res.outcome === 'ok' && !res.location) {
    verdict = { kind: 'rules', url: res.url, body: res.body.slice(0, 512 * 1024) };
  } else if (
    res.outcome === 'http_error' &&
    res.status >= 400 &&
    res.status < 500 &&
    res.status !== 429
  ) {
    verdict = { kind: 'allow-all' };
  } else {
    verdict = {
      kind: 'unreachable',
      reason: res.error ?? (res.status ? `robots.txt answered HTTP ${res.status}` : res.outcome),
    };
    ttl = UNREACHABLE_TTL_S;
  }
  await redis.set(cacheKey(origin), JSON.stringify(verdict), 'EX', ttl).catch(() => {});
  return { verdict, cacheable: true };
}

async function verdictFor(origin: string, fetcher: RobotsFetcher): Promise<ParsedRobots> {
  const hit = parsed.get(origin);
  if (hit) return hit;
  let pending = inflight.get(origin);
  if (!pending) {
    pending = loadVerdict(origin, fetcher).finally(() => inflight.delete(origin));
    inflight.set(origin, pending);
  }
  const { verdict, cacheable } = await pending;
  const entry: ParsedRobots =
    verdict.kind === 'rules'
      ? { robots: robotsParser(verdict.url, verdict.body), verdict: { kind: 'rules' } }
      : { robots: null, verdict };
  if (cacheable) parsed.set(origin, entry);
  return entry;
}

/** Whether robots.txt lets HireAddaBot fetch `url`, and the host's Crawl-delay. */
export async function checkRobots(url: string, fetcher: RobotsFetcher): Promise<RobotsCheck> {
  const origin = new URL(url).origin;
  const { robots, verdict } = await verdictFor(origin, fetcher);
  if (verdict.kind === 'allow-all') return { ok: true };
  if (verdict.kind === 'unreachable') {
    return { ok: false, outcome: 'robots_unreachable', reason: verdict.reason };
  }
  if (!robots) return { ok: true };
  if (robots.isAllowed(url, ROBOTS_TOKEN) === false) {
    return { ok: false, outcome: 'robots_disallowed', reason: ROBOTS_DISALLOWED_REASON };
  }
  const delay = robots.getCrawlDelay(ROBOTS_TOKEN);
  return delay && delay > 0 ? { ok: true, crawlDelayMs: Math.min(delay, 60) * 1000 } : { ok: true };
}

/** The sitemaps a host's robots.txt lists (its Sitemap lines), from the same cache. */
export async function robotsSitemaps(url: string, fetcher: RobotsFetcher): Promise<string[]> {
  const { robots } = await verdictFor(new URL(url).origin, fetcher);
  return robots?.getSitemaps() ?? [];
}

/** Forget a host's robots.txt (super-admin "re-check robots"). */
export async function forgetRobots(origin: string): Promise<void> {
  parsed.delete(origin);
  await redis.del(cacheKey(origin)).catch(() => {});
}
