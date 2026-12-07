/**
 * Page cache inside the website (docs/ingress-replacement/PLAN.md, Phase 2).
 *
 * Public pages that are the same for every visitor are rendered once with a
 * placeholder CSP nonce, kept in this process's memory for a short time, and
 * served to every later visitor with a fresh nonce: no render, no API, search
 * or database work. The security level stays exactly as it is (one nonce per
 * response).
 *
 * proxy.ts calls answerFromPageCache() only after its own redirects (a
 * signed-in visitor on "/" still goes to their dashboard). Anything unusual
 * falls back to the normal render: a fill that fails, times out, sets a cookie
 * or holds no placeholder is simply not used. Off unless
 * PAGE_CACHE_ENABLED=true.
 *
 * A fill is an HTTP request from this process to itself, marked with
 * `x-page-cache-fill` (a digest of BFF_SECRET); proxy.ts answers it with the
 * placeholder nonce and no cache. The front door strips that header from
 * outside requests too.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import { NextResponse, type NextRequest } from 'next/server';
import { freshNonce, prepareBody, withNonce, type PreparedBody } from './nonce';
import { eligibility, parseGroups, parseHosts, type PageCacheGroup } from './policy';
import { pageCacheStats, pageStore, type StoredPage } from './store';

export { PLACEHOLDER_NONCE } from './nonce';

export const FILL_HEADER = 'x-page-cache-fill';

interface PageCacheConfig {
  groups: Set<PageCacheGroup>;
  hosts: Set<string>;
  maxBytes: number;
  maxPageBytes: number;
  timeoutMs: number;
  port: number;
  token: string;
}

let tokenFor: { secret: string; token: string } | null = null;

function fillToken(): string | null {
  const secret = process.env.BFF_SECRET;
  if (!secret) return null;
  if (tokenFor?.secret !== secret) {
    tokenFor = {
      secret,
      token: createHash('sha256').update(`${secret}:page-cache-fill`).digest('hex'),
    };
  }
  return tokenFor.token;
}

const int = (raw: string | undefined, fallback: number, min: number, max: number) => {
  const n = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

function config(): PageCacheConfig | null {
  if (process.env.PAGE_CACHE_ENABLED !== 'true') return null;
  const token = fillToken();
  if (!token) return null;
  const groups = parseGroups(process.env.PAGE_CACHE_GROUPS ?? 'all');
  if (!groups.size) return null;
  return {
    groups,
    hosts: parseHosts(process.env.PAGE_CACHE_HOSTS),
    maxBytes: int(process.env.PAGE_CACHE_MAX_MB, 128, 8, 1024) * 1024 * 1024,
    maxPageBytes: int(process.env.PAGE_CACHE_MAX_PAGE_KB, 4096, 64, 16384) * 1024,
    timeoutMs: int(process.env.PAGE_CACHE_FILL_TIMEOUT_MS, 15000, 1000, 60000),
    port: int(process.env.PORT, 3000, 1, 65535),
    token,
  };
}

/** True for this process's own fill requests (constant-time check). */
export function isPageCacheFill(request: NextRequest): boolean {
  const sent = request.headers.get(FILL_HEADER);
  if (!sent) return false;
  const token = fillToken();
  if (!token || sent.length !== token.length) return false;
  return timingSafeEqual(Buffer.from(sent), Buffer.from(token));
}

/** Rebuilt for every visitor, or meaningless on a replay. */
const NOT_REPLAYED = new Set([
  'content-security-policy',
  'reporting-endpoints',
  'x-nonce',
  'set-cookie',
  'date',
  'content-length',
  'content-encoding',
  'transfer-encoding',
  'connection',
  'keep-alive',
  'x-page-cache',
]);

function replayable(raw: string[]): [string, string][] {
  const out: [string, string][] = [];
  for (let i = 0; i < raw.length; i += 2) {
    const name = raw[i].toLowerCase();
    if (NOT_REPLAYED.has(name) || name.startsWith('x-middleware-')) continue;
    out.push([name, raw[i + 1]]);
  }
  return out;
}

interface InnerResponse {
  status: number;
  rawHeaders: string[];
  body: Buffer;
}

/** The page rendered by this process for no one in particular. */
function renderForCache(host: string, path: string, cfg: PageCacheConfig): Promise<InnerResponse> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: cfg.port,
        path,
        method: 'GET',
        setHost: false,
        headers: {
          Host: host,
          [FILL_HEADER]: cfg.token,
          'X-Forwarded-Host': host,
          'X-Forwarded-Proto': 'https',
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Encoding': 'identity',
          'User-Agent': 'hireadda-page-cache/1',
        },
        timeout: cfg.timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (c: Buffer) => {
          size += c.length;
          if (size > cfg.maxPageBytes) {
            req.destroy(new Error('page too large'));
            return;
          }
          chunks.push(c);
        });
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            rawHeaders: res.rawHeaders,
            body: Buffer.concat(chunks),
          }),
        );
        res.on('error', reject);
      },
    );
    req.on('timeout', () => req.destroy(new Error('fill timed out')));
    req.on('error', reject);
    req.end();
  });
}

interface Passthrough {
  status: number;
  headers: [string, string][];
  prepared: PreparedBody | null;
}

function header(raw: string[], name: string): string | undefined {
  for (let i = 0; i < raw.length; i += 2) if (raw[i].toLowerCase() === name) return raw[i + 1];
  return undefined;
}

export interface PageCacheContext {
  framable: boolean;
  /** CSP, Reporting-Endpoints and x-nonce for a nonce (proxy.ts). */
  securityHeaders: (nonce: string, framable: boolean) => Record<string, string>;
}

function respond(
  page: { status: number; headers: [string, string][]; prepared: PreparedBody | null },
  label: 'HIT' | 'MISS',
  ctx: PageCacheContext,
): NextResponse {
  const nonce = freshNonce();
  const headers = new Headers();
  for (const [name, value] of page.headers) headers.append(name, value);
  for (const [name, value] of Object.entries(ctx.securityHeaders(nonce, ctx.framable)))
    headers.set(name, value);
  headers.set('x-page-cache', label);
  const body = page.prepared ? withNonce(page.prepared, nonce) : null;
  return new NextResponse(body, { status: page.status, headers });
}

/**
 * A cached or freshly filled answer for this page request, or null to render
 * it the normal way.
 */
export async function answerFromPageCache(
  request: NextRequest,
  ctx: PageCacheContext,
): Promise<NextResponse | null> {
  const cfg = config();
  if (!cfg) return null;
  const stats = pageCacheStats();
  if (ctx.framable) {
    stats.events.bypass += 1;
    return null;
  }
  const host = request.headers.get('host') ?? request.nextUrl.host;
  const verdict = eligibility(
    {
      method: request.method,
      host,
      pathname: request.nextUrl.pathname,
      searchParams: request.nextUrl.searchParams,
      hasHeader: (name) => request.headers.has(name),
      hasCookie: (name) => request.cookies.has(name),
    },
    cfg.groups,
    cfg.hosts,
  );
  if (!verdict.cacheable) {
    stats.events.bypass += 1;
    return null;
  }

  const store = pageStore(cfg.maxBytes, cfg.maxPageBytes);
  const hit = store.get(verdict.key);
  if (hit) {
    stats.events.hit += 1;
    return respond({ status: hit.status, headers: hit.headers, prepared: hit }, 'HIT', ctx);
  }

  stats.events.miss += 1;
  let passthrough: Passthrough | null = null;
  let stored: StoredPage | null = null;
  try {
    stored = await store.fill(verdict.key, async () => {
      const inner = await renderForCache(
        host,
        `${request.nextUrl.pathname}${verdict.renderSearch}`,
        cfg,
      );
      const headers = replayable(inner.rawHeaders);
      const contentType = header(inner.rawHeaders, 'content-type') ?? '';
      const setsCookie = header(inner.rawHeaders, 'set-cookie') !== undefined;
      if (setsCookie) {
        stats.events.not_stored += 1;
        return null;
      }
      if (inner.status >= 300 && inner.status < 400) {
        passthrough = { status: inner.status, headers, prepared: null };
        stats.events.not_stored += 1;
        return null;
      }
      const prepared = contentType.startsWith('text/html')
        ? prepareBody(inner.body.toString('utf8'))
        : null;
      if (!prepared) {
        stats.events.not_stored += 1;
        return null;
      }
      if (inner.status !== 200) {
        passthrough = { status: inner.status, headers, prepared };
        stats.events.not_stored += 1;
        return null;
      }
      const now = Date.now();
      const page: StoredPage = {
        ...prepared,
        status: 200,
        headers,
        storedAt: now,
        expiresAt: now + verdict.ttlSeconds * 1000,
      };
      if (store.set(verdict.key, page)) stats.events.store += 1;
      return page;
    });
  } catch {
    stats.events.fill_error += 1;
    return null;
  }
  if (stored)
    return respond(
      { status: stored.status, headers: stored.headers, prepared: stored },
      'MISS',
      ctx,
    );
  const p = passthrough as Passthrough | null;
  if (p) return respond(p, 'MISS', ctx);
  return null;
}
