/**
 * /.well-known/search, answered from proxy.ts (8 Dec 2026; docs at
 * /developers/agents). Every method is answered here, QUERY included: Next's
 * route handlers know only the usual methods, and the proxy sees them all.
 *
 * 1. Read the question (request.ts): GET/HEAD ?q=, or a POST/QUERY body.
 *    None on a GET: the usage. A bad request: 400, 413 or 415.
 * 2. Ask the API (GET /public/agent-search, backend services/agent-search)
 *    as the agent: its address is passed on, the BFF's server mark never is,
 *    so the API's limit counts the agent (QUESTIONS_PER_MINUTE, then 429 here too).
 *    Every question goes there, even one only for help answers, which the
 *    API doesn't search: it is sent as `sources=none`, counted and answered
 *    with nothing (8 Dec 2026: such questions were never counted).
 * 3. Add this site's own help answers and pages, rank everything with one
 *    score (results.ts, rank.ts), answer in Markdown or JSON (format.ts).
 *
 * If the API fails, the help answers and pages still answer, and the reply
 * says what couldn't be searched; with nothing at all, 503 and Retry-After.
 * Steps 2 and 3 are runAgentSearch, which our MCP server's search tool asks
 * too (lib/agent/mcp, 9 Dec 2026): one search, one set of limits and counts.
 * Answers are never stored anywhere (no-store), never indexed (X-Robots-Tag)
 * and never set a cookie. A browser (HTML first in its Accept) asking nothing
 * goes to the docs page, and sees answers as text/plain, which it can show.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { prefersHtml } from '../accept';
import { markdownTokens } from '../markdown';
import { agentSearchEvents } from '../markdown-store';
import {
  AGENT_ANSWER_CSP,
  AGENT_DOCS_PATH,
  agentSearchOn,
  CONTENT_SIGNAL,
  CONTENT_USAGE,
  siteOrigin,
} from '../site';
import { visitorOf } from '../visitor';
import {
  answerJson,
  answerMarkdown,
  errorBody,
  type SearchAnswer,
  usageJson,
  usageMarkdown,
} from './format';
import { apiCatalogLink } from '@/lib/api-catalog';
import { countSearchedPages } from './counts';
import {
  QUESTIONS_PER_MINUTE,
  readSearchRequest,
  SEARCH_METHODS,
  type SearchType,
} from './request';
import { rankResults, type ApiAnswer } from './results';
import { recordAgentEvent, since, type AgentEventInput } from '../traffic';

/** How long the API may take */
const API_TIMEOUT_MS = 8000;

const ALLOW = SEARCH_METHODS.join(', ');

/** The API's sources for the kinds asked (our pages and help need none; landing pages are pages) */
const API_SOURCES: Partial<Record<SearchType, string>> = {
  jobs: 'jobs',
  companies: 'companies',
  community: 'community',
  pages: 'landings',
};

const backendUrl = () =>
  process.env.BACKEND_INTERNAL_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:5000/api/v1';

type Format = 'markdown' | 'json';

function respond(
  request: NextRequest,
  status: number,
  format: Format,
  body: string | null,
  extra: Record<string, string> = {},
): NextResponse {
  const origin = siteOrigin();
  const headers = new Headers({
    'Cache-Control': 'no-store',
    Vary: 'Accept',
    'X-Robots-Tag': 'noindex, nofollow',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': AGENT_ANSWER_CSP,
    'Content-Signal': CONTENT_SIGNAL,
    'Content-Usage': CONTENT_USAGE,
    // Its docs, and the catalog of our APIs it's listed in (RFC 9727)
    Link: `<${origin}${AGENT_DOCS_PATH}>; rel="service-doc", ${apiCatalogLink(origin)}`,
    ...extra,
  });
  if (body !== null) {
    // A browser can't show text/markdown (some download it): the same text as plain text
    const markdownType = prefersHtml(request.headers.get('accept'))
      ? 'text/plain; charset=utf-8'
      : 'text/markdown; charset=utf-8';
    headers.set(
      'Content-Type',
      format === 'json' ? 'application/json; charset=utf-8' : markdownType,
    );
    if (format === 'markdown') headers.set('x-markdown-tokens', String(markdownTokens(body)));
  }
  return new NextResponse(request.method === 'HEAD' ? null : body, { status, headers });
}

/** The API's answer for the question, as the agent: null when it can't answer */
async function askApi(
  asker: Headers,
  q: string,
  limit: number,
  sources: string[],
): Promise<
  | { kind: 'answer'; answer: ApiAnswer; cache: string | null }
  | { kind: 'limited'; retryAfter: string }
  | { kind: 'refused'; message: string }
  | { kind: 'failed' }
> {
  const url = new URL(`${backendUrl().replace(/\/+$/, '')}/public/agent-search`);
  url.searchParams.set('q', q);
  url.searchParams.set('limit', String(limit));
  url.searchParams.set('sources', sources.join(','));
  const headers = new Headers({ accept: 'application/json' });
  const secret = process.env.BFF_SECRET;
  if (secret) headers.set('x-bff-secret', secret);
  const forwarded = asker.get('x-forwarded-for') || asker.get('x-real-ip');
  if (forwarded) headers.set('x-forwarded-for', forwarded);
  const visitor = visitorOf(asker);
  if (visitor) headers.set('x-real-ip', visitor);
  const agent = asker.get('user-agent');
  if (agent) headers.set('user-agent', agent.slice(0, 512));
  try {
    const res = await fetch(url, {
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
    if (res.status === 429) {
      const after = Number(res.headers.get('retry-after'));
      return {
        kind: 'limited',
        retryAfter: String(Number.isFinite(after) && after > 0 ? after : 60),
      };
    }
    if (res.status === 400) {
      const json = (await res.json().catch(() => null)) as { message?: unknown } | null;
      return {
        kind: 'refused',
        message:
          typeof json?.message === 'string' ? json.message : 'The question could not be read.',
      };
    }
    if (!res.ok) return { kind: 'failed' };
    const json = (await res.json()) as { data?: ApiAnswer };
    // The API's answer cache (X-Cache: HIT or MISS), for the AI agents dashboard
    const cache = res.headers.get('x-cache');
    return json?.data && Array.isArray(json.data.jobs)
      ? {
          kind: 'answer',
          answer: json.data,
          cache: cache === 'HIT' || cache === 'MISS' ? cache : null,
        }
      : { kind: 'failed' };
  } catch {
    return { kind: 'failed' };
  }
}

/** The results of an answer by kind, for the AI agents dashboard: {"job": 8, "landing": 2} */
export function kindsOf(results: ReadonlyArray<{ kind: string }>): Record<string, number> {
  const kinds: Record<string, number> = {};
  for (const r of results) kinds[r.kind] = (kinds[r.kind] ?? 0) + 1;
  return kinds;
}

/** A search's event for the AI agents dashboard (lib/agent/traffic.ts), from either door */
export function recordSearch(
  asker: Headers,
  door: 'well_known' | 'mcp',
  started: number,
  event: Omit<AgentEventInput, 'channel' | 'door' | 'durationMs'>,
  run?: SearchRun,
): void {
  recordAgentEvent(asker, {
    channel: 'search',
    door,
    durationMs: since(started),
    ...event,
    ...(run?.kind === 'answer'
      ? {
          results: run.answer.results.length,
          resultKinds: kindsOf(run.answer.results),
          cache: run.apiCache ?? null,
        }
      : {}),
  });
}

export async function agentSearchResponse(request: NextRequest): Promise<NextResponse> {
  const started = Date.now();
  const origin = siteOrigin();
  const events = agentSearchEvents();
  const method = request.method.toUpperCase();
  /** The answer as sent, noted for the AI agents dashboard */
  const answer = (
    res: NextResponse,
    outcome: string,
    event: Omit<AgentEventInput, 'channel' | 'outcome' | 'door'> = {},
    run?: SearchRun,
  ): NextResponse => {
    recordSearch(
      request.headers,
      'well_known',
      started,
      { method, outcome, status: res.status, ...event },
      run,
    );
    return res;
  };
  if (!agentSearchOn()) {
    return answer(
      respond(
        request,
        404,
        'markdown',
        errorBody('markdown', 'NOT_FOUND', 'Search for agents is switched off.', origin),
      ),
      'off',
    );
  }
  if (!(SEARCH_METHODS as readonly string[]).includes(method)) {
    return answer(
      respond(
        request,
        405,
        'markdown',
        errorBody('markdown', 'METHOD_NOT_ALLOWED', `Use ${ALLOW}.`, origin),
        { Allow: ALLOW },
      ),
      'bad_request',
      { reason: 'METHOD_NOT_ALLOWED' },
    );
  }
  // A browser's preflight: nothing asked, not counted
  if (method === 'OPTIONS') return respond(request, 204, 'markdown', null, { Allow: ALLOW });

  const read = await readSearchRequest(request);
  if (!read.ok) {
    events.bad_request += 1;
    return answer(
      respond(
        request,
        read.status,
        read.format,
        errorBody(read.format, read.code, read.message, origin),
      ),
      'bad_request',
      { reason: read.code, format: read.format },
    );
  }
  const { q, limit, types, format } = read.request;
  if (!q) {
    if (method === 'GET' || method === 'HEAD') {
      // Next's own fetch for a link to here on our pages (the site map's): a
      // prefetch, or the data request behind a click. No visit, so not counted
      const nextFetch = request.headers.has('rsc') || request.headers.has('next-router-prefetch');
      // A person in a browser (the Legal & Docs page and the site map link here),
      // and Next's fetch for them: the docs page
      if (format === 'markdown' && (nextFetch || prefersHtml(request.headers.get('accept')))) {
        const toDocs = respond(request, 307, format, null, {
          Location: `${origin}${AGENT_DOCS_PATH}`,
        });
        if (nextFetch) return toDocs;
        events.docs += 1;
        return answer(toDocs, 'docs', { format });
      }
      const usage = respond(
        request,
        200,
        format,
        format === 'json' ? usageJson(origin) : usageMarkdown(origin),
      );
      if (nextFetch) return usage;
      events.docs += 1;
      return answer(usage, 'docs', { format });
    }
    events.bad_request += 1;
    return answer(
      respond(
        request,
        400,
        format,
        errorBody(format, 'QUERY_MISSING', 'Send the question as q, or as the body.', origin),
      ),
      'bad_request',
      { reason: 'QUERY_MISSING', format },
    );
  }

  const asked = { question: q, limit, types, format };
  const run = await runAgentSearch(request.headers, { q, limit, types });
  if (run.kind === 'limited') {
    return answer(
      respond(request, 429, format, errorBody(format, 'RATE_LIMITED', RATE_LIMITED_TEXT, origin), {
        'Retry-After': run.retryAfter,
      }),
      'rate_limited',
      asked,
    );
  }
  if (run.kind === 'refused') {
    return answer(
      respond(request, 400, format, errorBody(format, 'BAD_QUESTION', run.message, origin)),
      'bad_request',
      { ...asked, reason: 'BAD_QUESTION' },
    );
  }
  if (run.kind === 'unavailable') {
    return answer(
      respond(
        request,
        503,
        format,
        errorBody(format, 'SEARCH_UNAVAILABLE', UNAVAILABLE_TEXT, origin),
        {
          'Retry-After': '30',
        },
      ),
      'unavailable',
      asked,
    );
  }
  return answer(
    respond(
      request,
      200,
      format,
      format === 'json' ? answerJson(run.answer, origin) : answerMarkdown(run.answer),
    ),
    run.outcome,
    asked,
    run,
  );
}

/** A question for the search, from either door: /.well-known/search or the MCP server */
export interface SearchAsk {
  q: string;
  limit: number;
  types: SearchType[];
}

export type SearchRun =
  | {
      kind: 'answer';
      answer: SearchAnswer;
      /** How it went, as the AI agents dashboard counts it */
      outcome: 'answered' | 'nothing_found' | 'partial';
      /** The API's answer cache: HIT, MISS, or null (help answers only, or not said) */
      apiCache?: string | null;
    }
  /** The API's limit for the agent's address (QUESTIONS_PER_MINUTE) */
  | { kind: 'limited'; retryAfter: string }
  /** The API couldn't read the question */
  | { kind: 'refused'; message: string }
  /** The API failed and nothing else answered */
  | { kind: 'unavailable' };

export const RATE_LIMITED_TEXT = `Too many questions from this address: at most ${QUESTIONS_PER_MINUTE} a minute.`;
export const UNAVAILABLE_TEXT = 'Search is unavailable just now. Try again in a minute.';

/**
 * One question searched (steps 2 and 3): the API, asked as the agent whose
 * request's headers these are, then this site's own help answers and pages,
 * ranked together. Counts what happened (frontend_agent_search_events).
 */
export async function runAgentSearch(asker: Headers, ask: SearchAsk): Promise<SearchRun> {
  const origin = siteOrigin();
  const events = agentSearchEvents();
  const { q, limit, types } = ask;
  const sources = [
    ...new Set(types.map((t) => API_SOURCES[t]).filter((s): s is string => Boolean(s))),
  ];
  let api: ApiAnswer | null = null;
  let apiFailed = false;
  // Every question is counted against the agent's limit by the API. One only for
  // help answers (no API source) goes as "none": counted, nothing searched.
  const asked = await askApi(asker, q, limit, sources.length > 0 ? sources : ['none']);
  if (asked.kind === 'limited') {
    events.rate_limited += 1;
    return { kind: 'limited', retryAfter: asked.retryAfter };
  }
  if (asked.kind === 'refused') {
    events.bad_request += 1;
    return { kind: 'refused', message: asked.message };
  }
  if (asked.kind === 'answer') api = asked.answer;
  // Only a search the API was asked to run can be unavailable: when it can't
  // count a help-only question, the help answers still answer, as they do
  // whenever the API is down
  else if (sources.length > 0) apiFailed = true;
  // Pages people searched that the catalogue doesn't hold: counted as the
  // sitemap counts them, so its thin-page rule can leave the thin ones out
  const pages = api?.pages;
  if (api && pages?.some((p) => p.kind === 'popular' && p.count === null)) {
    api = { ...api, pages: await countSearchedPages(pages, backendUrl()) };
  }

  const results = rankResults({ question: q, api, types, limit, origin });
  const unavailable = apiFailed
    ? sources
    : (api?.unavailable ?? []).filter((s) => sources.includes(s));
  if (apiFailed && results.length === 0) {
    events.unavailable += 1;
    return { kind: 'unavailable' };
  }
  const outcome =
    unavailable.length > 0 ? 'partial' : results.length > 0 ? 'answered' : 'nothing_found';
  events[outcome] += 1;
  return {
    kind: 'answer',
    outcome,
    apiCache: asked.kind === 'answer' ? asked.cache : null,
    answer: {
      question: q,
      results,
      words: api?.query.words ?? q,
      place: api?.placeSearched ? api.query.place : null,
      corrected: api?.corrected ?? null,
      unavailable,
    },
  };
}
