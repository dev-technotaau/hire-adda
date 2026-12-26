import robotsParser from 'robots-parser';
import { getDomain } from 'tldts';
import { egressFetch } from '../../utils/egress-proxy';

/**
 * The census's HTTP client: polite by construction.
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every request:
 *   - identifies itself (`HireAddaBot/1.0 (+https://hireadda.in/bot)`), never
 *     a browser user agent;
 *   - is checked against the host's robots.txt first (RFC 9309: a 4xx
 *     robots.txt means no rules, a 5xx or unreachable one means stay away),
 *     with any Crawl-delay honoured;
 *   - waits its turn in a pacing bucket: one per platform for shared APIs
 *     (api.lever.co, the *.breezy.hr boards…), one per registrable domain for
 *     everything else;
 *   - backs off on 429 and 5xx (Retry-After honoured, capped), and a host that
 *     answers with a challenge page is left alone for the rest of the run
 *     (rule L1: no CAPTCHA solving, no evasion).
 *
 * The production client (task 1.2) adds Redis-backed buckets, circuit breakers
 * shared across pods and conditional requests; this one runs on one machine.
 * On a server it leaves by the crawler's proxy or not at all, as every request
 * under this name does (26 Dec 2026).
 */

export const CENSUS_USER_AGENT = 'HireAddaBot/1.0 (+https://hireadda.in/bot)';
const ROBOTS_TOKEN = 'HireAddaBot';

const DEFAULT_INTERVAL_MS = 1000;
const MAX_RETRY_WAIT_MS = 60_000;
const BLOCK_PAUSE_MS = 10 * 60_000;

/** Shared hosts that get their own bucket and pace, before the per-domain default. */
const PLATFORM_BUCKETS: Array<[RegExp, string, number]> = [
  [/^api\.lever\.co$/, 'lever-api', 1000],
  [/^jobs(\.eu)?\.lever\.co$/, 'lever-jobs', 1000],
  [/^boards-api\.greenhouse\.io$/, 'greenhouse-api', 500],
  [/^api\.ashbyhq\.com$/, 'ashby-api', 500],
  [/^(apply|www)\.workable\.com$/, 'workable', 1000],
  [/^api\.smartrecruiters\.com$/, 'smartrecruiters-api', 1000],
  [/\.jobs\.personio\.(de|com)$/, 'personio', 500],
  [/\.breezy\.hr$/, 'breezy', 500],
  [/\.bamboohr\.com$/, 'bamboohr', 1000],
  [/\.teamtailor\.com$/, 'teamtailor', 1000],
  [/\.myworkday(jobs|site)\.com$/, 'workday', 1000],
  [/^en\.wikipedia\.org$/, 'wikipedia', 500],
  [/(^|\.)nseindia\.com$/, 'nse', 1000],
  [/(^|\.)employmentnews\.gov\.in$/, 'employmentnews', 2000],
  [/^api\.adzuna\.com$/, 'adzuna', 1000],
  [/^jooble\.org$/, 'jooble', 1000],
];

export interface FetchOptions {
  method?: 'GET' | 'POST';
  accept?: string;
  headers?: Record<string, string>;
  body?: string;
  /** Larger bodies are cut off and reported as `truncated`. Default 5 MB. */
  maxBytes?: number;
  timeoutMs?: number;
  /** Follow up to this many redirects, robots-checking each hop. Default 3; 0 returns the 3xx. */
  maxRedirects?: number;
  /** Retries after the first attempt, for 429/5xx/network errors. Default 2. */
  retries?: number;
}

export type FetchOutcome =
  | 'ok'
  | 'http_error'
  | 'network_error'
  | 'robots_disallowed'
  | 'robots_unreachable'
  | 'blocked'
  | 'challenge';

export interface FetchResult {
  outcome: FetchOutcome;
  status: number;
  /** The URL finally fetched (after redirects). */
  url: string;
  body: string;
  truncated: boolean;
  headers?: Headers;
  /** The redirect target, when `maxRedirects` was 0 and the answer was a 3xx. */
  location?: string;
  error?: string;
  /**
   * The low-level cause of a network error (`ENOTFOUND`, `ECONNREFUSED`,
   * `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, `CERT_HAS_EXPIRED`, `UND_ERR_CONNECT_TIMEOUT`…):
   * undici reports all of them as "fetch failed".
   */
  errorCode?: string;
}

/** The innermost `code` of an error chain (undici wraps the socket error in `cause`). */
function causeCode(err: unknown): string | undefined {
  let cur: unknown = err;
  for (let depth = 0; cur && depth < 5; depth++) {
    const code = (cur as { code?: unknown }).code;
    const next = (cur as { cause?: unknown }).cause;
    if (!next && typeof code === 'string') return code;
    if (next) {
      cur = next;
      continue;
    }
    break;
  }
  const top = (err as { code?: unknown })?.code;
  return typeof top === 'string' ? top : undefined;
}

interface BucketStats {
  requests: number;
  ok: number;
  status: Record<string, number>;
  bytes: number;
  robotsDisallowed: number;
  networkErrors: number;
  retries: number;
  challenges: number;
}

class Bucket {
  private nextAt = 0;
  pausedUntil = 0;
  consecutiveRefusals = 0;
  /** Set once the host served a challenge page: nothing more is sent this run. */
  stopped?: string;
  readonly stats: BucketStats = {
    requests: 0,
    ok: 0,
    status: {},
    bytes: 0,
    robotsDisallowed: 0,
    networkErrors: 0,
    retries: 0,
    challenges: 0,
  };

  constructor(public intervalMs: number) {}

  /** Wait for this bucket's next slot (slots are reserved in call order). */
  async take(): Promise<void> {
    const now = Date.now();
    const at = Math.max(now, this.nextAt, this.pausedUntil);
    this.nextAt = at + this.intervalMs;
    if (at > now) await sleep(at - now);
  }
}

type RobotsVerdict =
  | { kind: 'rules'; robots: ReturnType<typeof robotsParser> }
  | { kind: 'allow-all' }
  | { kind: 'unreachable'; reason: string; code?: string };

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** A tiny counting semaphore for the global in-flight cap. */
class Semaphore {
  private waiting: Array<() => void> = [];
  constructor(private permits: number) {}
  async acquire(): Promise<void> {
    if (this.permits > 0) {
      this.permits--;
      return;
    }
    await new Promise<void>((resolve) => this.waiting.push(resolve));
  }
  release(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.permits++;
  }
}

function isChallenge(status: number, headers: Headers, body: string): boolean {
  if (headers.get('cf-mitigated') === 'challenge') return true;
  if (status !== 403 && status !== 503 && status !== 429) return false;
  return /(Just a moment\.\.\.|Attention Required! \| Cloudflare|cf-browser-verification|captcha-delivery|px-captcha|_Incapsula_Resource|Access Denied<\/title>)/i.test(
    body.slice(0, 20_000)
  );
}

function retryAfterMs(headers: Headers | undefined, attempt: number): number {
  const raw = headers?.get('retry-after');
  if (raw) {
    const secs = Number(raw);
    if (Number.isFinite(secs)) return Math.min(secs * 1000, MAX_RETRY_WAIT_MS);
    const at = Date.parse(raw);
    if (Number.isFinite(at)) return Math.min(Math.max(at - Date.now(), 0), MAX_RETRY_WAIT_MS);
  }
  const base = 2000 * 2 ** attempt;
  return Math.min(base / 2 + Math.random() * base, MAX_RETRY_WAIT_MS);
}

async function readCapped(
  res: Response,
  maxBytes: number
): Promise<{ text: string; truncated: boolean; bytes: number }> {
  if (!res.body) return { text: '', truncated: false, bytes: 0 };
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maxBytes) {
      await reader.cancel().catch(() => {});
      return { text: Buffer.concat(chunks).toString('utf8'), truncated: true, bytes };
    }
    chunks.push(value);
  }
  return { text: Buffer.concat(chunks).toString('utf8'), truncated: false, bytes };
}

export class CensusHttp {
  private buckets = new Map<string, Bucket>();
  private robots = new Map<string, Promise<RobotsVerdict>>();
  private gate: Semaphore;

  constructor(concurrency = 24) {
    this.gate = new Semaphore(concurrency);
  }

  /** The bucket a host's requests wait in. */
  bucketFor(host: string): Bucket {
    let key: string | undefined;
    let interval = DEFAULT_INTERVAL_MS;
    for (const [re, name, ms] of PLATFORM_BUCKETS) {
      if (re.test(host)) {
        key = name;
        interval = ms;
        break;
      }
    }
    key ??= getDomain(host) ?? host;
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = new Bucket(interval);
      this.buckets.set(key, bucket);
    }
    return bucket;
  }

  /** Per-bucket counters, for the report. */
  stats(): Record<string, BucketStats & { stopped?: string }> {
    const out: Record<string, BucketStats & { stopped?: string }> = {};
    for (const [key, bucket] of this.buckets) {
      out[key] = { ...bucket.stats, ...(bucket.stopped ? { stopped: bucket.stopped } : {}) };
    }
    return out;
  }

  private async robotsVerdict(origin: string): Promise<RobotsVerdict> {
    let pending = this.robots.get(origin);
    if (!pending) {
      pending = this.loadRobots(origin);
      this.robots.set(origin, pending);
    }
    return pending;
  }

  private async loadRobots(origin: string): Promise<RobotsVerdict> {
    // Redirects are followed (RFC 9309 allows five hops), e.g. to https or www.
    let res = await this.raw(`${origin}/robots.txt`, { maxBytes: 512 * 1024, retries: 1 });
    for (let hop = 0; res.location && hop < 5; hop++) {
      res = await this.raw(new URL(res.location, res.url).toString(), {
        maxBytes: 512 * 1024,
        retries: 1,
      });
    }
    if (res.outcome === 'ok' && !res.location) {
      const robots = robotsParser(res.url, res.body);
      const delay = robots.getCrawlDelay(ROBOTS_TOKEN);
      if (delay && delay > 0) {
        const bucket = this.bucketFor(new URL(origin).hostname);
        bucket.intervalMs = Math.max(bucket.intervalMs, Math.min(delay, 30) * 1000);
      }
      return { kind: 'rules', robots };
    }
    // RFC 9309 §2.3.1.3: a 4xx robots.txt ("unavailable") places no limits.
    if (
      res.outcome === 'http_error' &&
      res.status >= 400 &&
      res.status < 500 &&
      res.status !== 429
    ) {
      return { kind: 'allow-all' };
    }
    // §2.3.1.4: unreachable (5xx, 429, network) — assume complete disallow.
    return {
      kind: 'unreachable',
      reason: res.error ?? `robots.txt HTTP ${res.status}`,
      code: res.errorCode ?? (res.status ? `robots.txt HTTP ${res.status}` : undefined),
    };
  }

  /** Whether robots.txt lets HireAddaBot fetch this URL. */
  async allowed(
    url: string
  ): Promise<{ ok: boolean; outcome?: FetchOutcome; reason?: string; code?: string }> {
    const origin = new URL(url).origin;
    const verdict = await this.robotsVerdict(origin);
    if (verdict.kind === 'allow-all') return { ok: true };
    if (verdict.kind === 'unreachable') {
      return {
        ok: false,
        outcome: 'robots_unreachable',
        reason: verdict.reason,
        code: verdict.code,
      };
    }
    return verdict.robots.isAllowed(url, ROBOTS_TOKEN) === false
      ? { ok: false, outcome: 'robots_disallowed' }
      : { ok: true };
  }

  /** Robots-checked, paced GET/POST with redirects followed hop by hop. */
  async fetch(url: string, options: FetchOptions = {}): Promise<FetchResult> {
    const maxRedirects = options.maxRedirects ?? 3;
    let current = url;
    for (let hop = 0; ; hop++) {
      const permission = await this.allowed(current);
      if (!permission.ok) {
        this.bucketFor(new URL(current).hostname).stats.robotsDisallowed++;
        return {
          outcome: permission.outcome ?? 'robots_disallowed',
          status: 0,
          url: current,
          body: '',
          truncated: false,
          error: permission.reason,
          errorCode: permission.code,
        };
      }
      const res = await this.raw(current, { ...options, maxRedirects: 0 });
      if (res.location && hop < maxRedirects) {
        current = new URL(res.location, current).toString();
        continue;
      }
      return res;
    }
  }

  /**
   * One request (plus retries), without the robots check: used for robots.txt
   * itself and, through `fetch`, for each robots-approved hop.
   */
  private async raw(url: string, options: FetchOptions): Promise<FetchResult> {
    const host = new URL(url).hostname;
    const bucket = this.bucketFor(host);
    const retries = options.retries ?? 2;
    const maxBytes = options.maxBytes ?? 5 * 1024 * 1024;

    for (let attempt = 0; ; attempt++) {
      if (bucket.stopped) {
        return {
          outcome: 'challenge',
          status: 0,
          url,
          body: '',
          truncated: false,
          error: bucket.stopped,
        };
      }
      await bucket.take();
      await this.gate.acquire();
      bucket.stats.requests++;
      let res: Response;
      try {
        res = await egressFetch(url, {
          method: options.method ?? 'GET',
          redirect: 'manual',
          headers: {
            'User-Agent': CENSUS_USER_AGENT,
            Accept: options.accept ?? '*/*',
            'Accept-Language': 'en',
            ...(options.headers ?? {}),
          },
          body: options.body,
          signal: AbortSignal.timeout(options.timeoutMs ?? 30_000),
        });
      } catch (err) {
        this.gate.release();
        bucket.stats.networkErrors++;
        const errorCode = causeCode(err);
        const message = `${err instanceof Error ? `${err.name}: ${err.message}` : String(err)}${errorCode ? ` (${errorCode})` : ''}`;
        // DNS and certificate failures won't fix themselves in seconds.
        const permanent =
          errorCode === 'ENOTFOUND' || /CERT|SIGNATURE|SELF_SIGNED|ERR_TLS/.test(errorCode ?? '');
        if (attempt < retries && !permanent) {
          bucket.stats.retries++;
          await sleep(retryAfterMs(undefined, attempt));
          continue;
        }
        return {
          outcome: 'network_error',
          status: 0,
          url,
          body: '',
          truncated: false,
          error: message,
          errorCode,
        };
      }

      let read: { text: string; truncated: boolean; bytes: number };
      try {
        read =
          res.status >= 300 && res.status < 400
            ? { text: '', truncated: false, bytes: 0 }
            : await readCapped(res, maxBytes);
      } catch {
        // The connection dropped mid-body: whatever arrived is unusable.
        read = { text: '', truncated: true, bytes: 0 };
        bucket.stats.networkErrors++;
      } finally {
        this.gate.release();
      }
      bucket.stats.bytes += read.bytes;
      bucket.stats.status[String(res.status)] = (bucket.stats.status[String(res.status)] ?? 0) + 1;

      if (isChallenge(res.status, res.headers, read.text)) {
        bucket.stats.challenges++;
        bucket.stopped = `challenge page from ${host} (HTTP ${res.status})`;
        return {
          outcome: 'challenge',
          status: res.status,
          url,
          body: '',
          truncated: false,
          error: bucket.stopped,
        };
      }

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location') ?? undefined;
        return {
          outcome: location ? 'ok' : 'http_error',
          status: res.status,
          url,
          body: '',
          truncated: false,
          headers: res.headers,
          location,
        };
      }

      if (res.status === 429 || res.status === 403) {
        bucket.consecutiveRefusals++;
        if (bucket.consecutiveRefusals >= 5) bucket.pausedUntil = Date.now() + BLOCK_PAUSE_MS;
      } else {
        bucket.consecutiveRefusals = 0;
      }

      const transient = res.status === 429 || res.status >= 500;
      if (transient && attempt < retries) {
        bucket.stats.retries++;
        await sleep(retryAfterMs(res.headers, attempt));
        continue;
      }

      const ok = res.status >= 200 && res.status < 300;
      if (ok) bucket.stats.ok++;
      return {
        outcome: ok ? 'ok' : 'http_error',
        status: res.status,
        url,
        body: read.text,
        truncated: read.truncated,
        headers: res.headers,
      };
    }
  }

  /**
   * Robots-checked, paced GET whose body is handed over as a stream (for the
   * 860 MB Workable feed). Returns the response, or the reason it wasn't sent.
   *
   * Asks for the body uncompressed: compressed, the feed came back as a
   * chunked brotli stream that ended cleanly at ~100 MB of 860, with no
   * Content-Length to catch it. Uncompressed it carries Content-Length, which
   * the caller checks.
   */
  async stream(
    url: string,
    timeoutMs = 30 * 60_000
  ): Promise<{ response?: Response; outcome: FetchOutcome; error?: string }> {
    const permission = await this.allowed(url);
    if (!permission.ok) {
      return { outcome: permission.outcome ?? 'robots_disallowed', error: permission.reason };
    }
    const bucket = this.bucketFor(new URL(url).hostname);
    await bucket.take();
    bucket.stats.requests++;
    try {
      const response = await egressFetch(url, {
        headers: {
          'User-Agent': CENSUS_USER_AGENT,
          Accept: 'application/xml',
          'Accept-Encoding': 'identity',
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      bucket.stats.status[String(response.status)] =
        (bucket.stats.status[String(response.status)] ?? 0) + 1;
      if (!response.ok) return { outcome: 'http_error', error: `HTTP ${response.status}` };
      bucket.stats.ok++;
      return { response, outcome: 'ok' };
    } catch (err) {
      bucket.stats.networkErrors++;
      return { outcome: 'network_error', error: err instanceof Error ? err.message : String(err) };
    }
  }
}
