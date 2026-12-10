/**
 * When each sitemap file last changed (10 Dec 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The sitemap index tells search engines when each of its files last changed
 * (`<lastmod>`), so they re-read the files that did and leave the rest. That
 * date was a list's until now, not a file's: the 256 combination files and the
 * curated file all carried the landing catalogue's hourly build time, so every
 * hour the index announced 257 changed files whether or not their pages had
 * moved. Google read the same 164 of the index's 282 files again and again
 * and never the other 118 (Search Console and the gateway logs, 10 Dec 2026).
 *
 * Now each file's own content decides. As a file renders (app/sitemap.ts), a
 * fingerprint of everything it lists (each address and its date, pictures and
 * videos) is kept here with the moment that content was first seen. A render
 * with a different fingerprint moves the moment to now; one with the same
 * fingerprint leaves it. The index (lib/sitemap-shards.ts getShardLastmods)
 * reads the moments back. A file seen for the first time starts at the date
 * the index gave it before (its list's), so nothing jumps when this ships.
 *
 * Kept in the backend's Redis, the one the pods' shared data cache already
 * uses (CACHE_REDIS_URL, cache-handler.cjs): one small hash for the site, so
 * every pod reads and moves the same dates. Without that Redis (a build, a
 * laptop, the cloud-Redis profile), or while it can't answer, nothing is kept
 * and the index gives each file its list's date, as it always did. A file's
 * render never fails, and waits on this for a moment at most.
 */
import { createHash } from 'node:crypto';
import Redis from 'ioredis';

/** The site's address, as the dates' key names it */
function siteHost(): string {
  try {
    return new URL(process.env.NEXT_PUBLIC_APP_URL || 'https://hireadda.in').host;
  } catch {
    return 'hireadda.in';
  }
}

/**
 * The hash: one field a file (its number), each "{fingerprint} {ISO date}".
 * Per site address, so two sites sharing a Redis never mix their dates.
 */
const HASH_KEY = `sitemap:file-changed:v1:${siteHost()}`;

/** The longest a first use waits for the connection to open */
const FIRST_CONNECT_WAIT_MS = 500;
/** Fields per read: a single command stays small at any size of the index */
const READ_BATCH = 1_000;

// ── Redis ────────────────────────────────────────────────────────────────

/** undefined until first used; null when there is no Redis to keep the dates in */
let client: Redis | null | undefined;
let lastWarnAt = 0;

function warn(what: string, err: unknown): void {
  const now = Date.now();
  if (now - lastWarnAt < 60_000) return;
  lastWarnAt = now;
  console.warn(`[sitemap-file-dates] ${what}: ${err instanceof Error ? err.message : String(err)}`);
}

function redis(): Redis | null {
  if (client !== undefined) return client;
  const url = process.env.CACHE_REDIS_URL;
  if (!url || process.env.NEXT_PHASE === 'phase-production-build') {
    client = null;
    return client;
  }
  try {
    client = new Redis(url, {
      connectionName: 'sitemap-file-dates',
      // A command while Redis is away fails at once: the file renders without it
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: 2_000,
      commandTimeout: 1_000,
      retryStrategy: (times) => Math.min(times * 1_000, 15_000),
    });
    client.on('error', (err) => warn('Redis', err));
  } catch (err) {
    // A client that can't even be made (an address it can't read): no dates
    // are kept, and the index gives every file its list's date
    warn('Redis', err);
    client = null;
  }
  return client;
}

/** Whether `r` becomes ready within `ms` */
function readyWithin(r: Redis, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const onReady = () => done(true);
    const timer = setTimeout(() => done(false), ms);
    timer.unref?.();
    function done(ok: boolean) {
      clearTimeout(timer);
      r.off('ready', onReady);
      resolve(ok);
    }
    r.once('ready', onReady);
  });
}

/**
 * The client, when it can answer: at once, or after a moment while its first
 * connection is still opening (a pod's first sitemap request). Null otherwise.
 * Never throws: the index and the files go on with their lists' dates.
 */
async function ready(): Promise<Redis | null> {
  try {
    const r = redis();
    if (!r) return null;
    if (r.status === 'ready') return r;
    if (r.status !== 'connecting' && r.status !== 'connect') return null;
    return (await readyWithin(r, FIRST_CONNECT_WAIT_MS)) ? r : null;
  } catch (err) {
    warn('Redis', err);
    return null;
  }
}

// ── Dates ────────────────────────────────────────────────────────────────

/** A file's fingerprint: everything it lists, in order */
export function contentFingerprint(content: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(content) ?? '')
    .digest('hex')
    .slice(0, 32);
}

interface Kept {
  fingerprint: string;
  changedAt: string;
}

function parse(value: string | null | undefined): Kept | null {
  if (!value) return null;
  const space = value.indexOf(' ');
  if (space <= 0) return null;
  const changedAt = value.slice(space + 1);
  if (Number.isNaN(Date.parse(changedAt))) return null;
  return { fingerprint: value.slice(0, space), changedAt };
}

/**
 * Notes what a file holds as it renders, and returns when that content first
 * appeared (an ISO date): `firstSeen` the first time a file is noted, the
 * moment its fingerprint stopped matching after that. Null when there's no
 * Redis to keep it in, or it can't answer: the index then gives the file its
 * list's date. Never throws.
 */
export async function noteFileContent(
  file: number,
  fingerprint: string,
  firstSeen: string,
  now: Date = new Date(),
): Promise<string | null> {
  const r = await ready();
  if (!r) return null;
  try {
    const field = String(file);
    const kept = parse(await r.hget(HASH_KEY, field));
    if (kept && kept.fingerprint === fingerprint) return kept.changedAt;
    // Two pods rendering the same new content at once both write it, a moment
    // apart: harmless. Different content: the last write stands until the
    // next render notes it again.
    const changedAt = kept ? now.toISOString() : firstSeen;
    await r.hset(HASH_KEY, field, `${fingerprint} ${changedAt}`);
    return changedAt;
  } catch (err) {
    warn('note', err);
    return null;
  }
}

/**
 * When each of these files last changed, as noted. A file never noted, or any
 * file while Redis can't answer, is left out: its list's date stands for it.
 * Never throws.
 */
export async function fileChangeDates(files: readonly number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  if (files.length === 0) return out;
  const r = await ready();
  if (!r) return out;
  try {
    for (let start = 0; start < files.length; start += READ_BATCH) {
      const batch = files.slice(start, start + READ_BATCH);
      const values = await r.hmget(HASH_KEY, ...batch.map(String));
      values.forEach((value, i) => {
        const kept = parse(value);
        if (kept) out.set(batch[i], kept.changedAt);
      });
    }
  } catch (err) {
    warn('read', err);
    return new Map();
  }
  return out;
}
