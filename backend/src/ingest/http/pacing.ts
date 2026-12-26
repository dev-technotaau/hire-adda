import { getDomain } from 'tldts';
import { redis } from '../../config/redis';

/**
 * Per-host pacing shared by every ingest process (master §6.5)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Requests to one host wait their turn in a bucket kept in Redis, so the
 * ingest worker and the API pods (connection tests, liveness re-checks) pace
 * together. A bucket is one platform for shared APIs (api.lever.co serves
 * every Lever board) and the registrable domain otherwise. The algorithm is
 * GCRA: a steady interval, at most one request a second and never two at once
 * (owner decision, 23 Dec 2026: what AWS, where the crawler's address is, asks
 * of anyone sending automated requests to many sites). A host's robots.txt
 * Crawl-delay or a super-admin's lower rate only ever slows it down.
 */

const DEFAULT_INTERVAL_MS = 1000;
const DEFAULT_BURST = 1;

/**
 * Shared hosts with their own bucket and pace, and for some a longer first
 * pause after a challenge page (http/circuit.ts tripCircuit).
 */
const PLATFORM_BUCKETS: Array<[RegExp, string, number, number?]> = [
  [/^api\.lever\.co$/, 'lever-api', 1000],
  [/^jobs(\.eu)?\.lever\.co$/, 'lever-jobs', 1000],
  [/^boards-api\.greenhouse\.io$/, 'greenhouse-api', 1000],
  [/^(job-)?boards\.greenhouse\.io$/, 'greenhouse-boards', 1000],
  [/^api\.ashbyhq\.com$/, 'ashby-api', 1000],
  [/^jobs\.ashbyhq\.com$/, 'ashby-jobs', 1000],
  [/^(apply|www)\.workable\.com$/, 'workable', 1000],
  [/^api\.smartrecruiters\.com$/, 'smartrecruiters-api', 1000],
  [/^jobs\.smartrecruiters\.com$/, 'smartrecruiters-jobs', 1000],
  [/\.jobs\.personio\.(de|com)$/, 'personio', 1000],
  [/\.breezy\.hr$/, 'breezy', 1000],
  [/\.bamboohr\.com$/, 'bamboohr', 1000],
  [/\.teamtailor\.com$/, 'teamtailor', 1000],
  // Workday answers 429 quickly (census), and from 16 Nov 2026 it answered every
  // request with a challenge page after weeks at a request every 3 seconds: now
  // one every 10 seconds, and 6 hours' rest after a challenge, doubling to a day.
  [/\.myworkday(jobs|site)\.com$/, 'workday', 10_000, 6 * 60 * 60_000],
  [/^api\.adzuna\.com$/, 'adzuna', 1000],
  [/^jooble\.org$/, 'jooble', 1000],
];

export interface BucketInfo {
  key: string;
  intervalMs: number;
  /** A platform that keeps refusing after a challenge: the first pause is this long */
  challengePauseMs?: number;
}

/** The shared platform a host belongs to, or null for a site of its own. */
export function platformOf(host: string): string | null {
  const lower = host.toLowerCase();
  return PLATFORM_BUCKETS.find(([re]) => re.test(lower))?.[1] ?? null;
}

/** Every shared platform's name (known-websites.ts). */
export const platformNames = (): string[] => PLATFORM_BUCKETS.map(([, name]) => name);

/** The bucket a host's requests wait in, with its default interval. */
export function bucketFor(host: string): BucketInfo {
  const lower = host.toLowerCase();
  for (const [re, key, intervalMs, challengePauseMs] of PLATFORM_BUCKETS) {
    if (!re.test(lower)) continue;
    return challengePauseMs ? { key, intervalMs, challengePauseMs } : { key, intervalMs };
  }
  return { key: getDomain(lower) ?? lower, intervalMs: DEFAULT_INTERVAL_MS };
}

// GCRA reservation: returns the earliest time (ms) this request may go.
const RESERVE_SCRIPT = `
local tat = tonumber(redis.call('GET', KEYS[1]) or '0')
local now = tonumber(ARGV[1])
local interval = tonumber(ARGV[2])
local tolerance = tonumber(ARGV[3])
if tat < now then tat = now end
local allowAt = tat - tolerance
if allowAt < now then allowAt = now end
local newTat = tat + interval
redis.call('SET', KEYS[1], tostring(newTat), 'PX', math.ceil(newTat - now + interval + 60000))
return tostring(allowAt)
`;

// Per-process fallback when Redis is unreachable: pace this process alone.
const localTat = new Map<string, number>();

/**
 * Reserve the next slot in `bucket` and return how long to wait for it.
 * `intervalMs` is already the slowest of the defaults, Crawl-delay and any
 * configured rate.
 */
export async function reserveSlot(
  bucket: string,
  intervalMs: number,
  burst = DEFAULT_BURST
): Promise<number> {
  const now = Date.now();
  const tolerance = Math.max(0, burst - 1) * intervalMs;
  try {
    const allowAt = Number(
      await redis.eval(
        RESERVE_SCRIPT,
        1,
        `ingest:pace:${bucket}`,
        String(now),
        String(intervalMs),
        String(tolerance)
      )
    );
    return Number.isFinite(allowAt) ? Math.max(0, allowAt - now) : 0;
  } catch {
    let tat = Math.max(localTat.get(bucket) ?? 0, now);
    const allowAt = Math.max(now, tat - tolerance);
    tat += intervalMs;
    localTat.set(bucket, tat);
    return allowAt - now;
  }
}

/** Hold every request to `bucket` until `untilMs` (a long Retry-After, a block). */
export async function setCooldown(bucket: string, untilMs: number, reason: string): Promise<void> {
  const ttl = Math.max(1000, untilMs - Date.now());
  await redis
    .set(`ingest:cooldown:${bucket}`, JSON.stringify({ until: untilMs, reason }), 'PX', ttl)
    .catch(() => {});
}

/** The cooldown on `bucket`, if one is in force. */
export async function getCooldown(
  bucket: string
): Promise<{ until: number; reason: string } | null> {
  try {
    const raw = await redis.get(`ingest:cooldown:${bucket}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { until: number; reason: string };
    return parsed.until > Date.now() ? parsed : null;
  } catch {
    return null;
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
