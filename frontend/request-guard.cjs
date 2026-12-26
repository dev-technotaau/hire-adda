/**
 * The frontend's ceiling (12 Nov 2026): a pod answers "busy, try again" at
 * once instead of taking on more than it can hold, and one address can't
 * flood it with page renders. Loaded before the Next server
 * (`node --require ./request-guard.cjs server.js`, frontend.Dockerfile).
 *
 * Why: under bursts (Google's 42,600-request crawl on 6–7 Nov, a headless
 * bot farm with ~760,000 requests on 9 Nov) page renders queued up behind
 * each pod's 0.75 CPU, holding their memory, until the JS heap ran out and
 * both pods crashed: 241 restarts in a week, errors for every visitor, and
 * Google cut its crawl to a twentieth.
 *
 * Per pod:
 *  - In flight at once: page renders 16, API calls (/api/…, and every
 *    POST) 48, image resizes (/_next/image) 24. Past that: 503 with
 *    Retry-After, which search engines read as "slow down".
 *  - Per address: page renders (not link prefetches, which Next sends by
 *    the dozen) at 3 a second, 30 at once. Past that: 429 with Retry-After.
 *  - Never counted: build files (/_next/static/…) and public files.
 *  - Never turned away: the kubelet's probes (straight to the pod, not
 *    through the ingress).
 *  - Never held to the per-address rate (10 Dec 2026): the pod's own hourly
 *    sitemap refresh (src/lib/sitemap-refresh.ts), which asks this pod for
 *    every sitemap file from 127.0.0.1. On a pod whose files weren't cached
 *    yet those renders came faster than 3 a second, and 231 of 282 files got
 *    429. Only that refresh: its user agent, on a loopback connection, with
 *    neither X-Forwarded-For (the front door always adds it) nor X-Real-IP
 *    (a render done for a visitor, like a page as Markdown, carries theirs and
 *    is charged to them). It still counts against the pod's in-flight ceiling.
 *  - Counted once (26 Dec 2026): a page that isn't in the page cache yet is
 *    fetched by the pod from itself (src/lib/page-cache). The visitor waiting
 *    for it has been counted and charged already. When that request counted as
 *    a page of its own, each such page took two of the 16 places, "busy" began
 *    at eight at once, and a fill turned away left the page out of the cache.
 *    It has its own ceiling instead, as high as the pages': nothing reaches it
 *    unless visitors leave before their page is done.
 *
 * Settings: REQUEST_GUARD=off turns it off; REQUEST_GUARD_PAGES, _API,
 * _IMAGES, _RATE and _BURST change the numbers.
 */
'use strict';
/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS: Node preloads it, unbundled */

const http = require('node:http');

/** A positive number from the environment, else the default. */
function setting(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/** Files served as they are: never counted. */
const PUBLIC_FILE =
  /\.(?:js|mjs|css|map|svg|png|jpe?g|gif|webp|avif|ico|webmanifest|woff2?|ttf|otf|mp4|webm)$/i;

/** What a request costs: a file (nothing), an image resize, an API call, or a page render. */
function kindOf(req) {
  const path = (req.url || '/').split('?')[0];
  if (path.startsWith('/_next/static/')) return 'file';
  if (path.startsWith('/_next/image')) return 'image';
  if (req.method !== 'GET' && req.method !== 'HEAD') return 'api';
  if (path.startsWith('/api/')) return 'api';
  if (PUBLIC_FILE.test(path)) return 'file';
  return 'page';
}

/** The kubelet's own probe, straight to the pod: the ingress always adds X-Forwarded-For. */
function isProbe(req) {
  return (
    String(req.headers['user-agent'] || '').startsWith('kube-probe/') &&
    !req.headers['x-forwarded-for']
  );
}

/** The sitemap refresh's user agent: SITEMAP_REFRESH_USER_AGENT in src/lib/sitemap-refresh.ts */
const SITEMAP_REFRESH_USER_AGENT = 'hire-adda-sitemap-refresh';
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/**
 * The pod's own hourly sitemap refresh, straight to itself: its user agent, a
 * loopback connection, and no forwarding headers. Anything that came through
 * the front door has X-Forwarded-For and the front door's address; a render
 * done on a visitor's behalf carries their X-Real-IP.
 */
function isOwnSitemapRefresh(req) {
  return (
    req.headers['user-agent'] === SITEMAP_REFRESH_USER_AGENT &&
    !req.headers['x-forwarded-for'] &&
    !req.headers['x-real-ip'] &&
    LOOPBACK.has(req.socket?.remoteAddress || '')
  );
}

/** The header of the page cache's own requests: FILL_HEADER in src/lib/page-cache/index.ts */
const PAGE_CACHE_FILL_HEADER = 'x-page-cache-fill';

/**
 * The page cache's request to its own pod, for a page a visitor is waiting for.
 * Nobody outside can send one: the front door takes the header off and always
 * adds X-Forwarded-For, and it comes from the pod's own loopback address.
 */
function isOwnPageFill(req) {
  return (
    Boolean(req.headers[PAGE_CACHE_FILL_HEADER]) &&
    !req.headers['x-forwarded-for'] &&
    !req.headers['x-real-ip'] &&
    LOOPBACK.has(req.socket?.remoteAddress || '')
  );
}

/** Who is asking: the ingress sets X-Real-IP to the visitor (Cloudflare's CF-Connecting-IP). */
function addressOf(req) {
  const real = req.headers['x-real-ip'];
  return (typeof real === 'string' && real) || req.socket?.remoteAddress || 'unknown';
}

function turnAway(req, res, status, retryAfter, message) {
  res.statusCode = status;
  res.setHeader('Retry-After', String(retryAfter));
  res.setHeader('Cache-Control', 'no-store');
  const wantsPage = String(req.headers.accept || '').includes('text/html');
  if (wantsPage) {
    // A person sees a short notice that tries again by itself
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(
      `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
        `<meta name="viewport" content="width=device-width,initial-scale=1">` +
        `<meta name="robots" content="noindex">` +
        `<meta http-equiv="refresh" content="${retryAfter}">` +
        `<title>Hire Adda</title></head><body style="font-family:system-ui,sans-serif;` +
        `max-width:32rem;margin:15vh auto;padding:0 1rem;text-align:center;color:#334155">` +
        `<h1 style="font-size:1.25rem">${message}</h1>` +
        `<p>This page will try again in a few seconds.</p></body></html>`,
    );
  } else {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end(message);
  }
}

function install() {
  const limits = {
    page: setting('REQUEST_GUARD_PAGES', 16),
    api: setting('REQUEST_GUARD_API', 48),
    image: setting('REQUEST_GUARD_IMAGES', 24),
  };
  const rate = setting('REQUEST_GUARD_RATE', 3);
  const burst = setting('REQUEST_GUARD_BURST', 30);
  limits.fill = limits.page;
  const inFlight = { page: 0, fill: 0, api: 0, image: 0 };

  /** Each address's page renders: a bucket of `burst` that refills at `rate` a second. */
  const buckets = new Map();
  const MAX_ADDRESSES = 50_000;
  function takeToken(address, now) {
    let bucket = buckets.get(address);
    if (!bucket) {
      if (buckets.size >= MAX_ADDRESSES) {
        // Forget addresses quiet for a minute (their buckets are full again anyway)
        for (const [key, b] of buckets) if (now - b.at > 60_000) buckets.delete(key);
        if (buckets.size >= MAX_ADDRESSES) buckets.clear();
      }
      bucket = { tokens: burst, at: now };
      buckets.set(address, bucket);
    } else {
      bucket.tokens = Math.min(burst, bucket.tokens + ((now - bucket.at) / 1000) * rate);
      bucket.at = now;
    }
    if (bucket.tokens >= 1) {
      bucket.tokens -= 1;
      return 0;
    }
    return Math.max(1, Math.ceil((1 - bucket.tokens) / rate));
  }

  // What was turned away, said once a minute at most
  const turned = { busy: 0, rate: 0 };
  let reportedAt = Date.now();
  function report(now) {
    if (now - reportedAt < 60_000 || turned.busy + turned.rate === 0) return;
    console.warn(
      `[request-guard] turned away ${turned.busy} busy and ${turned.rate} over the per-address ` +
        `rate in ${Math.round((now - reportedAt) / 1000)} s; in flight: pages ${inFlight.page}/` +
        `${limits.page}, API ${inFlight.api}/${limits.api}, images ${inFlight.image}/${limits.image}`,
    );
    turned.busy = 0;
    turned.rate = 0;
    reportedAt = now;
  }

  const emit = http.Server.prototype.emit;
  http.Server.prototype.emit = function guardedEmit(event, req, res) {
    if (event !== 'request' || !req || !res || isProbe(req)) {
      return emit.apply(this, arguments);
    }
    const kind = isOwnPageFill(req) ? 'fill' : kindOf(req);
    if (kind === 'file') return emit.apply(this, arguments);

    const now = Date.now();
    report(now);
    // One address's page renders; link prefetches and the pod's own requests to itself aside
    if (
      kind === 'page' &&
      req.headers['next-router-prefetch'] !== '1' &&
      !isOwnSitemapRefresh(req)
    ) {
      const wait = takeToken(addressOf(req), now);
      if (wait > 0) {
        turned.rate += 1;
        turnAway(req, res, 429, wait, 'Too many pages at once');
        return true;
      }
    }
    // The pod's own ceiling
    if (inFlight[kind] >= limits[kind]) {
      turned.busy += 1;
      turnAway(req, res, 503, 5, 'Hire Adda is busy right now');
      return true;
    }
    inFlight[kind] += 1;
    let done = false;
    res.once('close', () => {
      if (done) return;
      done = true;
      inFlight[kind] -= 1;
    });
    return emit.apply(this, arguments);
  };
}

if (process.env.REQUEST_GUARD !== 'off') install();

module.exports = {
  kindOf,
  isProbe,
  isOwnSitemapRefresh,
  isOwnPageFill,
  SITEMAP_REFRESH_USER_AGENT,
  PAGE_CACHE_FILL_HEADER,
};
