/**
 * A page as Markdown for an agent that asks for it (Accept: text/markdown,
 * lib/agent/accept.ts), answered from proxy.ts (8 Dec 2026).
 *
 * The page is rendered by this process for no one in particular: exactly as
 * a signed-out visitor gets it, with no cookies and no sign-in, whoever asks.
 * The Markdown can hold nothing the public HTML doesn't, and one copy serves
 * every agent. Then it is converted (lib/agent/html/to-markdown.ts).
 *
 * - The render is an HTTP request from this process to itself, like the page
 *   cache's fills, carrying the agent's address as X-Real-IP: request-guard.cjs
 *   charges it to the agent, not to the 127.0.0.1 budget the fills share.
 *   It asks for HTML, so it can't come back here.
 * - Copies are kept in memory for a short while (the page cache's time for
 *   the page's group, else AGENT_MARKDOWN_TTL_SECONDS), AGENT_MARKDOWN_CACHE_MB
 *   in all, never a free-text search's page. One render serves everyone who
 *   asks for the page at the same moment.
 * - At most AGENT_MARKDOWN_CONCURRENCY renders at once. Past that, or when a
 *   render fails, times out, is too big or isn't HTML, the answer is null and
 *   proxy.ts serves the HTML page as usual. The guard's 429 and 503 pass on.
 * - A redirect passes on as one. An error page (404, 500) is converted and
 *   keeps its status. Only a 200 is kept.
 * - Answers carry Vary: Accept, an ETag (If-None-Match answers 304), the
 *   token estimate and Content-Signal, and never set a cookie.
 * - And the page's own indexing rules (8 Dec 2026): its robots meta tags and
 *   X-Robots-Tag merged (lib/agent/robots.ts) into X-Robots-Tag, which Next
 *   writes over next.config.ts's site-wide "index, follow"; for a page that
 *   keeps search engines out, Content-Signal says no to search, AI answers
 *   and training; and Link names the page's canonical address. Without them
 *   the Markdown copy of a noindex page said "index, follow".
 * - Content-Usage beside Content-Signal (9 Dec 2026): the same choices in the
 *   IETF's AI-preferences vocabulary (lib/agent/site.ts CONTENT_USAGE).
 * - At its own address too (9 Dec 2026, lib/agent/markdown-alias.ts): /about.md
 *   is the Markdown of /about, whatever the Accept. There a busy pod answers
 *   503 and a page that can't be read as Markdown 404, as the HTML page has
 *   no place at a .md address; and a redirect leads to the .md of where the
 *   page went, so the agent stays in Markdown.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import { NextResponse, type NextRequest } from 'next/server';
import {
  FREE_TEXT_PARAM,
  GROUP_TTL_SECONDS,
  groupFor,
  TRACKING_PARAM,
} from '@/lib/page-cache/policy';
import { prefersMarkdown } from './accept';
import { htmlToMarkdown } from './html/to-markdown';
import { markdownTokens } from './markdown';
import { agentMarkdownStats, markdownStore } from './markdown-store';
import { hasMarkdownCopy, markdownAliasOf } from './markdown-alias';
import {
  AGENT_ANSWER_CSP,
  agentInfo,
  agentMarkdownOn,
  CONTENT_SIGNAL,
  CONTENT_SIGNAL_NOINDEX,
  CONTENT_USAGE,
  CONTENT_USAGE_NOINDEX,
  siteOrigin,
} from './site';
import { visitorOf } from './visitor';
import { recordAgentEvent, since, type AgentEventInput } from './traffic';

/** Marks this process's own renders for Markdown (request metrics count them apart) */
export const MARKDOWN_RENDER_HEADER = 'x-agent-markdown-render';

/** The most HTML a page may be (Cloudflare's limit for the same feature) */
const MAX_HTML_BYTES = 6 * 1024 * 1024;
/** Kept copies: the longest time, and the biggest page */
const MAX_TTL_SECONDS = 600;
const MAX_ENTRY_BYTES = 2 * 1024 * 1024;
/** More query parameters than this: not kept */
const MAX_PARAMS = 8;

const int = (raw: string | undefined, fallback: number, min: number, max: number) => {
  const n = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

function settings() {
  return {
    ttlSeconds: int(process.env.AGENT_MARKDOWN_TTL_SECONDS, 120, 0, MAX_TTL_SECONDS),
    maxBytes: int(process.env.AGENT_MARKDOWN_CACHE_MB, 32, 0, 512) * 1024 * 1024,
    concurrency: int(process.env.AGENT_MARKDOWN_CONCURRENCY, 4, 1, 32),
    timeoutMs: int(process.env.AGENT_MARKDOWN_TIMEOUT_MS, 15000, 1000, 60000),
    port: int(process.env.PORT, 3000, 1, 65535),
  };
}

let tokenFor: { secret: string; token: string } | null = null;

/** The render mark's value: a digest of BFF_SECRET (never the secret itself) */
function renderToken(): string {
  const secret = process.env.BFF_SECRET || 'hireadda-markdown-render';
  if (tokenFor?.secret !== secret) {
    tokenFor = {
      secret,
      token: createHash('sha256').update(`${secret}:agent-markdown-render`).digest('hex'),
    };
  }
  return tokenFor.token;
}

/** True for this process's own Markdown renders (constant-time check). */
export function isMarkdownRender(request: NextRequest): boolean {
  const sent = request.headers.get(MARKDOWN_RENDER_HEADER);
  if (!sent) return false;
  const token = renderToken();
  return sent.length === token.length && timingSafeEqual(Buffer.from(sent), Buffer.from(token));
}

/**
 * Whether proxy.ts should answer this request as Markdown: a GET or HEAD for
 * a page (not a file, API call or Next's own request) that names
 * text/markdown in its Accept and doesn't weigh HTML higher.
 */
export function wantsMarkdownPage(request: NextRequest): boolean {
  if (!agentMarkdownOn()) return false;
  if (request.method !== 'GET' && request.method !== 'HEAD') return false;
  if (!prefersMarkdown(request.headers.get('accept'))) return false;
  if (isMarkdownRender(request)) return false;
  const { pathname } = request.nextUrl;
  if (pathname.startsWith('/_next') || pathname.startsWith('/api') || pathname.includes('.')) {
    return false;
  }
  return !['rsc', 'next-router-prefetch', 'next-router-state-tree', 'next-action'].some((h) =>
    request.headers.has(h),
  );
}

/** The page's query in a fixed order, tracking parameters left out, and whether it may be kept. */
export function markdownQuery(params: URLSearchParams): { search: string; keep: boolean } {
  const kept: [string, string][] = [];
  let keep = true;
  for (const [name, value] of params) {
    if (TRACKING_PARAM.test(name)) continue;
    if (FREE_TEXT_PARAM.test(name) && value.trim() !== '') keep = false;
    kept.push([name, value]);
  }
  if (kept.length > MAX_PARAMS) keep = false;
  kept.sort(([a, av], [b, bv]) => (a === b ? (av < bv ? -1 : av > bv ? 1 : 0) : a < b ? -1 : 1));
  return { search: kept.length > 0 ? `?${new URLSearchParams(kept).toString()}` : '', keep };
}

/** How long a page's Markdown is kept: its page-cache group's time, else the default */
function ttlFor(pathname: string, fallback: number): number {
  const group = groupFor(pathname);
  return Math.min(MAX_TTL_SECONDS, group ? GROUP_TTL_SECONDS[group] : fallback);
}

interface Rendered {
  status: number;
  rawHeaders: string[];
  body: Buffer;
}

function header(raw: string[], name: string): string | undefined {
  for (let i = 0; i < raw.length; i += 2) if (raw[i].toLowerCase() === name) return raw[i + 1];
  return undefined;
}

/** Every value a header came with (X-Robots-Tag may come more than once) */
function headerValues(raw: string[], name: string): string[] {
  const values: string[] = [];
  for (let i = 0; i < raw.length; i += 2)
    if (raw[i].toLowerCase() === name) values.push(raw[i + 1]);
  return values;
}

/** The page as a signed-out visitor gets it, rendered by this process. */
function renderPage(
  host: string,
  path: string,
  visitor: string | null,
  cfg: ReturnType<typeof settings>,
): Promise<Rendered> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = {
      Host: host,
      'X-Forwarded-Host': host,
      'X-Forwarded-Proto': 'https',
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Encoding': 'identity',
      'User-Agent': 'hireadda-markdown/1',
      [MARKDOWN_RENDER_HEADER]: renderToken(),
    };
    if (visitor) {
      headers['X-Real-IP'] = visitor;
      headers['X-Forwarded-For'] = visitor;
    }
    const req = http.request(
      {
        host: '127.0.0.1',
        port: cfg.port,
        path,
        method: 'GET',
        setHost: false,
        headers,
        timeout: cfg.timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_HTML_BYTES) {
            req.destroy(new Error('page too large'));
            return;
          }
          chunks.push(chunk);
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
    req.on('timeout', () => req.destroy(new Error('render timed out')));
    req.on('error', reject);
    req.end();
  });
}

interface Answer {
  status: number;
  /** The Markdown, or null for a redirect */
  body: Buffer | null;
  etag: string | null;
  tokens: number;
  location?: string;
  retryAfter?: string;
  /** The page's indexing rules as one X-Robots-Tag value, if it has any */
  robots: string | null;
  /** Whether the page keeps search engines out */
  noindex: boolean;
  /** The canonical address the page names */
  canonical: string | null;
  /** The page's HTML, in bytes, when it was converted (the dashboard's token savings) */
  htmlBytes?: number;
}

/** Why a page couldn't be answered as Markdown (the AI agents dashboard's fallback reasons) */
export type FallbackReason =
  | 'busy'
  | 'too_large'
  | 'timeout'
  | 'not_html'
  | 'no_location'
  | 'render_failed';

/** A render that came to nothing, and why */
interface Fallback {
  fallback: FallbackReason;
}

const isFallback = (value: Answer | Fallback): value is Fallback => 'fallback' in value;

/** Why a render threw: too big, too slow, or anything else */
function reasonOf(error: unknown): FallbackReason {
  const message = error instanceof Error ? error.message : '';
  if (message === 'page too large') return 'too_large';
  if (message === 'render timed out') return 'timeout';
  return 'render_failed';
}

/** How an answer went, as the AI agents dashboard counts it */
function outcomeOf(answer: Answer, request: NextRequest, state: 'HIT' | 'MISS'): string {
  if (answer.status === 200 && answer.etag && notModified(request, answer.etag)) {
    return 'not_modified';
  }
  if (answer.status >= 300 && answer.status < 400) return 'redirect';
  if (answer.status === 429) return 'rate_limited';
  if (answer.status === 503) return 'busy';
  if (answer.status !== 200) return 'error_page';
  return state === 'HIT' ? 'cached' : 'rendered';
}

/** For a note of our own (a redirect, a busy pod): never a page to index */
const NOTE_RULES = { robots: 'noindex', noindex: true, canonical: null } as const;

const etagOf = (body: Buffer) =>
  `W/"md-${createHash('sha256').update(body).digest('base64url').slice(0, 32)}"`;

/** Whether the agent's If-None-Match names this ETag (weak comparison) */
function notModified(request: NextRequest, etag: string): boolean {
  const asked = request.headers.get('if-none-match');
  if (!asked) return false;
  const bare = etag.replace(/^W\//, '');
  return asked
    .split(',')
    .map((tag) => tag.trim())
    .some((tag) => tag === '*' || tag.replace(/^W\//, '') === bare);
}

function respond(request: NextRequest, answer: Answer, state: 'HIT' | 'MISS'): NextResponse {
  const headers = new Headers({
    'Content-Type': 'text/markdown; charset=utf-8',
    Vary: 'Accept',
    'Cache-Control':
      answer.status === 200
        ? 'private, no-cache, max-age=0, must-revalidate'
        : 'private, no-store, max-age=0',
    'Content-Signal': answer.noindex ? CONTENT_SIGNAL_NOINDEX : CONTENT_SIGNAL,
    'Content-Usage': answer.noindex ? CONTENT_USAGE_NOINDEX : CONTENT_USAGE,
    'Content-Security-Policy': AGENT_ANSWER_CSP,
    'X-Content-Type-Options': 'nosniff',
    'x-markdown-tokens': String(answer.tokens),
    'x-agent-markdown': state,
  });
  // The page's own rules, over next.config.ts's site-wide "index, follow"
  if (answer.robots) headers.set('X-Robots-Tag', answer.robots);
  if (answer.canonical) headers.set('Link', `<${answer.canonical}>; rel="canonical"`);
  if (answer.etag) headers.set('ETag', answer.etag);
  if (answer.location) headers.set('Location', answer.location);
  if (answer.retryAfter) headers.set('Retry-After', answer.retryAfter);
  if (answer.status === 200 && answer.etag && notModified(request, answer.etag)) {
    agentMarkdownStats().events.not_modified += 1;
    headers.delete('Content-Type');
    return new NextResponse(null, { status: 304, headers });
  }
  const body = request.method === 'HEAD' || !answer.body ? null : new Uint8Array(answer.body);
  return new NextResponse(body, { status: answer.status, headers });
}

/** A short Markdown note for an answer without a page of its own (a redirect, a busy pod) */
function note(text: string): Buffer {
  return Buffer.from(`${text}\n`, 'utf8');
}

/** A redirect's Location as the agent should follow it: our own pages on the scheme it came in on */
function locationFor(raw: string, host: string): string {
  try {
    const url = new URL(raw, `https://${host}`);
    if (url.host === host && url.protocol === 'http:') url.protocol = 'https:';
    return url.toString();
  } catch {
    return raw;
  }
}

/**
 * A redirect as an agent at a .md address follows it: to the .md address of
 * the page it leads to, when that's one of our pages with a Markdown copy
 * (else the page's own address). Done per answer, not in the shared render:
 * an agent asking by Accept at the same moment gets the page's own address.
 */
function asMarkdownRedirect(answer: Answer, host: string): Answer {
  if (!answer.location) return answer;
  try {
    const url = new URL(answer.location);
    if (url.host !== host || !hasMarkdownCopy(url.pathname)) return answer;
    url.pathname = markdownAliasOf(url.pathname);
    const to = url.toString();
    return { ...answer, location: to, body: note(`Moved to ${to}`) };
  } catch {
    return answer;
  }
}

/** How a page is asked for as Markdown: at its own address, or at its .md address */
export interface MarkdownAsk {
  /** The page's path when the request's own isn't it (a .md address's page) */
  path?: string;
  /** Asked at a .md address: never null (no HTML page to fall back to) */
  alias?: boolean;
  /** How it came, for the AI agents dashboard: Accept (the default), a .md address, or MCP's read_page */
  door?: 'accept' | 'md_address' | 'mcp';
}

/**
 * The page as Markdown, or null to serve the HTML page as usual (switched
 * off, too busy, or the page couldn't be read as Markdown).
 */
export async function answerAsMarkdown(
  request: NextRequest,
  ask: MarkdownAsk = {},
): Promise<NextResponse | null> {
  const started = Date.now();
  const door = ask.door ?? (ask.alias ? 'md_address' : 'accept');
  /** The answer's event for the AI agents dashboard (lib/agent/traffic.ts) */
  const record = (event: Omit<AgentEventInput, 'channel' | 'door' | 'path' | 'method'>) =>
    recordAgentEvent(request.headers, {
      channel: 'markdown',
      door,
      method: request.method,
      path: ask.path ?? request.nextUrl.pathname,
      durationMs: since(started),
      ...event,
    });
  const cfg = settings();
  const stats = agentMarkdownStats();
  const store = markdownStore(cfg.maxBytes, Math.min(MAX_ENTRY_BYTES, cfg.maxBytes));
  const asked = (request.headers.get('host') ?? request.nextUrl.host).toLowerCase();
  // Only a host name (the front door sends only ours); anything else is this site's own
  const host = /^[a-z0-9.-]{1,253}(?::\d{1,5})?$/.test(asked) ? asked : new URL(siteOrigin()).host;
  const pathname = ask.path ?? request.nextUrl.pathname;
  const alias = ask.alias === true;
  const query = markdownQuery(request.nextUrl.searchParams);
  const path = `${pathname}${query.search}`;
  const key = `${host}${path}`;
  const keep = query.keep && cfg.ttlSeconds > 0 && cfg.maxBytes > 0;

  /** An answer as sent, with its event */
  const answered = (answer: Answer, state: 'HIT' | 'MISS'): NextResponse => {
    const outcome = outcomeOf(answer, request, state);
    const served = outcome === 'rendered' || outcome === 'cached';
    record({
      outcome,
      status: outcome === 'not_modified' ? 304 : answer.status,
      cache: state,
      ...(served
        ? {
            htmlBytes: answer.htmlBytes ?? null,
            markdownBytes: answer.body?.length ?? null,
            tokens: answer.tokens,
          }
        : {}),
    });
    return respond(request, answer, state);
  };

  const kept = keep ? store.get(key) : undefined;
  if (kept) {
    stats.events.hit += 1;
    return answered(
      {
        status: 200,
        body: kept.body,
        etag: kept.etag,
        tokens: kept.tokens,
        robots: kept.robots ?? null,
        noindex: kept.noindex ?? false,
        canonical: kept.canonical ?? null,
        htmlBytes: kept.htmlBytes,
      },
      'HIT',
    );
  }

  // One render for everyone asking for this page at once, kept or not
  const answer = await store.once<Answer | Fallback>(key, async () => {
    if (store.running >= cfg.concurrency) return { fallback: 'busy' };
    store.running += 1;
    try {
      const rendered = await renderPage(host, path, visitorOf(request.headers), cfg);
      const type = header(rendered.rawHeaders, 'content-type') ?? '';
      if (rendered.status >= 300 && rendered.status < 400) {
        const location = header(rendered.rawHeaders, 'location');
        if (!location) return { fallback: 'no_location' };
        const to = locationFor(location, host);
        return {
          status: rendered.status,
          body: note(`Moved to ${to}`),
          etag: null,
          tokens: 0,
          location: to,
          ...NOTE_RULES,
        };
      }
      if (rendered.status === 429 || rendered.status === 503) {
        // The request guard: too many pages from this address, or a busy pod
        const message =
          rendered.status === 429 ? 'Too many pages at once.' : 'Hire Adda is busy right now.';
        return {
          status: rendered.status,
          body: note(`${message} Try again in a few seconds.`),
          etag: null,
          tokens: 0,
          retryAfter: header(rendered.rawHeaders, 'retry-after') ?? '5',
          ...NOTE_RULES,
        };
      }
      if (!type.toLowerCase().startsWith('text/html')) return { fallback: 'not_html' };
      const page = htmlToMarkdown(rendered.body.toString('utf8'), {
        url: `https://${host}${path}`,
        agent: agentInfo(siteOrigin()),
        // next.config.ts's and the page's own: merged with its robots meta tags
        robotsHeaders: headerValues(rendered.rawHeaders, 'x-robots-tag'),
        // Who runs the site (Organization, WebSite, WebApplication): the home page's copy only
        headJsonLd: pathname === '/',
      });
      const body = Buffer.from(page.markdown, 'utf8');
      const result: Answer = {
        status: rendered.status,
        body,
        etag: etagOf(body),
        tokens: markdownTokens(page.markdown),
        robots: page.robots.header,
        noindex: page.robots.noindex,
        canonical: page.canonical,
        htmlBytes: rendered.body.length,
      };
      const storable =
        keep &&
        rendered.status === 200 &&
        header(rendered.rawHeaders, 'set-cookie') === undefined &&
        result.etag !== null;
      if (
        storable &&
        store.set(key, {
          body,
          etag: result.etag as string,
          tokens: result.tokens,
          expiresAt: Date.now() + ttlFor(pathname, cfg.ttlSeconds) * 1000,
          robots: result.robots,
          noindex: result.noindex,
          canonical: result.canonical,
          htmlBytes: result.htmlBytes,
        })
      ) {
        stats.events.store += 1;
      } else {
        stats.events.not_stored += 1;
      }
      return result;
    } catch (error) {
      return { fallback: reasonOf(error) };
    } finally {
      store.running -= 1;
    }
  });

  if (isFallback(answer)) {
    const busy = answer.fallback === 'busy';
    stats.events[busy ? 'busy' : 'fallback'] += 1;
    if (!alias) {
      // The HTML page goes out instead (proxy.ts)
      record({ outcome: busy ? 'busy' : 'fallback', reason: answer.fallback, cache: 'MISS' });
      return null;
    }
    // A .md address has no HTML page to fall back to
    record({
      outcome: busy ? 'busy' : 'fallback',
      reason: answer.fallback,
      status: busy ? 503 : 404,
      cache: 'MISS',
    });
    return respond(
      request,
      busy
        ? {
            status: 503,
            body: note('Hire Adda is busy right now. Try again in a few seconds.'),
            etag: null,
            tokens: 0,
            retryAfter: '5',
            ...NOTE_RULES,
          }
        : {
            status: 404,
            body: note(`There is no Markdown copy of ${pathname}.`),
            etag: null,
            tokens: 0,
            ...NOTE_RULES,
          },
      'MISS',
    );
  }
  stats.events.miss += 1;
  return answered(alias ? asMarkdownRedirect(answer, host) : answer, 'MISS');
}

/** A short answer of our own at a .md address: never kept, never indexed */
function markdownNote(
  request: NextRequest,
  status: number,
  text: string,
  extra: Record<string, string> = {},
): NextResponse {
  const headers = new Headers({
    'Content-Type': 'text/markdown; charset=utf-8',
    'Cache-Control': 'private, no-store, max-age=0',
    'Content-Signal': CONTENT_SIGNAL_NOINDEX,
    'Content-Usage': CONTENT_USAGE_NOINDEX,
    'X-Robots-Tag': 'noindex',
    'Content-Security-Policy': AGENT_ANSWER_CSP,
    'X-Content-Type-Options': 'nosniff',
    ...extra,
  });
  const body = request.method === 'HEAD' ? null : new Uint8Array(note(text));
  return new NextResponse(body, { status, headers });
}

/**
 * A page asked for at its Markdown address (/about.md, /index.html.md;
 * lib/agent/markdown-alias.ts), from proxy.ts: the page as Markdown whatever
 * the Accept, or a short Markdown note why not. `target` is the page's path
 * (markdownAliasTarget). Signed-in areas, one-off links and sign-in pages
 * have no Markdown copy (404), and with AGENT_MARKDOWN=off nothing has.
 */
export async function answerMarkdownAddress(
  request: NextRequest,
  target: string,
): Promise<NextResponse> {
  /** A note of ours, with its event for the AI agents dashboard */
  const refused = (res: NextResponse, outcome: string, reason?: string) => {
    recordAgentEvent(request.headers, {
      channel: 'markdown',
      door: 'md_address',
      method: request.method,
      outcome,
      reason: reason ?? null,
      status: res.status,
      path: target,
    });
    return res;
  };
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return refused(
      markdownNote(request, 405, 'A Markdown address answers GET and HEAD only.', {
        Allow: 'GET, HEAD',
      }),
      'bad_request',
      'METHOD_NOT_ALLOWED',
    );
  }
  if (!agentMarkdownOn()) {
    return refused(markdownNote(request, 404, `There is no Markdown copy of ${target}.`), 'off');
  }
  if (!hasMarkdownCopy(target)) {
    return refused(
      markdownNote(request, 404, `There is no Markdown copy of ${target}.`),
      'not_found',
      'no_markdown_copy',
    );
  }
  // Next's own fetch for a link to here on our pages (the site map's): a
  // prefetch needs nothing, and a click, finding no page data, loads the
  // address as usual. No render for either.
  if (request.headers.has('rsc') || request.headers.has('next-router-prefetch')) {
    return new NextResponse(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  }
  // Never null at a .md address (alias: busy and unreadable pages answer a note)
  return (await answerAsMarkdown(request, { path: target, alias: true })) as NextResponse;
}
