/**
 * Our MCP server (9 Dec 2026): POST /mcp, answered from proxy.ts. Model
 * Context Protocol over Streamable HTTP, stateless, plain JSON answers (no
 * event streams): two tools that only read (lib/agent/mcp/tools.ts). Docs at
 * /developers/agents#mcp; its card at /mcp/server-card (server-card.ts).
 *
 * - 2026-07-28 requests (params._meta names the version): the headers must
 *   match the body (MCP-Protocol-Version, Mcp-Method, and Mcp-Name for a
 *   tool call) or 400 with -32020; a version we don't speak is 400 with
 *   -32022 and the ones we do; no client capabilities is 400 with -32602; a
 *   method we don't have is 404 with -32601.
 * - Earlier clients (2025-11-25, 2025-06-18, 2025-03-26) start with
 *   `initialize` and carry on without a session: we give out no
 *   Mcp-Session-Id. A version header we don't speak is 400.
 * - A notification (no id) is accepted: 202, no body.
 * - GET and DELETE: 405 (no event streams, no sessions to end); a browser
 *   that opens /mcp goes to the docs. OPTIONS: what's allowed.
 * - Origin: a request from a web page elsewhere is refused (403), as the
 *   spec asks of every server. There's no CORS: our own tools and servers'
 *   clients don't need it.
 * - At most MAX_BODY bytes; one message at a time (no batches).
 *
 * Nothing here signs anyone in or reads a cookie. Answers are never stored
 * (no-store) or indexed (X-Robots-Tag).
 */
import { NextResponse, type NextRequest } from 'next/server';
import { prefersHtml } from '../accept';
import { readBody } from '../search/request';
import { AGENT_ANSWER_CSP, AGENT_DOCS_PATH, siteOrigin } from '../site';
import {
  MCP_INSTRUCTIONS,
  MCP_LEGACY_VERSIONS,
  MCP_MODERN_VERSION,
  MCP_SERVER_DESCRIPTION,
  MCP_SERVER_ID,
  MCP_SERVER_TITLE,
  MCP_SERVER_VERSION,
  MCP_TTL_MS,
  MCP_VERSIONS,
  META_CLIENT_CAPABILITIES,
  META_PROTOCOL_VERSION,
  META_SERVER_INFO,
  RPC_ERROR,
} from './protocol';
import { callTool, TOOLS } from './tools';
import { recordAgentEvent, since } from '../traffic';

/** The biggest message taken: a tool call is a few hundred bytes */
const MAX_BODY = 64 * 1024;
const ALLOW = 'POST, OPTIONS';

type Id = string | number;
type Json = Record<string, unknown>;

/** Our name and version, as both revisions name a server */
function serverInfo(origin: string) {
  return {
    name: MCP_SERVER_ID,
    title: MCP_SERVER_TITLE,
    version: MCP_SERVER_VERSION,
    description: MCP_SERVER_DESCRIPTION,
    websiteUrl: `${origin}${AGENT_DOCS_PATH}#mcp`,
  };
}

function reply(
  status: number,
  body: Json | null,
  extra: Record<string, string> = {},
): NextResponse {
  const headers = new Headers({
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': AGENT_ANSWER_CSP,
    Link: `<${siteOrigin()}${AGENT_DOCS_PATH}#mcp>; rel="service-doc"`,
    ...extra,
  });
  if (body === null) return new NextResponse(null, { status, headers });
  headers.set('Content-Type', 'application/json');
  return new NextResponse(JSON.stringify(body), { status, headers });
}

const result = (id: Id, value: Json, status = 200) =>
  reply(status, { jsonrpc: '2.0', id, result: value });

function error(
  status: number,
  id: Id | null,
  code: number,
  message: string,
  data?: Json,
): NextResponse {
  return reply(status, {
    jsonrpc: '2.0',
    id,
    error: data === undefined ? { code, message } : { code, message, data },
  });
}

/** Whether a request from this Origin may be answered: none (not a browser), or our own site */
function originAllowed(request: NextRequest): boolean {
  const origin = request.headers.get('origin');
  if (origin === null) return true;
  const own = new Set([siteOrigin()]);
  const host = request.headers.get('host');
  if (host) own.add(`https://${host}`);
  return own.has(origin);
}

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const validId = (id: unknown): id is Id =>
  (typeof id === 'string' && id.length <= 256) || (typeof id === 'number' && Number.isFinite(id));

/** A tool call's answer in either revision's shape */
async function toolCall(
  request: NextRequest,
  id: Id,
  params: Json,
  modern: boolean,
): Promise<NextResponse> {
  const name = params.name;
  const args = params.arguments === undefined ? {} : params.arguments;
  if (typeof name !== 'string' || !isObject(args)) {
    return error(
      modern ? 400 : 200,
      id,
      RPC_ERROR.INVALID_PARAMS,
      'A tool call needs params.name and, if any, params.arguments as an object.',
    );
  }
  const answer = await callTool(request.headers, name, args);
  if (!answer)
    return error(200, id, RPC_ERROR.INVALID_PARAMS, `Unknown tool: ${name.slice(0, 128)}`);
  return result(id, {
    ...(modern ? { resultType: 'complete' } : {}),
    content: [{ type: 'text', text: answer.text }],
    ...(answer.isError ? { isError: true } : {}),
  });
}

const toolsList = (modern: boolean): Json =>
  modern
    ? { resultType: 'complete', tools: TOOLS, ttlMs: MCP_TTL_MS, cacheScope: 'public' }
    : { tools: TOOLS };

/** A 2026-07-28 request: checked against its headers, then answered statelessly */
async function modern(
  request: NextRequest,
  message: Json,
  id: Id | null,
  params: Json,
): Promise<NextResponse> {
  const method = message.method as string;
  // A notification: nothing to answer (this revision sets no header rules for them)
  if (id === null) return reply(202, null);
  const meta = isObject(params._meta) ? params._meta : {};
  const version = meta[META_PROTOCOL_VERSION];
  const header = request.headers.get('mcp-protocol-version');
  if (typeof version !== 'string' || !isObject(meta[META_CLIENT_CAPABILITIES])) {
    return error(
      400,
      id,
      RPC_ERROR.INVALID_PARAMS,
      `params._meta needs "${META_PROTOCOL_VERSION}" and "${META_CLIENT_CAPABILITIES}".`,
    );
  }
  if (header === null || header !== version) {
    return error(
      400,
      id,
      RPC_ERROR.HEADER_MISMATCH,
      `Header mismatch: MCP-Protocol-Version header value '${(header ?? '').slice(0, 32)}' does not match body value '${version.slice(0, 32)}'`,
    );
  }
  if (version !== MCP_MODERN_VERSION) {
    return error(
      400,
      id,
      RPC_ERROR.UNSUPPORTED_VERSION,
      `Unsupported protocol version: ${version.slice(0, 32)}`,
      {
        supported: [MCP_MODERN_VERSION],
        requested: version.slice(0, 32),
      },
    );
  }
  const methodHeader = request.headers.get('mcp-method');
  if (methodHeader !== method) {
    return error(
      400,
      id,
      RPC_ERROR.HEADER_MISMATCH,
      `Header mismatch: Mcp-Method header value '${(methodHeader ?? '').slice(0, 64)}' does not match body value '${method.slice(0, 64)}'`,
    );
  }
  if (method === 'tools/call') {
    const nameHeader = request.headers.get('mcp-name');
    const name = typeof params.name === 'string' ? params.name : '';
    if (nameHeader !== name) {
      return error(
        400,
        id,
        RPC_ERROR.HEADER_MISMATCH,
        `Header mismatch: Mcp-Name header value '${(nameHeader ?? '').slice(0, 128)}' does not match body value '${name.slice(0, 128)}'`,
      );
    }
  }
  const origin = siteOrigin();
  switch (method) {
    case 'server/discover':
      return result(id, {
        resultType: 'complete',
        supportedVersions: [MCP_MODERN_VERSION],
        capabilities: { tools: {} },
        _meta: { [META_SERVER_INFO]: serverInfo(origin) },
        instructions: MCP_INSTRUCTIONS,
        ttlMs: MCP_TTL_MS,
        cacheScope: 'public',
      });
    case 'tools/list':
      return result(id, toolsList(true));
    case 'tools/call':
      return toolCall(request, id, params, true);
    case 'ping':
      return result(id, { resultType: 'complete' });
    default:
      return error(404, id, RPC_ERROR.METHOD_NOT_FOUND, `Method not found: ${method.slice(0, 64)}`);
  }
}

/** An earlier revision's request: `initialize`, then calls with no session */
async function legacy(
  request: NextRequest,
  message: Json,
  id: Id | null,
  params: Json,
): Promise<NextResponse> {
  const method = message.method as string;
  const header = request.headers.get('mcp-protocol-version');
  // Before 2025-06-18 clients sent no version header: taken as 2025-03-26.
  // `initialize` negotiates the version in its body, whatever the header says.
  if (
    method !== 'initialize' &&
    header !== null &&
    !(MCP_LEGACY_VERSIONS as readonly string[]).includes(header)
  ) {
    return error(
      400,
      id,
      RPC_ERROR.INVALID_REQUEST,
      `Unsupported protocol version: ${header.slice(0, 32)}`,
      {
        supported: [...MCP_VERSIONS],
      },
    );
  }
  // notifications/initialized and the rest: nothing to answer
  if (id === null) return reply(202, null);

  switch (method) {
    case 'initialize': {
      const asked = params.protocolVersion;
      const version =
        typeof asked === 'string' && (MCP_LEGACY_VERSIONS as readonly string[]).includes(asked)
          ? asked
          : MCP_LEGACY_VERSIONS[0];
      return result(id, {
        protocolVersion: version,
        capabilities: { tools: { listChanged: false } },
        serverInfo: serverInfo(siteOrigin()),
        instructions: MCP_INSTRUCTIONS,
      });
    }
    case 'ping':
      return result(id, {});
    case 'tools/list':
      return result(id, toolsList(false));
    case 'tools/call':
      return toolCall(request, id, params, false);
    default:
      return error(200, id, RPC_ERROR.METHOD_NOT_FOUND, `Method not found: ${method.slice(0, 64)}`);
  }
}

/** Whether a message belongs to the current revision: its _meta or its header say so */
function isModern(request: NextRequest, method: string, params: Json): boolean {
  if (method === 'initialize') return false;
  if (isObject(params._meta) && params._meta[META_PROTOCOL_VERSION] !== undefined) return true;
  const header = request.headers.get('mcp-protocol-version');
  return header !== null && !(MCP_LEGACY_VERSIONS as readonly string[]).includes(header);
}

/** What the AI agents dashboard learns of an MCP request as it is read */
interface McpSeen {
  /** The JSON-RPC method, once the message is read */
  method?: string;
  params?: Json;
}

/** The client's name and version as the 2026-07-28 revision may carry them (beside its server info) */
const META_CLIENT_INFO = 'io.modelcontextprotocol/clientInfo';

const short = (value: unknown, max: number): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value.trim().slice(0, max) : null;

/** How an MCP request went, as the AI agents dashboard counts it */
function mcpOutcome(
  status: number,
  seen: McpSeen,
  rpcCode: number | null,
  toolError: boolean,
): string {
  if (status === 307) return 'docs';
  if (status === 403) return 'refused';
  if (status === 202) return 'notification';
  if (status >= 500) return 'internal_error';
  // An error before the message was read is a bad request; after, the call's own
  if (rpcCode !== null) return seen.method ? 'rpc_error' : 'bad_request';
  if (toolError) return 'tool_error';
  if (status >= 400) return 'bad_request';
  return 'ok';
}

/** The request's event for the AI agents dashboard (lib/agent/traffic.ts); never throws */
async function recordMcp(
  request: NextRequest,
  res: NextResponse,
  seen: McpSeen,
  started: number,
): Promise<void> {
  try {
    let rpcCode: number | null = null;
    let toolError = false;
    if ((res.headers.get('content-type') ?? '').startsWith('application/json')) {
      const body = (await res
        .clone()
        .json()
        .catch(() => null)) as Json | null;
      const failure = body && isObject(body.error) ? body.error : null;
      if (failure && typeof failure.code === 'number') rpcCode = failure.code;
      const answer = body && isObject(body.result) ? body.result : null;
      toolError = answer?.isError === true;
    }
    const params = seen.params ?? {};
    const meta = isObject(params._meta) ? params._meta : {};
    const client = isObject(params.clientInfo)
      ? params.clientInfo
      : isObject(meta[META_CLIENT_INFO])
        ? meta[META_CLIENT_INFO]
        : null;
    recordAgentEvent(request.headers, {
      channel: 'mcp',
      method: seen.method ?? request.method.toUpperCase(),
      outcome: mcpOutcome(res.status, seen, rpcCode, toolError),
      status: res.status,
      rpcCode,
      tool: seen.method === 'tools/call' ? short(params.name, 64) : null,
      client: client ? short(client.name, 80) : null,
      clientVersion: client ? short(client.version, 40) : null,
      protocol:
        short(meta[META_PROTOCOL_VERSION], 24) ??
        short(params.protocolVersion, 24) ??
        short(request.headers.get('mcp-protocol-version'), 24),
      durationMs: since(started),
    });
  } catch {
    // Never into a request
  }
}

export async function mcpResponse(request: NextRequest): Promise<NextResponse> {
  const started = Date.now();
  const seen: McpSeen = {};
  const res = await answerMcp(request, seen);
  // A browser's preflight asks nothing: not counted
  if (request.method.toUpperCase() !== 'OPTIONS') {
    recordMcp(request, res, seen, started).catch(() => undefined);
  }
  return res;
}

async function answerMcp(request: NextRequest, seen: McpSeen): Promise<NextResponse> {
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') return reply(204, null, { Allow: ALLOW });
  if (method !== 'POST') {
    // A person opening the address in a browser: the docs
    if ((method === 'GET' || method === 'HEAD') && prefersHtml(request.headers.get('accept'))) {
      return reply(307, null, { Location: `${siteOrigin()}${AGENT_DOCS_PATH}#mcp` });
    }
    const refused = error(
      405,
      null,
      RPC_ERROR.INVALID_REQUEST,
      'This MCP server takes POST only: it keeps no streams or sessions.',
    );
    refused.headers.set('Allow', ALLOW);
    return refused;
  }
  if (!originAllowed(request)) {
    return error(
      403,
      null,
      RPC_ERROR.INVALID_REQUEST,
      'Requests from other sites are not answered.',
    );
  }
  const type = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') {
    return error(
      415,
      null,
      RPC_ERROR.INVALID_REQUEST,
      'Send one JSON-RPC message as application/json.',
    );
  }
  const body = await readBody(request, MAX_BODY);
  if (body === 'too-large') {
    return error(
      413,
      null,
      RPC_ERROR.INVALID_REQUEST,
      `The message is larger than ${MAX_BODY} bytes.`,
    );
  }
  let message: unknown;
  try {
    message = JSON.parse(body);
  } catch {
    return error(400, null, RPC_ERROR.PARSE, 'Parse error: the body is not valid JSON.');
  }
  if (Array.isArray(message)) {
    return error(
      400,
      null,
      RPC_ERROR.INVALID_REQUEST,
      'Send one message at a time: batches are not taken.',
    );
  }
  if (!isObject(message) || message.jsonrpc !== '2.0') {
    return error(400, null, RPC_ERROR.INVALID_REQUEST, 'Not a JSON-RPC 2.0 message.');
  }
  const hasId = 'id' in message && message.id !== undefined;
  if (hasId && !validId(message.id)) {
    return error(400, null, RPC_ERROR.INVALID_REQUEST, 'The id must be a string or a number.');
  }
  const id = hasId ? (message.id as Id) : null;
  if (typeof message.method !== 'string' || message.method === '') {
    // A response, or no method at all: a client sends us neither
    return error(400, id, RPC_ERROR.INVALID_REQUEST, 'Only requests and notifications are taken.');
  }
  seen.method = message.method.slice(0, 48);
  const params = message.params === undefined ? {} : message.params;
  if (!isObject(params)) {
    return error(400, id, RPC_ERROR.INVALID_PARAMS, 'params must be an object.');
  }
  seen.params = params;
  try {
    return isModern(request, message.method, params)
      ? await modern(request, message, id, params)
      : await legacy(request, message, id, params);
  } catch {
    return error(500, id, RPC_ERROR.INTERNAL, 'Something went wrong. Try again in a minute.');
  }
}
