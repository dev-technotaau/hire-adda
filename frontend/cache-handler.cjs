'use strict';
/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS: Node loads it at run time, unbundled */

/**
 * The Next.js data cache, shared by the frontend pods (next.config.ts `cacheHandler`)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Next.js keeps fetch results (`next: { revalidate }`) in each process, so
 * every pod served its own copy for the whole revalidate window: a company's
 * open-jobs count could trail its Jobs tab by minutes, and two reloads could
 * disagree.
 *
 * A fetch tagged with one of the backend's cache tags (SHARED_TAG below:
 * backend/src/services/cache-tags.ts and src/lib/cache-tags.ts) is kept in
 * Redis instead, shared by every pod, with the version each tag had when the
 * data was read. The backend bumps a tag's version whenever its data changes
 * (a job or company through the live search sync, reviews through their
 * aggregate refresh, plans, curated listings and community posts on every
 * edit: within seconds), so an entry whose tag moved is a miss and the render reads the
 * backend again: one signal clears both caches. Between changes `revalidate` applies
 * as before (served stale while Next.js refreshes it), and an entry outlives
 * it by a day, so while the backend is down the last good copy is served.
 *
 * Everything else (pages, untagged fetches) goes to Next.js's own file-system
 * cache exactly as before, and so does a tagged fetch whenever Redis can't
 * answer: the cache never fails a render. The Redis is the backend's
 * (CACHE_REDIS_URL, the backend ConfigMap's REDIS_URL); without it (a build,
 * a laptop, the cloud-Redis profile) the cache is the pod's own, as before.
 *
 * The pod's own fetch cache is swept every 10 minutes (sweepFetchCache below,
 * 23 Nov 2026): Next.js never removes a cached fetch, and crawlers loading
 * distinct pages had left 479k files (7.4 GB) in each pod after 3 days.
 */

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { promisify } = require('node:util');
const FileSystemCache = require('next/dist/server/lib/incremental-cache/file-system-cache').default;
const { version: NEXT_VERSION } = require('next/package.json');

const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);

/** The backend's versioned tags (backend/src/services/cache-tags.ts) */
const SHARED_TAG =
  /^(?:(?:company-slug|job-slug|job|community-post):.+|plans|curated|search:employers|community|community-settings)$/;
/** Where the backend keeps a tag's version, and for how long after a bump */
const TAG_PREFIX = 'cache:tag:';
const TAG_TTL_SECONDS = 24 * 60 * 60;
/** Per Next.js version: the shape of a cached fetch can change with it */
const ENTRY_PREFIX = `next-cache:fetch:${NEXT_VERSION}:`;
const ENTRY_FORMAT = 1;
/** An entry lives a day past its write: the copy served while the backend is down */
const ENTRY_TTL_SECONDS = 24 * 60 * 60;
/** Next.js's own limit for a cached fetch, which it leaves to a custom handler */
const MAX_FETCH_BYTES = 2 * 1024 * 1024;

// ── Redis ────────────────────────────────────────────────────────────────

/** undefined until first used; null when there is no shared cache */
let client;
let lastWarnAt = 0;

function warn(what, err) {
  const now = Date.now();
  if (now - lastWarnAt < 60_000) return;
  lastWarnAt = now;
  console.warn(`[cache-handler] ${what}: ${err instanceof Error ? err.message : String(err)}`);
}

function sharedRedis() {
  if (client !== undefined) return client;
  const url = process.env.CACHE_REDIS_URL;
  if (!url || process.env.NEXT_PHASE === 'phase-production-build') {
    client = null;
    return client;
  }
  const Redis = require('ioredis');
  client = new Redis(url, {
    connectionName: 'next-cache',
    // A command while Redis is away fails at once, and the render uses the pod's copy
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 2_000,
    commandTimeout: 1_000,
    retryStrategy: (times) => Math.min(times * 1_000, 15_000),
  });
  client.on('error', (err) => warn('Redis', err));
  return client;
}

/** The client, when it can answer now */
function ready() {
  const redis = sharedRedis();
  return redis && redis.status === 'ready' ? redis : null;
}

// ── Tags ─────────────────────────────────────────────────────────────────

const sharedTags = (tags) =>
  Array.isArray(tags) ? tags.filter((tag) => SHARED_TAG.test(tag)).sort() : [];

const sameList = (a, b) =>
  Array.isArray(a) && a.length === b.length && a.every((value, i) => value === b[i]);

async function tagVersions(redis, tags) {
  const values = await redis.mget(...tags.map((tag) => TAG_PREFIX + tag));
  // Never bumped, or not for a day: 0, as the backend reads it
  return values.map((value) => value ?? '0');
}

/**
 * The versions read when an entry was missed or went stale, for the write
 * after the refetch: a bump during the refetch leaves the new entry behind
 * that version, so it is refetched again instead of standing as current.
 */
const pending = new Map();
const PENDING_MS = 60_000;
const PENDING_MAX = 5_000;

function remember(key, tags, versions) {
  pending.delete(key);
  pending.set(key, { at: Date.now(), tags, versions });
  for (const oldest of pending.keys()) {
    if (pending.size <= PENDING_MAX) break;
    pending.delete(oldest);
  }
}

function recall(key, tags) {
  const read = pending.get(key);
  pending.delete(key);
  if (!read || Date.now() - read.at > PENDING_MS || !sameList(read.tags, tags)) return null;
  return read.versions;
}

// ── Entries ──────────────────────────────────────────────────────────────

/** A JSON body compresses far better as text than as Next.js's base64 */
function packFetch(value) {
  const body = value.data && value.data.body;
  if (typeof body !== 'string') return value;
  const bytes = Buffer.from(body, 'base64');
  const text = bytes.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(bytes)) return value;
  return { ...value, data: { ...value.data, body: undefined, bodyText: text } };
}

function unpackFetch(value) {
  if (!value.data || typeof value.data.bodyText !== 'string') return value;
  const { bodyText, ...data } = value.data;
  return { ...value, data: { ...data, body: Buffer.from(bodyText, 'utf8').toString('base64') } };
}

// ── The pod's fetch cache, kept to a size (23 Nov 2026) ─────────────────────

/**
 * Next.js keeps each cached fetch as a file (.next/cache/fetch-cache, named by
 * its key, dated by its last write) and never removes one. Crawlers loading
 * distinct pages left 479k files, 7.4 GB, in each pod after 3 days, and the
 * kernel memory for them took the pods to 92% of their memory limit (23 Nov
 * 2026). So every 10 minutes the pod removes cached fetches not written for
 * FETCH_CACHE_MAX_AGE_MINUTES (default 120: every revalidate window is far
 * shorter, so these could only be served stale), then the oldest until the
 * rest fit in FETCH_CACHE_MAX_MB (default 512). A removed entry is a miss:
 * the next render fetches it again. Pages and Redis entries are untouched.
 */
const SWEEP_EVERY_MS = 10 * 60_000;
const FIRST_SWEEP_MS = 60_000;
/** A cached fetch's file: its key. Anything else in the folder is left alone */
const ENTRY_FILE = /^[0-9a-f]{64}$/;

const positiveNumber = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

async function removeFile(file) {
  try {
    await fs.promises.unlink(file);
    return true;
  } catch {
    return false;
  }
}

/** Remove cached fetches older than maxAgeMs, then the oldest until the rest fit maxBytes */
async function sweepFetchCache(dir, { maxAgeMs, maxBytes, now = Date.now() }) {
  let names;
  try {
    names = await fs.promises.readdir(dir);
  } catch (err) {
    if (err && err.code === 'ENOENT') return { removed: 0, kept: 0, keptBytes: 0 };
    throw err;
  }
  const fresh = [];
  let removed = 0;
  for (const name of names) {
    if (!ENTRY_FILE.test(name)) continue;
    const file = path.join(dir, name);
    let stat;
    try {
      stat = await fs.promises.stat(file);
    } catch {
      continue; // gone meanwhile
    }
    if (now - stat.mtimeMs > maxAgeMs) {
      if (await removeFile(file)) removed++;
    } else {
      fresh.push({ file, size: stat.size, mtimeMs: stat.mtimeMs });
    }
  }
  let keptBytes = fresh.reduce((sum, entry) => sum + entry.size, 0);
  let kept = fresh.length;
  if (keptBytes > maxBytes) {
    fresh.sort((a, b) => a.mtimeMs - b.mtimeMs);
    for (const entry of fresh) {
      if (keptBytes <= maxBytes) break;
      if (await removeFile(entry.file)) {
        removed++;
        kept--;
        keptBytes -= entry.size;
      }
    }
  }
  return { removed, kept, keptBytes };
}

let sweeperStarted = false;
let sweeping = false;

/** Once per process, after the first handler is made (not in a build) */
function startFetchCacheSweeper(serverDistDir) {
  if (sweeperStarted || !serverDistDir || process.env.NEXT_PHASE === 'phase-production-build') {
    return;
  }
  sweeperStarted = true;
  // Where Next.js keeps them (file-system-cache getFilePath, FETCH)
  const dir = path.join(serverDistDir, '..', 'cache', 'fetch-cache');
  const limits = {
    maxAgeMs: positiveNumber(process.env.FETCH_CACHE_MAX_AGE_MINUTES, 120) * 60_000,
    maxBytes: positiveNumber(process.env.FETCH_CACHE_MAX_MB, 512) * 1024 * 1024,
  };
  const run = async () => {
    if (sweeping) return;
    sweeping = true;
    try {
      const { removed, kept, keptBytes } = await sweepFetchCache(dir, limits);
      if (removed > 0) {
        console.info(
          `[cache-handler] fetch cache: ${removed} removed, ${kept} kept (${Math.round(keptBytes / 1048576)} MB)`,
        );
      }
    } catch (err) {
      warn('fetch cache sweep', err);
    } finally {
      sweeping = false;
    }
  };
  setTimeout(run, FIRST_SWEEP_MS).unref();
  setInterval(run, SWEEP_EVERY_MS).unref();
}

class SharedCacheHandler {
  constructor(ctx) {
    // Next.js's own cache, as it is used without this handler
    this.fileCache = ctx.fs && ctx.serverDistDir ? new FileSystemCache(ctx) : null;
    if (this.fileCache) startFetchCacheSweeper(ctx.serverDistDir);
  }

  async get(key, ctx) {
    const tags = ctx && ctx.kind === 'FETCH' ? sharedTags(ctx.tags) : [];
    const redis = tags.length ? ready() : null;
    if (redis) {
      try {
        const [raw, versions] = await Promise.all([
          redis.getBuffer(ENTRY_PREFIX + key),
          tagVersions(redis, tags),
        ]);
        const entry = raw ? JSON.parse((await gunzip(raw)).toString('utf8')) : null;
        if (
          !entry ||
          entry.format !== ENTRY_FORMAT ||
          !sameList(entry.tags, tags) ||
          !sameList(entry.versions, versions)
        ) {
          remember(key, tags, versions);
          return null;
        }
        const value = unpackFetch(entry.value);
        const revalidate = ctx.revalidate || value.revalidate;
        if (typeof revalidate === 'number' && Date.now() - entry.lastModified > revalidate * 1000) {
          // Served stale while Next.js refetches it
          remember(key, tags, versions);
        }
        return { lastModified: entry.lastModified, value };
      } catch (err) {
        warn('read', err);
      }
    }
    return this.fileCache ? this.fileCache.get(key, ctx) : null;
  }

  async set(key, data, ctx) {
    if (ctx && ctx.fetchCache && !ctx.isImplicitBuildTimeCache) {
      // Next.js applies this limit only when no custom handler is set
      const size = JSON.stringify(data).length;
      if (size > MAX_FETCH_BYTES) {
        console.warn(
          `Failed to set Next.js data cache for ${ctx.fetchUrl || key}, items over 2MB can not be cached (${size} bytes)`,
        );
        return;
      }
    }
    // The pod's own copy, as before: what a render falls back to without Redis
    if (this.fileCache) await this.fileCache.set(key, data, ctx);
    const tags = ctx && ctx.fetchCache && data && data.kind === 'FETCH' ? sharedTags(ctx.tags) : [];
    const redis = tags.length ? ready() : null;
    if (!redis) return;
    try {
      const versions = recall(key, tags) ?? (await tagVersions(redis, tags));
      const entry = {
        format: ENTRY_FORMAT,
        lastModified: Date.now(),
        tags,
        versions,
        value: packFetch(data),
      };
      await redis.set(
        ENTRY_PREFIX + key,
        await gzip(JSON.stringify(entry)),
        'EX',
        ENTRY_TTL_SECONDS,
      );
    } catch (err) {
      warn('write', err);
    }
  }

  async revalidateTag(tags, durations) {
    if (this.fileCache) await this.fileCache.revalidateTag(tags, durations);
    const shared = (Array.isArray(tags) ? tags : [tags]).filter((tag) => SHARED_TAG.test(tag));
    const redis = shared.length ? ready() : null;
    if (!redis) return;
    try {
      // As the backend's bumpTags, so its own caches drop the entry too. A
      // lapsed version restarts from now, never from 1, so it can't come back
      // to the version an older entry was stored with
      const pipeline = redis.pipeline();
      for (const tag of new Set(shared)) {
        pipeline.set(TAG_PREFIX + tag, String(Date.now()), 'EX', TAG_TTL_SECONDS, 'NX');
        pipeline.incr(TAG_PREFIX + tag);
        pipeline.expire(TAG_PREFIX + tag, TAG_TTL_SECONDS);
      }
      await pipeline.exec();
    } catch (err) {
      warn('revalidate', err);
    }
  }

  resetRequestCache() {
    if (this.fileCache) this.fileCache.resetRequestCache();
  }
}

module.exports = SharedCacheHandler;
// For the tests (src/lib/__tests__/cache-handler-sweep.test.ts)
module.exports.sweepFetchCache = sweepFetchCache;
