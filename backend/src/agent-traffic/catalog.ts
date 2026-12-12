/**
 * The words of the AI agent traffic (11 Dec 2026): what the website records
 * of the agent features (frontend lib/agent/traffic.ts keeps the same lists;
 * its test reads this file), what POST /internal/agent-events takes
 * (ingest.ts) and what the super-admin AI agents dashboard reports
 * (report.ts).
 */

/** The agent features: a search question, a page as Markdown, an MCP call, a discovery file */
export const AGENT_CHANNELS = ['search', 'markdown', 'mcp', 'discovery'] as const;
export type AgentChannel = (typeof AGENT_CHANNELS)[number];

/** What kind of agent asked, from its user agent (frontend lib/agent/agents.ts) */
export const AGENT_KINDS = [
  /** Fetches on a person's request: ChatGPT-User, Claude-User, Perplexity-User… */
  'ai_assistant',
  /** AI search indexes: OAI-SearchBot, Claude-SearchBot, PerplexityBot… */
  'ai_search',
  /** Model-training crawlers: GPTBot, ClaudeBot, CCBot… */
  'ai_training',
  /** Googlebot, Bingbot, Applebot… */
  'search_engine',
  /** Link previews: WhatsApp, Slackbot, facebookexternalhit… */
  'social',
  /** Web archives */
  'archive',
  /** SEO tools and commercial scrapers */
  'seo',
  /** Libraries and command-line tools: curl, python-requests, node… */
  'tool',
  /** Uptime checks, our own included */
  'monitor',
  'browser',
  /** A bot we don't know by name */
  'other_bot',
  /** No user agent */
  'unknown',
] as const;
export type AgentKind = (typeof AGENT_KINDS)[number];

/** How each channel's event can end */
export const OUTCOMES: Record<AgentChannel, readonly string[]> = {
  search: [
    'answered',
    'nothing_found',
    /** Some sources failed; the rest answered */
    'partial',
    'rate_limited',
    'bad_request',
    /** The API failed and nothing else answered */
    'unavailable',
    /** No question: the usage, or the docs page for a browser */
    'docs',
    /** Search for agents is switched off */
    'off',
  ],
  markdown: [
    /** Converted now */
    'rendered',
    /** From the kept copy */
    'cached',
    'not_modified',
    'redirect',
    /** An error page (404, 500), converted with its status */
    'error_page',
    /** The request guard's 429 for the agent's address */
    'rate_limited',
    /** Too many renders at once (a .md address answers 503; Accept gets the HTML) */
    'busy',
    /** Couldn't be read as Markdown: the HTML page was served (a .md address answers 404) */
    'fallback',
    /** A .md address with no Markdown copy (signed-in areas, sign-in pages) */
    'not_found',
    'bad_request',
    /** Pages as Markdown are switched off */
    'off',
  ],
  mcp: [
    'ok',
    /** A JSON-RPC error: an unknown method or tool, bad params, a version we don't speak */
    'rpc_error',
    /** The tool answered with isError: the rate limit, a page with no Markdown copy… */
    'tool_error',
    /** A notification: nothing to answer (202) */
    'notification',
    /** From a web page on another site (403) */
    'refused',
    /** Not one JSON-RPC message, the wrong method or body */
    'bad_request',
    'internal_error',
    /** A browser opening /mcp: sent to the docs */
    'docs',
  ],
  /** refused: a 4xx (a method the file doesn't take); error: our 5xx */
  discovery: ['served', 'not_modified', 'refused', 'error'],
};

/** How a search question or a page as Markdown came */
export const DOORS: Record<AgentChannel, readonly string[]> = {
  search: ['well_known', 'mcp'],
  markdown: ['accept', 'md_address', 'mcp'],
  mcp: [],
  discovery: [
    'llms.txt',
    'llms-full.txt',
    'openapi',
    'mcp-server-card',
    'ai-catalog',
    'api-catalog',
    'tdmrep',
  ],
};

/** Why a page couldn't be served as Markdown (outcome `fallback` or `busy`) */
export const FALLBACK_REASONS = [
  'busy',
  'too_large',
  'timeout',
  'not_html',
  'no_location',
  'render_failed',
] as const;

/** Outcomes that are our failure, not the agent's: the dashboard's error rate */
export const FAILED_OUTCOMES = ['unavailable', 'busy', 'internal_error', 'error'] as const;

/** Outcomes where a page was served as Markdown with a body: what token savings count */
export const SERVED_MARKDOWN = ['rendered', 'cached'] as const;

/** How long the events are kept (agent-events-prune) */
export const RETENTION_DAYS = 90;
