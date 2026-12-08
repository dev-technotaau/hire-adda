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
 *   visitor sees it, whoever asks.
 *
 * AGENT_SEARCH=off and AGENT_MARKDOWN=off switch the first and the last off
 * without a deploy of new code (an env change and a restart).
 */

export const AGENT_SEARCH_PATH = '/.well-known/search';
export const AGENT_DOCS_PATH = '/developers/agents';

/**
 * What our robots.txt already says (Tiers 5 and 6: AI search engines,
 * assistants and training crawlers may read every public page), as the
 * Content-Signal header says it. Change the two together.
 */
export const CONTENT_SIGNAL = 'ai-train=yes, search=yes, ai-input=yes';

/**
 * Content-Signal for the Markdown copy of a page that keeps search engines out
 * (noindex: a job whose source doesn't allow indexing, a thin landing page, a
 * sign-in page): not for search, AI answers or training either, as
 * /.well-known/search never offers such pages to agents (8 Dec 2026).
 */
export const CONTENT_SIGNAL_NOINDEX = 'ai-train=no, search=no, ai-input=no';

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
      'Every page is also available as Markdown: send Accept: text/markdown.',
    endpoint: `${origin}${AGENT_SEARCH_PATH}?q={query}`,
    method: 'GET',
    documentation: `${origin}${AGENT_DOCS_PATH}`,
  };
}
