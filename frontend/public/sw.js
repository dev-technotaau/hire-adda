/* eslint-disable no-undef */
/**
 * Hire Adda service worker — enterprise tier.
 *
 *  Strategies:
 *    - Navigation: network-first → offline fallback (`/offline`).
 *      Uses navigation-preload to overlap SW startup + network fetch.
 *    - Static assets (images, fonts, CSS, JS, _next/static): stale-while-revalidate.
 *    - API GETs: network-first with 3s timeout → cached fallback (5min TTL).
 *    - Never cached (NEVER_CACHE_PREFIXES): the WhatsApp console's API and
 *      media, the routes that mint credentials, and the copy of someone's
 *      data. Nor any API file opened like a page (an invoice, a CV).
 *    - Font files: cache-first, immutable for 1 year.
 *
 *  Update lifecycle:
 *    - Versioned cache keys with bump-on-deploy (CACHE_VERSION).
 *    - On install: pre-cache critical assets, skip waiting.
 *    - On activate: clean every cache that's not in the current set,
 *      claim clients, register navigation preload.
 *    - On message {type: 'SKIP_WAITING'}: force update on user click.
 *
 *  Background sync:
 *    - 'sync-applications': retries failed POSTs to /api/v1/candidates/jobs/.../apply.
 *    - 'sync-saves': retries failed save-job actions.
 *    - 'sync-analytics': retries Sentry/GA beacons buffered while offline.
 *
 *  Periodic background sync:
 *    - 'periodic-jobs-fresh': pre-warms /api/v1/public/jobs cache once a day
 *      so users open the app to fresh listings even after offline stretches.
 *
 *  Push notifications:
 *    - Every browser notification is standard Web Push, handled here (the
 *      backend's notification.service dispatchWebPush). No Firebase
 *      messaging in the browser since 11 Nov 2026.
 */

const CACHE_VERSION = 'v8';
const CACHE_PREFIX = 'ha-';

const PAGE_CACHE = `${CACHE_PREFIX}pages-${CACHE_VERSION}`;
const STATIC_CACHE = `${CACHE_PREFIX}static-${CACHE_VERSION}`;
const IMAGE_CACHE = `${CACHE_PREFIX}images-${CACHE_VERSION}`;
const FONT_CACHE = `${CACHE_PREFIX}fonts-${CACHE_VERSION}`;
const API_CACHE = `${CACHE_PREFIX}api-${CACHE_VERSION}`;

const ALL_CACHES = [PAGE_CACHE, STATIC_CACHE, IMAGE_CACHE, FONT_CACHE, API_CACHE];

const OFFLINE_URL = '/offline';

const PRECACHE_ASSETS = [
  '/',
  '/offline',
  '/icons/logo.svg',
  '/web-app-manifest-192x192.png',
  '/web-app-manifest-512x512.png',
];

// LRU-style cap per cache. Limits are tuned to typical browser quota
// (~50MB available per origin in older Safari; modern browsers >100MB).
const CACHE_LIMITS = {
  [PAGE_CACHE]: 30,
  [STATIC_CACHE]: 80,
  [IMAGE_CACHE]: 60,
  [FONT_CACHE]: 12,
  [API_CACHE]: 50,
};

/* ── Helpers ────────────────────────────────────────────────────────── */

/**
 * The offline essentials never go to make room: they are the first in their
 * cache, so they were the first dropped, and after 30 pages a visitor without a
 * connection got the browser's own error instead of our page (25 Dec 2026).
 */
const ESSENTIALS = new Set(PRECACHE_ASSETS.map((path) => new URL(path, self.location.origin).href));
/** The offline page's style files, the only ones kept with the pages (keepOfflinePage) */
const isKeptStyle = (cacheName, url) => cacheName === PAGE_CACHE && url.endsWith('.css');

async function trimCache(cacheName, maxItems) {
  try {
    const cache = await caches.open(cacheName);
    const keys = (await cache.keys()).filter(
      (key) => !ESSENTIALS.has(key.url) && !isKeptStyle(cacheName, key.url),
    );
    if (keys.length <= maxItems) return;
    // Drop the oldest entries (first-inserted = first-key).
    const overflow = keys.length - maxItems;
    for (let i = 0; i < overflow; i++) {
      await cache.delete(keys[i]);
    }
  } catch {
    /* cache may be inaccessible during shutdown — ignore */
  }
}

function fetchWithTimeout(request, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    fetch(request).then(
      (res) => {
        clearTimeout(timer);
        resolve(res);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

// API paths that produce content on-demand (Puppeteer-rendered PDFs,
// long-running parse jobs, etc.) MUST bypass the SW cache + timeout.
// They legitimately take longer than the default 8s budget — wrapping
// them in handleApi causes the SW to time-out, return a synthetic 503
// ("Request failed and no cache is available."), and surface a confusing
// toast even though the backend is healthy and would respond in
// 4-30 seconds.
//
// Matched as a substring on `url.pathname`. Add to this list when
// introducing a new long-running GET. POST/PUT/DELETE never go through
// handleApi anyway (isApiGet filters on method).
const SLOW_API_PATH_FRAGMENTS = [
  '/resume/generate',
  '/resume/parse',
  '/resume/parsed',
  '/invoices/', // /invoices/:id/pdf etc.
  '/billing/invoices/',
  '/pdf', // generic catch-all for any other PDF render endpoint
  '/export', // CSV / Excel export endpoints
  '/download',
];

// Never cached, whatever the request is for. From the WhatsApp Cloud Module
// (13 Nov 2026 resync): its console found conversations, contact records and
// customer media sitting in Cache Storage after the operator had gone. Sign-out
// clears every cache here (CLEAR_CACHES below), but a session that just ends
// (a closed laptop, an expired sign-in) never signs out, and an offline copy of
// a customer's chat isn't worth leaving readable on the machine.
//   - The WhatsApp console's API, media included: the inbox shows attachments
//     as <img src="/api/proxy/super-admin/whatsapp/media/:id">.
//   - Routes that mint credentials (socket ticket, Firebase token, CSRF token):
//     a stale one is no use offline, and a stored one is a credential at rest.
const NEVER_CACHE_PREFIXES = [
  '/api/proxy/super-admin/whatsapp/',
  '/api/auth/socket-token',
  '/api/auth/firebase-token',
  '/api/csrf-token',
  // Whether a copy of their data is ready, and the copy itself
  '/api/proxy/auth/me/data-export/',
];

function neverCached(url) {
  return NEVER_CACHE_PREFIXES.some((prefix) => url.pathname.startsWith(prefix));
}

function isApiGet(req) {
  if (req.method !== 'GET') return false;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return false;
  if (!url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/v1/')) return false;
  // Bypass slow generation endpoints — let them hit the network directly
  // so the SW never times them out.
  for (const frag of SLOW_API_PATH_FRAGMENTS) {
    if (url.pathname.includes(frag)) return false;
  }
  return true;
}

function isStaticAsset(req) {
  return (
    req.destination === 'style' ||
    req.destination === 'script' ||
    req.url.includes('/_next/static/')
  );
}

function isImageAsset(req) {
  return req.destination === 'image';
}

function isFontAsset(req) {
  return req.destination === 'font';
}

/* ── Install ───────────────────────────────────────────────────────── */

/**
 * Put the offline essentials in the page cache, one at a time. From the WhatsApp
 * Cloud Module: `cache.addAll()` is all-or-nothing, so one missing asset failed
 * the whole install (nothing cached, the offline page included) and the browser
 * retried it on every load. A redirected response is skipped as well: one can't
 * be served for a navigation, so caching it is worse than caching none.
 */
async function precache() {
  const cache = await caches.open(PAGE_CACHE);
  await Promise.all(
    PRECACHE_ASSETS.map(async (url) => {
      try {
        if (url === OFFLINE_URL) return await keepOfflinePage(cache);
        const res = await fetch(url, { cache: 'reload' });
        if (!res.ok || res.redirected) return;
        await cache.put(url, res);
      } catch {
        // A missing or unreachable asset must never fail the install
      }
    }),
  );
}

/**
 * The offline page with the style files it names (25 Dec 2026). A later release
 * has other ones, and the static cache soon drops these: the page would be left
 * without any styles.
 */
async function keepOfflinePage(cache) {
  const page = await fetch(OFFLINE_URL, { cache: 'reload' });
  if (!page.ok || page.redirected) return;
  const html = await page.clone().text();
  const styles = [...new Set(html.match(/\/_next\/static\/[^"'\\\s]+\.css/g) ?? [])];
  await Promise.all(
    styles.map(async (url) => {
      const style = await fetch(url);
      if (style.ok) await cache.put(url, style);
    }),
  );
  await cache.put(OFFLINE_URL, page);
  // The ones of the copy before
  for (const { url } of await cache.keys()) {
    if (isKeptStyle(PAGE_CACHE, url) && !styles.includes(new URL(url).pathname)) {
      await cache.delete(url);
    }
  }
}

/** A week: this file seldom changes, so the copy would stay as it was on someone's first visit */
const OFFLINE_PAGE_LASTS = 7 * 24 * 60 * 60 * 1000;

async function renewOfflinePage() {
  const cache = await caches.open(PAGE_CACHE);
  const kept = await cache.match(OFFLINE_URL);
  const from = kept ? Date.parse(kept.headers.get('date') ?? '') : 0;
  // No date on it: left as it is, rather than fetched again for every page
  if (Date.now() - from > OFFLINE_PAGE_LASTS) await keepOfflinePage(cache);
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache());
  // Activate the new SW as soon as install completes — combined with
  // clientsClaim + skipWaiting message support, users get fresh code on
  // next reload without a 24h SW-update wait.
  self.skipWaiting();
});

/* ── Activate ──────────────────────────────────────────────────────── */

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Clean any cache that doesn't match the current version set.
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith(CACHE_PREFIX) && !ALL_CACHES.includes(k))
          .map((k) => caches.delete(k)),
      );

      // What a worker from before NEVER_CACHE_PREFIXES cached under it. The
      // caches keep their names across that change, so nothing else would
      // remove these entries before sign-out or eviction.
      await Promise.all(
        [API_CACHE, IMAGE_CACHE].map(async (name) => {
          try {
            const cache = await caches.open(name);
            const keys = await cache.keys();
            await Promise.all(
              keys.filter((req) => neverCached(new URL(req.url))).map((req) => cache.delete(req)),
            );
          } catch {
            /* a cache that can't be opened has nothing to purge */
          }
        }),
      );

      // Navigation preload — start the network fetch in parallel with
      // SW startup so the navigation isn't bottlenecked on SW boot
      // (~50-200ms savings on cold loads).
      if (self.registration.navigationPreload) {
        try {
          await self.registration.navigationPreload.enable();
        } catch {
          /* not all browsers support this; proceed without */
        }
      }

      await self.clients.claim();
    })(),
  );
});

/* ── Message handler — manual update, cache-clear ──────────────────── */

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING' || event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (event.data?.type === 'CLEAR_CACHES') {
    // Sign-out (hooks/use-auth.ts): what this browser kept of the account goes —
    // signed-in API reads, pages, images — and the offline page is put back.
    event.waitUntil(
      caches
        .keys()
        .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
        .then(() => precache())
        .catch(() => {}),
    );
  }
});

/* ── Fetch — strategy router ───────────────────────────────────────── */

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Bail on non-GET, non-http(s), and cross-origin requests.
  if (request.method !== 'GET') return;
  if (!request.url.startsWith('http')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Before every strategy below: a WhatsApp attachment is an API GET to the
  // first branch and an image to a later one, so leaving it out of one branch
  // alone would still cache it.
  if (neverCached(url)) return;

  // An API address opened like a page is a file: an invoice, a CV, a copy of
  // someone's data (23 Dec 2026). It goes straight to the browser: kept with
  // the pages, it stayed on a shared computer until someone signed out.
  if (request.mode === 'navigate' && url.pathname.startsWith('/api/')) return;

  // Navigation — network-first, fallback to offline.
  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(event));
    return;
  }

  // API GETs — network-first with 3s timeout, fallback to cache.
  if (isApiGet(request)) {
    event.respondWith(handleApi(request));
    return;
  }

  // Fonts — cache-first (immutable for 1 year).
  if (isFontAsset(request)) {
    event.respondWith(handleFont(request));
    return;
  }

  // Images — stale-while-revalidate.
  if (isImageAsset(request)) {
    event.respondWith(handleImage(request));
    return;
  }

  // Static assets (CSS, JS, _next/static/*) — stale-while-revalidate.
  if (isStaticAsset(request)) {
    event.respondWith(handleStatic(request));
    return;
  }
});

async function handleNavigation(event) {
  // Try the navigation-preload fetch first if available.
  let preloadResponse;
  try {
    preloadResponse = await event.preloadResponse;
  } catch {
    preloadResponse = undefined;
  }

  const networkPromise = (async () => {
    if (preloadResponse) return preloadResponse;
    return fetch(event.request);
  })();

  try {
    const response = await networkPromise;
    if (response && response.ok) {
      const clone = response.clone();
      caches
        .open(PAGE_CACHE)
        .then((cache) => cache.put(event.request, clone))
        .then(() => trimCache(PAGE_CACHE, CACHE_LIMITS[PAGE_CACHE]))
        .catch(() => {});
      event.waitUntil(renewOfflinePage().catch(() => {}));
    }
    return response;
  } catch {
    const cached = await caches.match(event.request);
    if (cached) return cached;
    const offline = await caches.match(OFFLINE_URL);
    if (offline) return offline;
    return Response.error();
  }
}

async function handleApi(request) {
  const cache = await caches.open(API_CACHE);
  try {
    // 8s timeout for list/read GETs that go through handleApi. Slow
    // generation endpoints are excluded upstream in isApiGet (see
    // SLOW_API_PATH_FRAGMENTS) so this budget only needs to cover
    // normal read endpoints. Previous 3s was too tight: any backend
    // pod under load (cold cache, post-rollout warm-up) would time out
    // and the SW would return a synthetic 503 even though the real
    // response was on its way.
    const fresh = await fetchWithTimeout(request, 8_000);
    // Only cache complete (200) responses. Range/streamed media replies are 206
    // (Partial Content), which the Cache API refuses to store ("Partial response
    // (status code 206) is unsupported") — skip them to avoid the uncaught error.
    if (fresh && fresh.status === 200) {
      cache.put(request, fresh.clone()).then(() => trimCache(API_CACHE, CACHE_LIMITS[API_CACHE]));
    }
    return fresh;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    return new Response(
      JSON.stringify({ error: 'offline', message: 'Request failed and no cache is available.' }),
      {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      },
    );
  }
}

async function handleFont(request) {
  const cache = await caches.open(FONT_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const fresh = await fetch(request);
    if (fresh && fresh.ok) {
      cache.put(request, fresh.clone()).then(() => trimCache(FONT_CACHE, CACHE_LIMITS[FONT_CACHE]));
    }
    return fresh;
  } catch {
    return cached || Response.error();
  }
}

async function handleImage(request) {
  const cache = await caches.open(IMAGE_CACHE);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((res) => {
      if (res && res.ok) {
        cache
          .put(request, res.clone())
          .then(() => trimCache(IMAGE_CACHE, CACHE_LIMITS[IMAGE_CACHE]));
      }
      return res;
    })
    .catch(() => cached);
  return cached || network;
}

async function handleStatic(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((res) => {
      if (res && res.ok) {
        cache
          .put(request, res.clone())
          .then(() => trimCache(STATIC_CACHE, CACHE_LIMITS[STATIC_CACHE]));
      }
      return res;
    })
    // The offline page's style files are kept with the pages
    .catch(() => cached || caches.match(request).then((kept) => kept || Response.error()));
  return cached || network;
}

/* ── Background Sync ───────────────────────────────────────────────── */

self.addEventListener('sync', (event) => {
  if (event.tag === 'sync-applications') {
    event.waitUntil(replayQueue('applications'));
  } else if (event.tag === 'sync-saves') {
    event.waitUntil(replayQueue('saves'));
  } else if (event.tag === 'sync-analytics') {
    event.waitUntil(replayQueue('analytics'));
  }
});

/**
 * Background-sync replay loop. The page-level code stores failed POST
 * payloads in IndexedDB under `ha-sync-queue` keyed by tag. This handler
 * drains them when connectivity returns. Implementation is intentionally
 * minimal: it only tells the open pages to replay.
 *
 * (src/lib/offline-queue.ts is not that page code: it is the WhatsApp
 * composer's outbox, which the inbox page drains itself on `online`.
 * Replaying a send from here would mean rebuilding the CSRF header the API
 * client attaches, and Background Sync is Chromium-only.)
 */
async function replayQueue(tag) {
  // Lazy IDB open — postMessage to clients lets the page-level helper
  // do the actual replay so we don't duplicate the fetch logic here.
  const clients = await self.clients.matchAll({ includeUncontrolled: true });
  for (const client of clients) {
    client.postMessage({ type: 'REPLAY_SYNC_QUEUE', tag });
  }
}

/* ── Periodic Background Sync ──────────────────────────────────────── */

self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'periodic-jobs-fresh') {
    event.waitUntil(prewarmJobs());
  }
});

async function prewarmJobs() {
  try {
    const cache = await caches.open(API_CACHE);
    const res = await fetch('/api/v1/public/jobs?limit=20&page=1', {
      // user-agent quirk: some cached fetches respect cache-control;
      // bypass for periodic warming.
      cache: 'reload',
    });
    if (res && res.ok) {
      await cache.put('/api/v1/public/jobs?limit=20&page=1', res.clone());
    }
  } catch {
    /* offline or 5xx — caller's next live fetch will catch up */
  }
}

/* ── Push notifications (Web Push) ─────────────────────────────────── */

/**
 * Safari, and every browser on iPhone and iPad (all WebKit), ends a push
 * subscription when a push shows no notification, so there one is always
 * shown. Chromium and Firefox let a site skip it while it's on screen.
 */
function mustShowEveryPush() {
  const ua = (self.navigator && self.navigator.userAgent) || '';
  if (/iPhone|iPad|iPod/.test(ua)) return true;
  return /AppleWebKit/.test(ua) && !/(Chrome|Chromium|Edg|OPR|SamsungBrowser)\//.test(ua);
}

/** A tab of this site the person is looking at right now, if any. */
function focusedTab() {
  return self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then((tabs) => tabs.find((tab) => tab.focused && tab.visibilityState === 'visible') || null);
}

self.addEventListener('push', (event) => {
  if (!event.data) return;
  let payload;
  try {
    payload = event.data.json();
  } catch {
    payload = { title: 'Hire Adda', body: event.data.text() };
  }
  const title = payload.title || 'Hire Adda';
  // The page to open: `data.url` (the backend's link); `url` at the top level
  // is how pushes sent before 11 Nov 2026 carried it.
  const data = payload.data || (payload.url ? { url: payload.url } : {});
  const options = {
    body: payload.body || '',
    icon: payload.icon || '/icon-192x192.png',
    badge: payload.badge || '/icon-72x72.png',
    data,
    requireInteraction: !!payload.requireInteraction,
    actions: payload.actions || [],
  };
  // One tag per notification (the backend sends its id). Until 11 Nov 2026
  // every push shared one 'default' tag, so each replaced the one before.
  if (payload.tag) options.tag = payload.tag;

  event.waitUntil(
    focusedTab().then((tab) => {
      // The person is on Hire Adda: the page shows it as a pop-up instead of a
      // second, system notification
      if (tab && !mustShowEveryPush()) {
        tab.postMessage({ type: 'PUSH_RECEIVED', title, body: options.body, url: data.url || '/' });
        return undefined;
      }
      return self.registration.showNotification(title, options);
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  // A page of this site only: the backend sends app paths ('/employer/jobs/1')
  let target;
  try {
    target = new URL(
      (event.notification.data && event.notification.data.url) || '/',
      self.location.origin,
    );
  } catch {
    target = new URL('/', self.location.origin);
  }
  if (target.origin !== self.location.origin) target = new URL('/', self.location.origin);
  const url = target.href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url === url && 'focus' in client) {
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
