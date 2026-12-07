#!/usr/bin/env node
/**
 * The page cache's safety check (docs/ingress-replacement/PLAN.md, Phase 2,
 * "Before switching on"): every cacheable page, rendered for two visitors
 * without cookies, may differ only in what the cache rewrites per visitor: the
 * CSP nonce and Sentry's per-render trace values (frontend/src/lib/page-cache/
 * nonce.ts). Any other value that differs (a token, a per-request id, something
 * read from the visitor's IP or country) would be frozen for every visitor while
 * a copy is stored, so the page must not be cached.
 *
 * Compared: the values in the page (words, numbers, ids, URLs), not their
 * order. Next.js streams metadata and the React payload, so two renders of the
 * same page place <title>, payload rows and JSON keys in a different order;
 * that is the same page. Cloudflare's injected bot-detection script carries its
 * own per-request values and is added after the app (and its cache), so it is
 * removed first.
 *
 * With --origin, the second render goes straight to the server (no Cloudflare
 * headers such as CF-IPCountry), so country- or IP-dependent content shows.
 *
 * Usage:
 *   node infra/tests/page-cache/render-twice.mjs [--base https://hireadda.in] [--origin <server IP>] [--per-list 5]
 * Exits 1 when a page differs. Read-only: GET requests only, one at a time.
 */
import https from 'node:https';

const argv = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? fallback : argv[i + 1];
};
const BASE = opt('base', 'https://hireadda.in').replace(/\/$/, '');
const ORIGIN = opt('origin', null);
const PER_LIST = Number(opt('per-list', '5'));
const UA = 'hireadda-render-twice/1';

// Keep in step with STATIC_PAGES in frontend/src/lib/page-cache/policy.ts.
const STATIC_PAGES = [
  '/about',
  '/accessibility',
  '/contact',
  '/help',
  '/privacy',
  '/terms',
  '/cookie-policy',
  '/refund-policy',
  '/disclaimer',
  '/security',
  '/legal',
  '/community-guidelines',
  '/pricing',
  '/developers',
  '/site-map',
];

async function viaBase(path) {
  const res = await fetch(BASE + path, {
    redirect: 'manual',
    headers: { 'User-Agent': UA, Accept: 'text/html' },
  });
  return {
    status: res.status,
    location: res.headers.get('location'),
    csp: res.headers.get('content-security-policy') ?? '',
    html: await res.text(),
  };
}

/** The same request straight to the server: its certificate is checked for the site's name. */
function viaOrigin(path) {
  const url = new URL(BASE + path);
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        host: ORIGIN,
        port: 443,
        servername: url.hostname,
        path: url.pathname + url.search,
        headers: {
          Host: url.hostname,
          'User-Agent': UA,
          Accept: 'text/html',
          'Accept-Encoding': 'identity',
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () =>
          resolve({
            status: res.statusCode,
            location: res.headers.location ?? null,
            csp: res.headers['content-security-policy'] ?? '',
            html: Buffer.concat(chunks).toString('utf8'),
          }),
        );
      },
    );
    req.setTimeout(30000, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end();
  });
}

const SENTRY_META = /<meta name="(sentry-trace|baggage)" content="([^"]*)"/g;
const CLOUDFLARE_SCRIPT =
  /<script\b[^>]*>(?:(?!<\/script>)[\s\S])*__CF\$cv\$params(?:(?!<\/script>)[\s\S])*<\/script>/g;
// React's inline streaming runtime ($RC, $RS, $RV, $RT...): sent only when part of
// the page finishes after the first flush, which depends on timing. Code, not values.
const REACT_RUNTIME =
  /<script\b[^>]*>(?:(?!<\/script>)[\s\S])*\$R[A-Z]=(?:(?!<\/script>)[\s\S])*<\/script>/g;
// The search engine's relevance scores, and the "load more" cursor built from them,
// vary a little between its two nodes. They are the same for every visitor.
const SEARCH_SCORE = /(\\?"_score\\?":)-?[0-9.eE+-]+/g;
const SEARCH_CURSOR = /(\\?"nextCursor\\?":\\?")[A-Za-z0-9+/=_-]+/g;

/** What the cache stores: no nonce, no trace values; minus Cloudflare's own script. */
function normalise({ html, csp }) {
  const nonce = /'nonce-([A-Za-z0-9+/=]+)'/.exec(csp)?.[1];
  let out = (nonce ? html.split(nonce).join('NONCE') : html)
    .replace(CLOUDFLARE_SCRIPT, '')
    .replace(REACT_RUNTIME, '')
    .replace(SEARCH_SCORE, '$1SCORE')
    .replace(SEARCH_CURSOR, '$1CURSOR');
  const traces = new Set();
  for (const m of out.matchAll(SENTRY_META)) if (m[2]) traces.add(m[2]);
  for (const v of traces) out = out.split(v).join('');
  return { out, nonce };
}

/**
 * The page's values: ids, numbers, tokens, URLs, long words. Markup words (tag
 * and attribute names) and React payload row ids ("\n2c:I", "$L2c") are left
 * out, and so is how often a value repeats: streaming can emit a tag twice.
 */
function values(text) {
  const set = new Set();
  for (const [token] of text.matchAll(/[A-Za-z0-9][A-Za-z0-9_\-.:@/%+=]{3,}/g)) {
    if (/^n?[0-9a-f]{1,4}:/.test(token) || /^[LS@]?[0-9a-f]{1,4}$/.test(token)) continue;
    if (token.length < 6 || !(/[0-9]/.test(token) || token.length >= 16)) continue;
    set.add(token);
  }
  return set;
}

function difference(a, b) {
  return {
    onlyA: [...a].filter((t) => !b.has(t)).map((t) => `${t} (1st only)`),
    onlyB: [...b].filter((t) => !a.has(t)).map((t) => `${t} (2nd only)`),
  };
}

function links(html, pattern) {
  const seen = new Set();
  for (const m of html.matchAll(/href="([^"#?]+)"/g)) {
    if (pattern.test(m[1])) seen.add(m[1]);
    if (seen.size >= PER_LIST) break;
  }
  return [...seen];
}

const results = [];
const listHtml = {};

async function check(path) {
  const first = await viaBase(path);
  const second = ORIGIN ? await viaOrigin(path) : await viaBase(path);
  if (path === '/jobs' || path === '/companies') listHtml[path] = first.html;
  let ok = false;
  let note;
  let detail = null;
  const a = normalise(first);
  const b = normalise(second);
  if (first.status !== 200 || second.status !== 200) {
    note = `status ${first.status}/${second.status}${first.location ? ` -> ${first.location}` : ''}`;
  } else if (!a.nonce || !b.nonce) {
    note = 'no CSP nonce: the cache would refuse to store it';
  } else if (a.nonce === b.nonce) {
    note = 'the same nonce twice: something already caches this page';
  } else {
    const d = difference(values(a.out), values(b.out));
    ok = d.onlyA.length === 0 && d.onlyB.length === 0;
    note = ok
      ? `${first.html.length} bytes, same values`
      : `${d.onlyA.length + d.onlyB.length} values differ`;
    if (!ok) detail = [...d.onlyA, ...d.onlyB].slice(0, 8).join('  ');
  }
  results.push({ path, ok });
  console.log(`${ok ? 'SAME' : 'DIFF'}  ${path}  — ${note}`);
  if (detail) console.log(`        ${detail}`);
}

const pages = ['/', '/jobs', '/companies', ...STATIC_PAGES];
for (const path of pages) await check(path);
for (const path of links(listHtml['/jobs'] ?? '', /^\/jobs\/[^/]+$/)) await check(path);
for (const path of links(listHtml['/companies'] ?? '', /^\/companies\/[^/]+$/)) await check(path);

const failed = results.filter((r) => !r.ok);
console.log(
  `\n${results.length - failed.length} of ${results.length} pages carry the same values in both renders` +
    (ORIGIN ? ' (1st through Cloudflare, 2nd straight to the server)' : ''),
);
process.exit(failed.length ? 1 : 0);
