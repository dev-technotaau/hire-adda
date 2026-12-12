/**
 * The AI agents dashboard's words and colours (11 Dec 2026): what the
 * backend's codes (src/agent-traffic/catalog.ts) say to a person, and the
 * colour each feature and kind of agent keeps on every chart. Colours come
 * from the visitor analytics' validated palette (visits/viz.tsx VIZ.series)
 * in fixed order and follow the thing, never its rank. The four features'
 * were validated together (dataviz validate_palette, light: every gate
 * passes; MCP's green and discovery's yellow are under 3:1 against white, so
 * every chart with them carries values and a table view).
 */
import { VIZ, fmtDay } from '@/components/super-admin/visits/viz';
import type { AgentChannel } from '@/types/ai-agents';

export const CHANNELS: AgentChannel[] = ['search', 'markdown', 'mcp', 'discovery'];

export const CHANNEL_LABEL: Record<AgentChannel, string> = {
  search: 'Search',
  markdown: 'Pages as Markdown',
  mcp: 'MCP server',
  discovery: 'Discovery files',
};

export const CHANNEL_NOTE: Record<AgentChannel, string> = {
  search: 'Questions to /.well-known/search and the MCP search tool',
  markdown: 'Pages read as Markdown: Accept: text/markdown, .md addresses and MCP read_page',
  mcp: 'Every request to /mcp: initialize, tools/list, tools/call…',
  discovery:
    'llms.txt, llms-full.txt, OpenAPI, the AI and API catalogs, the MCP server card, tdmrep.json',
};

export const CHANNEL_COLOUR: Record<AgentChannel, string> = {
  search: VIZ.series[0],
  markdown: VIZ.series[1],
  mcp: VIZ.series[2],
  discovery: VIZ.series[3],
};

export const KIND_LABEL: Record<string, string> = {
  ai_assistant: 'AI assistant',
  ai_search: 'AI search',
  ai_training: 'AI training crawler',
  search_engine: 'Search engine',
  social: 'Link preview',
  archive: 'Web archive',
  seo: 'SEO tool or scraper',
  tool: 'Tool or library',
  monitor: 'Uptime check',
  browser: 'Browser',
  other_bot: 'Other bot',
  unknown: 'No user agent',
};

export const KIND_NOTE: Record<string, string> = {
  ai_assistant: 'Fetches while answering a person: ChatGPT-User, Claude-User, Perplexity-User…',
  ai_search: 'AI search indexes: OAI-SearchBot, Claude-SearchBot, PerplexityBot…',
  ai_training: 'Crawls for model training: GPTBot, ClaudeBot, CCBot…',
  search_engine: 'Googlebot, Bingbot, Applebot…',
  social: 'Link previews: WhatsApp, Slackbot, LinkedInBot…',
  archive: 'The Internet Archive and others',
  seo: 'AhrefsBot, SemrushBot, commercial scrapers',
  tool: 'curl, python-requests, node and other libraries',
  monitor: 'Uptime checks, our own included',
  browser: 'A person in a browser',
  other_bot: 'A bot not known by name',
  unknown: 'Sent no user agent',
};

/** The kinds that keep a colour of their own; the rest share "other" grey */
const KIND_COLOUR: Record<string, string> = {
  ai_assistant: VIZ.series[0],
  ai_search: VIZ.series[1],
  ai_training: VIZ.series[2],
  search_engine: VIZ.series[3],
  tool: VIZ.series[4],
  monitor: VIZ.series[5],
  other_bot: VIZ.series[6],
};
export const kindColour = (kind: string): string => KIND_COLOUR[kind] ?? VIZ.other;
export const kindLabel = (kind: string | null | undefined): string =>
  (kind && KIND_LABEL[kind]) || kind || '—';

export const OUTCOME_LABEL: Record<string, string> = {
  // Search
  answered: 'Answered',
  nothing_found: 'Nothing found',
  partial: 'Partly answered',
  rate_limited: 'Rate limited',
  bad_request: 'Bad request',
  unavailable: 'Unavailable',
  docs: 'Usage or docs',
  off: 'Switched off',
  // Markdown
  rendered: 'Converted',
  cached: 'From the kept copy',
  not_modified: 'Not modified (304)',
  redirect: 'Redirect',
  error_page: 'Error page',
  busy: 'Too busy',
  fallback: 'Fell back to HTML',
  not_found: 'No Markdown copy',
  // MCP
  ok: 'OK',
  rpc_error: 'JSON-RPC error',
  tool_error: 'Tool error',
  notification: 'Notification',
  refused: 'Refused',
  internal_error: 'Internal error',
  // Discovery
  served: 'Served',
  error: 'Error',
};
export const outcomeLabel = (o: string | null | undefined) => (o && OUTCOME_LABEL[o]) || o || '—';

/** How an outcome reads as a status (always with its words) */
export function outcomeTone(o: string): 'good' | 'warning' | 'serious' | 'critical' | 'neutral' {
  if (['answered', 'rendered', 'cached', 'not_modified', 'ok', 'served'].includes(o)) return 'good';
  if (['nothing_found', 'partial', 'redirect', 'docs', 'notification'].includes(o))
    return 'neutral';
  if (
    [
      'rate_limited',
      'bad_request',
      'not_found',
      'refused',
      'tool_error',
      'rpc_error',
      'off',
    ].includes(o)
  )
    return 'warning';
  if (['fallback', 'error_page'].includes(o)) return 'serious';
  return 'critical';
}

export const REASON_LABEL: Record<string, string> = {
  busy: 'Too many renders at once',
  too_large: 'Page over 6 MiB',
  timeout: 'Render timed out',
  not_html: 'Not an HTML page',
  no_location: 'Redirect without a Location',
  render_failed: 'Render failed',
  no_markdown_copy: 'No Markdown copy (private or sign-in page)',
  METHOD_NOT_ALLOWED: 'Method not allowed',
  QUERY_MISSING: 'No question',
  QUERY_TOO_LONG: 'Question too long',
  BODY_TOO_LARGE: 'Body too large',
  BAD_JSON: 'Body not valid JSON',
  UNSUPPORTED_BODY: 'Body type not taken',
  BAD_QUESTION: 'The API refused the question',
};
export const reasonLabel = (r: string | null | undefined) => (r && REASON_LABEL[r]) || r || '—';

export const DOOR_LABEL: Record<string, string> = {
  well_known: '/.well-known/search',
  mcp: 'MCP',
  accept: 'Accept: text/markdown',
  md_address: '.md address',
  'llms.txt': '/llms.txt',
  'llms-full.txt': '/llms-full.txt',
  openapi: 'OpenAPI (/developers/agents/openapi.json)',
  'mcp-server-card': 'MCP server card',
  'ai-catalog': 'AI catalog (/.well-known/ai-catalog.json)',
  'api-catalog': 'API catalog (/.well-known/api-catalog)',
  tdmrep: 'TDMRep (/.well-known/tdmrep.json)',
};
export const doorLabel = (d: string | null | undefined) => (d && DOOR_LABEL[d]) || d || '—';

export const RPC_CODE_LABEL: Record<string, string> = {
  '-32700': 'Parse error',
  '-32600': 'Invalid request',
  '-32601': 'Method not found',
  '-32602': 'Invalid params',
  '-32603': 'Internal error',
  '-32020': 'Header mismatch',
  '-32022': 'Unsupported protocol version',
};
export const rpcCodeLabel = (code: string | number | null | undefined) =>
  code === null || code === undefined
    ? '—'
    : `${RPC_CODE_LABEL[String(code)] ?? 'Error'} (${code})`;

export const SEARCH_TYPE_LABEL: Record<string, string> = {
  jobs: 'Jobs',
  companies: 'Companies',
  community: 'Community posts',
  pages: 'Pages',
  help: 'Help answers',
};

export const RESULT_KIND_LABEL: Record<string, string> = {
  job: 'Jobs',
  landing: 'Job listing pages',
  company: 'Companies',
  vendor: 'Recruitment agencies',
  directory: 'Directory pages',
  reviews: 'Review pages',
  plan: 'Plans',
  post: 'Community posts',
  help: 'Help answers',
  page: 'Site pages',
};

/** An hour or day of the series as a chart's axis says it */
export function bucketLabel(key: string, bucket: 'hour' | 'day', manyDays = false): string {
  if (bucket === 'day') return fmtDay(key);
  const [day, hour] = key.split('T');
  return manyDays ? `${fmtDay(day)} ${hour}` : (hour ?? key);
}

/** The change from the period before: null when there was nothing before */
export const changeOf = (now: number, before: number): number | null =>
  before > 0 ? (now - before) / before : null;

/** A share, or null when there is nothing to share */
export const shareOf = (part: number, whole: number): number | null =>
  whole > 0 ? part / whole : null;

/** Milliseconds as people read them: 182 ms, 1.4 s */
export function fmtDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
}

/** Bytes as people read them */
export function fmtBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
