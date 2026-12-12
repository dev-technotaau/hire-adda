/**
 * What AI agents ask of the site's agent features (11 Dec 2026), for the
 * super-admin AI agents dashboard (/super-admin/ai-agents; backend
 * src/agent-traffic). Recorded: every search question (/.well-known/search
 * and the MCP search tool), page as Markdown (Accept: text/markdown, .md
 * addresses, the MCP read_page tool), MCP call and discovery file, with how
 * it went. Each carries the agent's user agent and what it asked, never an
 * address or a cookie. The API hides contact details in questions.
 *
 * - A request only adds to a queue on globalThis: proxy.ts and
 *   instrumentation.ts are separate bundles, each with its own module copy.
 * - instrumentation.ts starts the one timer that sends the queue to the API
 *   every FLUSH_MS (startAgentTraffic), BATCH events a request. A timer made
 *   during a request would hold that request in memory (frontend heap OOM,
 *   6 Dec 2026).
 * - At most MAX_QUEUE events wait. Past that, and when the API refuses a
 *   batch, they're dropped and counted. A batch the API couldn't take now is
 *   tried again at the next flush.
 * - Nothing here throws into a request.
 *
 * The words match the backend's (src/agent-traffic/catalog.ts); a test reads
 * that file and holds the two together.
 */
import { agentOf, type AgentKind } from './agents';

export const AGENT_CHANNELS = ['search', 'markdown', 'mcp', 'discovery'] as const;
export type AgentChannel = (typeof AGENT_CHANNELS)[number];

/** The discovery files counted (door of a discovery event) */
export type DiscoveryFile =
  | 'llms.txt'
  | 'llms-full.txt'
  | 'openapi'
  | 'mcp-server-card'
  | 'ai-catalog'
  | 'api-catalog'
  | 'tdmrep';

/** What a feature knows about one thing an agent asked */
export interface AgentEventInput {
  channel: AgentChannel;
  /** search: well_known | mcp; markdown: accept | md_address | mcp; discovery: the file */
  door?: string | null;
  /** The HTTP method, or the MCP method */
  method?: string | null;
  outcome: string;
  reason?: string | null;
  status?: number | null;
  /** The page (its query is dropped here and by the API), or the file */
  path?: string | null;
  question?: string | null;
  format?: 'markdown' | 'json' | null;
  types?: string[] | null;
  limit?: number | null;
  results?: number | null;
  resultKinds?: Record<string, number> | null;
  tool?: string | null;
  client?: string | null;
  clientVersion?: string | null;
  protocol?: string | null;
  rpcCode?: number | null;
  htmlBytes?: number | null;
  markdownBytes?: number | null;
  tokens?: number | null;
  cache?: string | null;
  durationMs?: number | null;
}

/** An event as it is sent */
export interface AgentEvent extends AgentEventInput {
  at: string;
  agent: string;
  agentKind: AgentKind;
  userAgent: string | null;
}

/** The most events waiting */
export const MAX_QUEUE = 5_000;
/** Events a request to the API (it takes up to 200) */
export const BATCH = 100;
export const FLUSH_MS = 10_000;
const SEND_TIMEOUT_MS = 5_000;

export interface AgentTrafficStats {
  /** Recorded by the features */
  recorded: number;
  /** Taken by the API */
  sent: number;
  /** Never sent: the queue was full, or the API refused them */
  dropped: number;
  /** Batches the API couldn't take then (tried again later) */
  failed: number;
}

interface TrafficState {
  queue: AgentEvent[];
  stats: AgentTrafficStats;
  started: boolean;
  sending: boolean;
}

const scope = globalThis as typeof globalThis & { __hireAddaAgentTraffic?: TrafficState };

/** The process's queue and counters (read by /api/metrics) */
export function agentTrafficState(): TrafficState {
  if (!scope.__hireAddaAgentTraffic) {
    scope.__hireAddaAgentTraffic = {
      queue: [],
      stats: { recorded: 0, sent: 0, dropped: 0, failed: 0 },
      started: false,
      sending: false,
    };
  }
  return scope.__hireAddaAgentTraffic;
}

const cut = (value: string | null | undefined, max: number): string | null => {
  const s = typeof value === 'string' ? value.trim().slice(0, max) : '';
  return s === '' ? null : s;
};

const count = (value: number | null | undefined): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : null;

/** A page without its query or fragment */
export const pathOnly = (path: string | null | undefined): string | null =>
  cut(path ? path.split(/[?#]/)[0] : null, 300);

/** Note one thing an agent asked: `headers` are its request's (for its user agent) */
export function recordAgentEvent(headers: Headers | null, input: AgentEventInput): void {
  try {
    const state = agentTrafficState();
    state.stats.recorded += 1;
    if (state.queue.length >= MAX_QUEUE) {
      state.stats.dropped += 1;
      return;
    }
    const userAgent = cut(headers?.get('user-agent'), 300);
    const agent = agentOf(userAgent);
    state.queue.push({
      at: new Date().toISOString(),
      channel: input.channel,
      door: cut(input.door, 32),
      method: cut(input.method, 48),
      outcome: input.outcome,
      reason: cut(input.reason, 48),
      status: count(input.status),
      agent: agent.name,
      agentKind: agent.kind,
      userAgent,
      path: pathOnly(input.path),
      question: cut(input.question, 300),
      format: input.format ?? null,
      types: input.types?.slice(0, 10) ?? [],
      limit: count(input.limit),
      results: count(input.results),
      resultKinds: input.resultKinds ?? null,
      tool: cut(input.tool, 64),
      client: cut(input.client, 80),
      clientVersion: cut(input.clientVersion, 40),
      protocol: cut(input.protocol, 24),
      rpcCode: count(input.rpcCode),
      htmlBytes: count(input.htmlBytes),
      markdownBytes: count(input.markdownBytes),
      tokens: count(input.tokens),
      cache: cut(input.cache, 16),
      durationMs: count(input.durationMs),
    });
  } catch {
    // Never into a request
  }
}

const backendUrl = () =>
  process.env.BACKEND_INTERNAL_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:5000/api/v1';

/** What became of a batch: taken, to try again, or refused (never again) */
export type SendResult = 'sent' | 'retry' | 'refused';

/** One batch to the API, as this site's own server (the BFF secret and its server mark) */
export async function sendBatch(events: AgentEvent[]): Promise<SendResult> {
  const secret = process.env.BFF_SECRET;
  // Without the secret the API takes nothing (a local run): nothing to send to
  if (!secret) return 'refused';
  try {
    const res = await fetch(`${backendUrl().replace(/\/+$/, '')}/internal/agent-events`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-bff-secret': secret,
        'x-bff-caller': 'server',
      },
      body: JSON.stringify({ events }),
      cache: 'no-store',
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    if (res.ok) return 'sent';
    // The API refused the batch itself (it won't fit later either); busy or away: later
    return res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429
      ? 'refused'
      : 'retry';
  } catch {
    return 'retry';
  }
}

/** Send what waits, BATCH at a time; a batch the API couldn't take goes back for the next flush */
export async function flushAgentTraffic(send = sendBatch): Promise<void> {
  const state = agentTrafficState();
  if (state.sending || state.queue.length === 0) return;
  state.sending = true;
  try {
    while (state.queue.length > 0) {
      const batch = state.queue.splice(0, BATCH);
      const result = await send(batch);
      if (result === 'sent') {
        state.stats.sent += batch.length;
        continue;
      }
      if (result === 'refused') {
        state.stats.dropped += batch.length;
        continue;
      }
      state.stats.failed += 1;
      // Back to the front, as far as there is room; the newest wait their turn
      const room = Math.max(0, MAX_QUEUE - state.queue.length);
      const back = batch.slice(0, room);
      state.queue.unshift(...back);
      state.stats.dropped += batch.length - back.length;
      break;
    }
  } finally {
    state.sending = false;
  }
}

/**
 * Send the queue every FLUSH_MS (once per process, from instrumentation.ts:
 * never from a request). Production only; AGENT_TRAFFIC=off stops it.
 */
export function startAgentTraffic(): void {
  const state = agentTrafficState();
  if (state.started || process.env.NODE_ENV !== 'production') return;
  if (process.env.AGENT_TRAFFIC === 'off') return;
  state.started = true;
  const timer = setInterval(() => {
    flushAgentTraffic().catch(() => undefined);
  }, FLUSH_MS);
  // Never what keeps a stopping process alive
  timer.unref?.();
}

/** Milliseconds since `started`, for an event's durationMs */
export const since = (started: number): number => Math.max(0, Date.now() - started);

/** The discovery files the proxy answers, by their address */
const DISCOVERY_PATHS: Record<string, DiscoveryFile> = {
  '/.well-known/ai-catalog.json': 'ai-catalog',
  '/.well-known/api-catalog': 'api-catalog',
  '/.well-known/tdmrep.json': 'tdmrep',
  '/mcp/server-card': 'mcp-server-card',
};

/** The discovery file at this address, if it is one the dashboard counts */
export const discoveryFileAt = (pathname: string): DiscoveryFile | null =>
  DISCOVERY_PATHS[pathname] ?? null;

/** A discovery file fetched: llms.txt, the catalogs, the MCP server card, the OpenAPI document */
export function recordDiscovery(
  headers: Headers,
  file: DiscoveryFile,
  method: string,
  status: number,
  started: number,
): void {
  // A browser's preflight asks for nothing
  if (method.toUpperCase() === 'OPTIONS') return;
  recordAgentEvent(headers, {
    channel: 'discovery',
    door: file,
    method: method.toUpperCase(),
    outcome:
      status === 304
        ? 'not_modified'
        : status >= 500
          ? 'error'
          : status >= 400
            ? 'refused'
            : 'served',
    status,
    durationMs: since(started),
  });
}
