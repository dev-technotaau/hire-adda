/**
 * Hire Adda for AI agents (8 Dec 2026; documented for people at
 * /developers/agents). The three things Cloudflare's "Search for Agents" and
 * "Markdown for Agents" do at the edge, built here, so they answer from our
 * own live search and obey our own rules:
 *
 * - /.well-known/search: a question in, Markdown (or JSON) out, from the job
 *   board, the company directory, the community feed, the job landing pages,
 *   the help answers and the main pages (lib/agent/search, from proxy.ts).
 * - `agent:` meta tags in every page's head (app/layout.tsx) pointing to it.
 * - Any page as Markdown, for a request that asks for text/markdown
 *   (lib/agent/markdown-page.ts, from proxy.ts): the page as a signed-out
 *   visitor sees it, whoever asks. Since 9 Dec 2026 also at its own address,
 *   /about.md (lib/agent/markdown-alias.ts), named in every page's head.
 * - Since 9 Dec 2026, an MCP server at /mcp with the search and the pages as
 *   its two tools (lib/agent/mcp), its card at /mcp/server-card.
 *
 * AGENT_SEARCH=off and AGENT_MARKDOWN=off switch the search and the pages
 * as Markdown off (the MCP server's tools with them) without a deploy of new
 * code (an env change and a restart).
 */

import { MCP_PATH } from './mcp/protocol';

export const AGENT_SEARCH_PATH = '/.well-known/search';
export const AGENT_DOCS_PATH = '/developers/agents';

/**
 * Whether AI models may be trained on our public pages: a product decision
 * (the most presence in AI systems), not a technical one. The one switch:
 * robots.txt's Tier 6 (app/robots.txt/route.ts), /ai.txt, the policy in
 * /llms.txt and /llms-full.txt (lib/llms) and the Content-Signal below all
 * follow it (9 Dec 2026: three hand-kept copies before). Set it to false to
 * opt out of training while staying in AI search answers.
 */
export const AI_TRAINING_ALLOWED: boolean = true;

/**
 * What our robots.txt says (Tiers 5 and 6: AI search engines, assistants and,
 * while AI_TRAINING_ALLOWED, training crawlers may read every public page), as
 * the Content-Signal header and robots.txt's own Content-Signal lines say it
 * (contentsignals.org).
 */
export const CONTENT_SIGNAL = `ai-train=${AI_TRAINING_ALLOWED ? 'yes' : 'no'}, search=yes, ai-input=yes`;

/**
 * Content-Signal for the Markdown copy of a page that keeps search engines out
 * (noindex: a job whose source doesn't allow indexing, a thin landing page, a
 * sign-in page): not for search, AI answers or training either, as
 * /.well-known/search never offers such pages to agents (8 Dec 2026).
 */
export const CONTENT_SIGNAL_NOINDEX = 'ai-train=no, search=no, ai-input=no';

/**
 * The same choices in the IETF's AI-preferences vocabulary (9 Dec 2026;
 * draft-ietf-aipref-vocab-08 and -attach-05, still drafts that few crawlers
 * read): `train-ai` is AI training, `ai-use` is input to a generative model
 * (Content-Signal's ai-input), `search` is search; y or n each. robots.txt's
 * Content-Usage lines and the Content-Usage header of agent answers say it.
 * The vocabulary has no "everything": each category is named.
 */
export const CONTENT_USAGE = `train-ai=${AI_TRAINING_ALLOWED ? 'y' : 'n'}, ai-use=y, search=y`;

/** Content-Usage for a page that keeps search engines out (as CONTENT_SIGNAL_NOINDEX) */
export const CONTENT_USAGE_NOINDEX = 'train-ai=n, ai-use=n, search=n';

/**
 * The Content-Security-Policy of every answer for agents that isn't an HTML
 * page (11 Dec 2026): pages as Markdown and our notes at .md addresses,
 * search answers, MCP replies, the MCP server card and the /.well-known files
 * made by code (mcp/server-card.ts publicDocResponse). Markdown, plain text
 * and JSON load nothing, so nothing is allowed; a browser that shows one runs
 * it sandboxed, and nothing may frame it. The HTML pages keep their own,
 * with a nonce (proxy.ts). Cloudflare's conversion keeps the page's.
 */
export const AGENT_ANSWER_CSP =
  "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox";

/** This site's origin without a trailing slash, e.g. https://hireadda.in */
export function siteOrigin(): string {
  const raw = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
  try {
    return new URL(raw).origin;
  } catch {
    return 'http://localhost:3000';
  }
}

export const agentSearchOn = (): boolean => process.env.AGENT_SEARCH !== 'off';
export const agentMarkdownOn = (): boolean => process.env.AGENT_MARKDOWN !== 'off';

export interface AgentInfo {
  instructions: string;
  endpoint: string;
  method: 'GET';
  documentation: string;
}

/**
 * The four `agent:` values: the meta tags in every page and the `agent:`
 * block of every page served as Markdown. Agents read `endpoint` as a URI
 * template: {query} is the question, URL-encoded.
 */
export function agentInfo(origin: string = siteOrigin()): AgentInfo {
  return {
    instructions:
      'Hire Adda is an Indian job site. To find jobs, walk-in interviews, companies, help ' +
      'answers or pages, use the search API instead of crawling: GET ' +
      `${origin}${AGENT_SEARCH_PATH}?q={query} (end the question with "in <city>" to search ` +
      'a place). It answers in Markdown, with a link and a relevance score for each result. ' +
      'Every page is also available as Markdown: add .md to its address, or send Accept: ' +
      `text/markdown. Or connect over MCP: ${origin}${MCP_PATH}.`,
    endpoint: `${origin}${AGENT_SEARCH_PATH}?q={query}`,
    method: 'GET',
    documentation: `${origin}${AGENT_DOCS_PATH}`,
  };
}
