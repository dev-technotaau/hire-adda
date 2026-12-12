/**
 * The super-admin AI agents dashboard's data (11 Dec 2026): the backend's
 * reports at /api/v1/super-admin/ai-agents (src/agent-traffic/report.ts).
 */

export type AgentChannel = 'search' | 'markdown' | 'mcp' | 'discovery';

export interface AgentTrafficQuery {
  from?: string;
  to?: string;
  agent?: string;
  kind?: string;
  channel?: AgentChannel;
  outcome?: string;
  door?: string;
  q?: string;
  page?: number;
  limit?: number;
  sort?: '-at' | 'at' | '-durationMs' | 'durationMs' | '-status' | 'status';
}

export interface AgentPeriod {
  from: string;
  to: string;
  prevFrom: string;
  prevTo: string;
  bucket: 'hour' | 'day';
}

export interface KeyCount {
  key: string;
  count: number;
}

export interface Latency {
  key: string;
  p50: number | null;
  p95: number | null;
  count: number;
}

/** A series over the period: one point an hour or a day, every key on each */
export interface SeriesData {
  keys: string[];
  points: Array<Record<string, number | string>>;
}

export interface TopAgent {
  agent: string;
  kind: string;
  n: number;
  last: string;
}

export interface TokenSavings {
  pages: number;
  htmlTokens: number;
  markdownTokens: number;
  saved: number;
  reduction: number | null;
}

export interface AgentHealth {
  total: number;
  failed: number;
  limited: number;
  agents: number;
}

export interface AgentOverview {
  period: AgentPeriod;
  channels: { now: Record<AgentChannel, number>; before: Record<AgentChannel, number> };
  health: { now: AgentHealth; before: AgentHealth };
  tokens: { now: TokenSavings; before: TokenSavings };
  latency: Latency[];
  series: SeriesData;
  outcomes: Array<{ channel: AgentChannel; outcome: string; count: number }>;
  agents: Array<{
    agent: string;
    kind: string;
    total: number;
    search: number;
    markdown: number;
    mcp: number;
    discovery: number;
    failed: number;
    last: string;
  }>;
  kinds: Array<{ kind: string; count: number; agents: number }>;
}

export interface AgentSearchReport {
  period: AgentPeriod;
  totals: {
    questions: number;
    before: number;
    answered: number;
    nothingFound: number;
    partial: number;
    rateLimited: number;
    badRequest: number;
    unavailable: number;
    docs: number;
    agents: number;
    distinctQuestions: number;
    avgResults: number | null;
  };
  series: SeriesData;
  doors: KeyCount[];
  methods: KeyCount[];
  formats: KeyCount[];
  limits: KeyCount[];
  results: KeyCount[];
  types: KeyCount[];
  kinds: KeyCount[];
  questions: Array<{
    question: string;
    n: number;
    avgResults: number | null;
    nothing: number;
    agents: number;
    last: string;
  }>;
  nothingFound: Array<{ question: string; n: number; agents: number; last: string }>;
  latency: Latency[];
  apiCache: { hit: number; checked: number };
  agents: TopAgent[];
}

export interface AgentMarkdownReport {
  period: AgentPeriod;
  totals: {
    requests: number;
    before: number;
    rendered: number;
    cached: number;
    notModified: number;
    redirect: number;
    errorPage: number;
    rateLimited: number;
    busy: number;
    fallback: number;
    notFound: number;
    pages: number;
    agents: number;
  };
  tokens: {
    now: TokenSavings;
    before: TokenSavings;
    series: Array<Record<string, number | string>>;
  };
  series: SeriesData;
  doors: KeyCount[];
  reasons: Array<{ outcome: string; reason: string | null; count: number }>;
  pages: Array<{
    path: string;
    count: number;
    served: number;
    fallbacks: number;
    tokensSaved: number;
    avgTokens: number | null;
    agents: number;
    last: string;
  }>;
  fallbackPages: Array<{
    path: string;
    outcome: string;
    reason: string | null;
    count: number;
    last: string;
  }>;
  statuses: KeyCount[];
  sizes: KeyCount[];
  latency: Latency[];
  agents: TopAgent[];
}

export interface AgentMcpReport {
  period: AgentPeriod;
  totals: {
    requests: number;
    before: number;
    ok: number;
    rpcError: number;
    toolError: number;
    notification: number;
    refused: number;
    badRequest: number;
    internalError: number;
    toolCalls: number;
    clients: number;
    agents: number;
  };
  methods: Array<{
    method: string;
    count: number;
    errors: number;
    p50: number | null;
    p95: number | null;
  }>;
  series: SeriesData;
  tools: Array<{
    tool: string;
    count: number;
    toolErrors: number;
    rpcErrors: number;
    p50: number | null;
    p95: number | null;
  }>;
  rpcCodes: KeyCount[];
  clients: Array<{
    client: string;
    version: string | null;
    count: number;
    agents: number;
    last: string;
  }>;
  protocols: KeyCount[];
  outcomes: KeyCount[];
  statuses: KeyCount[];
  agents: TopAgent[];
}

export interface AgentDiscoveryReport {
  period: AgentPeriod;
  totals: { requests: number; before: number; agents: number };
  files: Array<{ file: string; count: number; notModified: number; agents: number; last: string }>;
  series: SeriesData;
  agentFiles: Array<{ agent: string; kind: string; file: string; count: number; last: string }>;
  statuses: KeyCount[];
}

export interface AgentRow {
  agent: string;
  kind: string;
  total: number;
  search: number;
  markdown: number;
  mcp: number;
  discovery: number;
  failed: number;
  rateLimited: number;
  tokensSaved: number;
  first: string;
  last: string;
  userAgents: Array<{ userAgent: string; count: number }>;
}

export interface AgentAgentsReport {
  period: AgentPeriod;
  agents: AgentRow[];
  kinds: Array<{ kind: string; count: number; agents: number }>;
  weekHour: Array<{ dow: number; hour: number; count: number }>;
  series: SeriesData;
}

export interface AgentEventRow {
  id: string;
  at: string;
  channel: AgentChannel;
  door: string | null;
  method: string | null;
  outcome: string;
  reason: string | null;
  status: number | null;
  agent: string;
  agentKind: string;
  userAgent: string | null;
  path: string | null;
  question: string | null;
  format: string | null;
  types: string[];
  limit: number | null;
  results: number | null;
  resultKinds: Record<string, number> | null;
  tool: string | null;
  client: string | null;
  clientVersion: string | null;
  protocol: string | null;
  rpcCode: number | null;
  htmlBytes: number | null;
  markdownBytes: number | null;
  tokens: number | null;
  cache: string | null;
  durationMs: number | null;
}

export interface AgentEventsPage {
  items: AgentEventRow[];
  pagination: { page: number; limit: number; total: number; pages: number };
}

export interface AgentEventsExport {
  rows: AgentEventRow[];
  total: number;
  truncated: boolean;
}

export interface AgentLive {
  since: string;
  lastHour: number;
  lastFiveMinutes: number;
  series: SeriesData;
  latest: AgentEventRow[];
}
