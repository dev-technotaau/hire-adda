/**
 * Our MCP server's two tools (9 Dec 2026; lib/agent/mcp/handler.ts). Each is
 * a door to something the site already does for agents, with the same
 * limits and counts:
 *
 * - search: /.well-known/search's search (lib/agent/search, runAgentSearch),
 *   answered in its Markdown. The API's limit counts the agent's address:
 *   QUESTIONS_PER_MINUTE questions a minute, shared with /.well-known/search.
 * - read_page: any public page as Markdown (lib/agent/markdown-page.ts), as
 *   at its .md address. The page is rendered as a signed-out visitor sees
 *   it, charged to the agent's address (request-guard.cjs), and redirects
 *   to our own pages are followed. A page that keeps search engines out is
 *   not read: its Content-Signal says no to AI answers (lib/agent/site.ts
 *   CONTENT_SIGNAL_NOINDEX), and the search never offers one either.
 *
 * Both only read. What goes wrong with a call (a bad question, a page with
 * no Markdown copy, the limit) is the call's answer, with isError, so the
 * model can read it and try again; the request itself still succeeds.
 */
import { NextRequest } from 'next/server';
import { markdownAliasTarget, hasMarkdownCopy } from '../markdown-alias';
import { answerAsMarkdown } from '../markdown-page';
import { answerMarkdown } from '../search/format';
import {
  RATE_LIMITED_TEXT,
  recordSearch,
  runAgentSearch,
  type SearchRun,
  UNAVAILABLE_TEXT,
} from '../search/handler';
import type { AgentEventInput } from '../traffic';
import {
  LIMIT_DEFAULT,
  LIMIT_MAX,
  QUESTION_MAX,
  QUESTIONS_PER_MINUTE,
  readLimit,
  readTypes,
  SEARCH_TYPES,
  tidyQuestion,
} from '../search/request';
import { agentMarkdownOn, agentSearchOn, CONTENT_SIGNAL_NOINDEX, siteOrigin } from '../site';

/** A tool as tools/list describes it */
export interface ToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: { title: string; readOnlyHint: boolean; openWorldHint: boolean };
}

/** What a call answers: Markdown, and whether it's an error the model should read */
export interface ToolAnswer {
  text: string;
  isError: boolean;
}

export const SEARCH_TOOL = 'search';
export const READ_PAGE_TOOL = 'read_page';

/** A page's address as read_page takes it */
const URL_MAX = 2048;
/** Redirects read_page follows to our own pages */
const MAX_REDIRECTS = 3;

export const TOOLS: ToolDefinition[] = [
  {
    name: SEARCH_TOOL,
    title: 'Search Hire Adda',
    description:
      'Search Hire Adda (hireadda.in), an Indian job site: jobs and walk-in interviews, companies ' +
      'and recruitment agencies, community posts, help answers and pages. End the question with ' +
      '"in <city>" to search jobs in a place. Answers in Markdown, best first, each result with ' +
      `its link and a relevance score from 0 to 1. At most ${QUESTIONS_PER_MINUTE} questions a minute.`,
    inputSchema: {
      type: 'object',
      properties: {
        q: {
          type: 'string',
          minLength: 1,
          maxLength: QUESTION_MAX,
          description: 'The question, e.g. "python developer in pune" or "how do I apply".',
        },
        types: {
          type: 'array',
          items: { type: 'string', enum: [...SEARCH_TYPES] },
          uniqueItems: true,
          description: 'The kinds of results to search (every kind when left out).',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: LIMIT_MAX,
          default: LIMIT_DEFAULT,
          description: 'How many results, at most.',
        },
      },
      required: ['q'],
      additionalProperties: false,
    },
    annotations: { title: 'Search Hire Adda', readOnlyHint: true, openWorldHint: false },
  },
  {
    name: READ_PAGE_TOOL,
    title: 'Read a Hire Adda page',
    description:
      'Read a public page of hireadda.in as Markdown: a job, a company, a listing page, a help ' +
      'answer or any other public page, as a signed-out visitor sees it. Give its address ' +
      '(https://hireadda.in/...) or its path (/jobs/...). Signed-in areas and sign-in pages have ' +
      'no Markdown copy.',
    inputSchema: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          minLength: 1,
          maxLength: URL_MAX,
          description: 'The page: https://hireadda.in/about, or /about.',
        },
      },
      required: ['url'],
      additionalProperties: false,
    },
    annotations: { title: 'Read a Hire Adda page', readOnlyHint: true, openWorldHint: false },
  },
];

const fail = (text: string): ToolAnswer => ({ text, isError: true });

/** search: the question searched as /.well-known/search searches it */
async function search(asker: Headers, args: Record<string, unknown>): Promise<ToolAnswer> {
  const started = Date.now();
  // The question's event for the AI agents dashboard, as it came through MCP
  const note = (outcome: string, extra: Partial<AgentEventInput> = {}, run?: SearchRun) =>
    recordSearch(asker, 'mcp', started, { method: 'tools/call', outcome, ...extra }, run);
  if (!agentSearchOn()) {
    note('off');
    return fail('Search for agents is switched off just now.');
  }
  const q = tidyQuestion(args.q);
  if (!q) {
    note('bad_request', { reason: 'QUERY_MISSING' });
    return fail('Give a question as q, e.g. "python developer in pune".');
  }
  if (q.length > QUESTION_MAX) {
    note('bad_request', { reason: 'QUERY_TOO_LONG' });
    return fail(`The question is longer than ${QUESTION_MAX} characters.`);
  }
  const asked = { q, limit: readLimit(args.limit), types: readTypes(args.types) };
  const run = await runAgentSearch(asker, asked);
  const event = {
    question: q,
    limit: asked.limit,
    types: asked.types,
    format: 'markdown' as const,
  };
  switch (run.kind) {
    case 'answer':
      note(run.outcome, event, run);
      return { text: answerMarkdown(run.answer), isError: false };
    case 'limited':
      note('rate_limited', event);
      return fail(`${RATE_LIMITED_TEXT} Try again in ${run.retryAfter} seconds.`);
    case 'refused':
      note('bad_request', { ...event, reason: 'BAD_QUESTION' });
      return fail(run.message);
    default:
      note('unavailable', event);
      return fail(UNAVAILABLE_TEXT);
  }
}

/** The page's path and query from an address on this site, or why it isn't one */
export function pageOf(
  raw: unknown,
  origin: string = siteOrigin(),
): { path: string } | { error: string } {
  if (typeof raw !== 'string' || raw.trim() === '' || raw.length > URL_MAX) {
    return { error: 'Give the page as url: https://hireadda.in/about, or /about.' };
  }
  let url: URL;
  try {
    url = new URL(raw.trim(), origin);
  } catch {
    return { error: `"${raw.slice(0, 200)}" isn't an address.` };
  }
  const site = new URL(origin);
  const ours = url.hostname === site.hostname || url.hostname === `www.${site.hostname}`;
  if (!ours || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
    return { error: `Only pages of ${site.hostname} can be read here.` };
  }
  // A .md address names its page
  const path = markdownAliasTarget(url.pathname) ?? url.pathname;
  if (!hasMarkdownCopy(path)) {
    return {
      error: `${path} has no Markdown copy: signed-in areas, sign-in pages and files have none.`,
    };
  }
  return { path: `${path}${url.search}` };
}

/** The headers a render carries for the agent: who asks (for its limits), never its cookies */
function renderHeaders(asker: Headers, origin: string): Headers {
  const headers = new Headers({ host: new URL(origin).host, accept: 'text/markdown' });
  for (const name of ['x-real-ip', 'x-forwarded-for', 'user-agent']) {
    const value = asker.get(name);
    if (value) headers.set(name, value);
  }
  return headers;
}

/** read_page: the page as Markdown, following redirects to our own pages */
async function readPage(asker: Headers, args: Record<string, unknown>): Promise<ToolAnswer> {
  if (!agentMarkdownOn()) return fail('Pages as Markdown are switched off just now.');
  const origin = siteOrigin();
  let page = pageOf(args.url, origin);
  for (let hop = 0; ; hop += 1) {
    if ('error' in page) return fail(page.error);
    const [pathname] = page.path.split('?');
    const request = new NextRequest(`${origin}${page.path}`, {
      headers: renderHeaders(asker, origin),
    });
    const res = await answerAsMarkdown(request, { path: pathname, alias: true, door: 'mcp' });
    if (!res) return fail(`${page.path} couldn't be read just now. Try again in a minute.`);
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      if (hop >= MAX_REDIRECTS) return fail(`${page.path} redirects too many times.`);
      const next = pageOf(location, origin);
      // Somewhere else, or a page with no Markdown copy: say where it went
      if ('error' in next) return fail(`${page.path} has moved to ${location}.`);
      page = next;
      continue;
    }
    const text = (await res.text()).trim();
    if (res.status === 200) {
      if (res.headers.get('content-signal') === CONTENT_SIGNAL_NOINDEX) {
        return fail(
          `${page.path} keeps search engines out, and so isn't for AI answers either: it isn't read here.`,
        );
      }
      return { text, isError: false };
    }
    if (res.status === 429 || res.status === 503) {
      return fail(`${text} (Retry after ${res.headers.get('retry-after') ?? '5'} seconds.)`);
    }
    return fail(text || `${page.path} answered ${res.status}.`);
  }
}

/** A tool call's answer, or null when there's no such tool */
export async function callTool(
  asker: Headers,
  name: string,
  args: Record<string, unknown>,
): Promise<ToolAnswer | null> {
  if (name === SEARCH_TOOL) return search(asker, args);
  if (name === READ_PAGE_TOOL) return readPage(asker, args);
  return null;
}
