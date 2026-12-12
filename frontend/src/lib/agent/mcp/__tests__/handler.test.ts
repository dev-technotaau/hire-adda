/** @jest-environment node */
/**
 * Our MCP server (lib/agent/mcp/handler.ts, 9 Dec 2026): the 2026-07-28
 * revision statelessly with its headers checked, the 2025 ones through
 * `initialize`, and what it refuses. The tools are mocked (tools.test.ts).
 */
import { NextRequest } from 'next/server';

const mockCall = jest.fn();
jest.mock('../tools', () => {
  const actual = jest.requireActual('../tools');
  return { ...actual, callTool: (...args: unknown[]) => mockCall(...args) };
});

import { mcpResponse } from '../handler';
import { TOOLS } from '../tools';
import { AGENT_ANSWER_CSP } from '../../site';
import { agentTrafficState } from '../../traffic';

const ORIGIN = 'https://hireadda.in';
const MODERN = '2026-07-28';
const META = {
  'io.modelcontextprotocol/protocolVersion': MODERN,
  'io.modelcontextprotocol/clientCapabilities': {},
};

beforeAll(() => {
  process.env.NEXT_PUBLIC_APP_URL = ORIGIN;
});
beforeEach(() => {
  mockCall.mockReset().mockResolvedValue({ text: '# Search results for: "x"', isError: false });
});

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(`${ORIGIN}/mcp`, {
    method: 'POST',
    headers: {
      host: 'hireadda.in',
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

/** A 2026-07-28 request with the headers that must match its body */
const modern = (
  method: string,
  params: Record<string, unknown> = {},
  extra: Record<string, string> = {},
) =>
  post(
    { jsonrpc: '2.0', id: 7, method, params: { ...params, _meta: META } },
    { 'mcp-protocol-version': MODERN, 'mcp-method': method, ...extra },
  );

const json = async (res: Response) => JSON.parse(await res.text());

describe('the 2026-07-28 revision', () => {
  it('answers server/discover with what we offer, and no session', async () => {
    const res = await mcpResponse(modern('server/discover'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json');
    expect(res.headers.get('mcp-session-id')).toBeNull();
    expect(res.headers.get('cache-control')).toBe('no-store');
    const { id, result } = await json(res);
    expect(id).toBe(7);
    expect(result).toMatchObject({
      resultType: 'complete',
      supportedVersions: [MODERN],
      capabilities: { tools: {} },
      ttlMs: 3_600_000,
      cacheScope: 'public',
    });
    expect(result._meta['io.modelcontextprotocol/serverInfo']).toMatchObject({
      name: 'hire-adda',
      version: '1.0.0',
    });
    expect(result.instructions).toContain('read_page');
  });

  it('lists the two tools, both only reading', async () => {
    const { result } = await json(await mcpResponse(modern('tools/list')));
    expect(result.resultType).toBe('complete');
    expect(result.tools.map((t: { name: string }) => t.name)).toEqual(['search', 'read_page']);
    for (const tool of result.tools) {
      expect(tool.inputSchema.type).toBe('object');
      expect(tool.annotations).toMatchObject({ readOnlyHint: true, openWorldHint: false });
    }
    expect(result.ttlMs).toBeGreaterThan(0);
    expect(result.cacheScope).toBe('public');
  });

  it('calls a tool with the agent’s own headers, and marks a failed call as an error result', async () => {
    const call = (name: string) =>
      modern(
        'tools/call',
        { name, arguments: { q: 'python developer in pune' } },
        { 'mcp-name': name },
      );
    const { result } = await json(await mcpResponse(call('search')));
    expect(result).toEqual({
      resultType: 'complete',
      content: [{ type: 'text', text: '# Search results for: "x"' }],
    });
    const [headers, name, args] = mockCall.mock.calls[0];
    expect((headers as Headers).get('host')).toBe('hireadda.in');
    expect(name).toBe('search');
    expect(args).toEqual({ q: 'python developer in pune' });

    mockCall.mockResolvedValue({ text: 'Too many questions.', isError: true });
    const failed = await json(await mcpResponse(call('search')));
    expect(failed.result.isError).toBe(true);
  });

  it('answers an unknown tool with -32602', async () => {
    mockCall.mockResolvedValue(null);
    const res = await mcpResponse(modern('tools/call', { name: 'nope' }, { 'mcp-name': 'nope' }));
    expect((await json(res)).error).toEqual({ code: -32602, message: 'Unknown tool: nope' });
  });

  it('refuses headers that don’t match the body (400, -32020)', async () => {
    const cases: Array<Record<string, string>> = [
      { 'mcp-method': 'tools/list' },
      { 'mcp-protocol-version': '2025-11-25', 'mcp-method': 'tools/list' },
      { 'mcp-protocol-version': MODERN, 'mcp-method': 'server/discover' },
      { 'mcp-protocol-version': MODERN },
    ];
    for (const headers of cases) {
      const res = await mcpResponse(
        post({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: META } }, headers),
      );
      expect(res.status).toBe(400);
      expect((await json(res)).error.code).toBe(-32020);
    }
    const noName = await mcpResponse(modern('tools/call', { name: 'search' }));
    expect(noName.status).toBe(400);
    expect((await json(noName)).error.code).toBe(-32020);
  });

  it('names the versions it speaks for one it doesn’t (400, -32022)', async () => {
    const meta = { ...META, 'io.modelcontextprotocol/protocolVersion': '2027-01-01' };
    const res = await mcpResponse(
      post(
        { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: meta } },
        { 'mcp-protocol-version': '2027-01-01', 'mcp-method': 'tools/list' },
      ),
    );
    expect(res.status).toBe(400);
    const { error } = await json(res);
    expect(error.code).toBe(-32022);
    expect(error.data.supported).toEqual([MODERN]);
  });

  it('wants the client’s capabilities in _meta (400, -32602)', async () => {
    const res = await mcpResponse(
      post(
        {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/list',
          params: { _meta: { 'io.modelcontextprotocol/protocolVersion': MODERN } },
        },
        { 'mcp-protocol-version': MODERN, 'mcp-method': 'tools/list' },
      ),
    );
    expect(res.status).toBe(400);
    expect((await json(res)).error.code).toBe(-32602);
  });

  it('answers a method it doesn’t have with 404 and -32601', async () => {
    const res = await mcpResponse(modern('resources/list'));
    expect(res.status).toBe(404);
    expect((await json(res)).error.code).toBe(-32601);
  });

  it('accepts a notification with 202 and no body', async () => {
    const res = await mcpResponse(
      post({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { _meta: META } }),
    );
    expect(res.status).toBe(202);
    expect(await res.text()).toBe('');
  });
});

describe('the 2025 revisions, through initialize', () => {
  const legacy = (
    method: string,
    params: Record<string, unknown> = {},
    headers: Record<string, string> = {},
  ) => post({ jsonrpc: '2.0', id: 'a', method, params }, headers);

  it('agrees the version the client asks for when it knows it, else its latest', async () => {
    for (const [asked, agreed] of [
      ['2025-06-18', '2025-06-18'],
      ['2025-03-26', '2025-03-26'],
      ['2024-11-05', '2025-11-25'],
    ]) {
      const res = await mcpResponse(
        legacy('initialize', {
          protocolVersion: asked,
          capabilities: {},
          clientInfo: { name: 'c', version: '1' },
        }),
      );
      const { result } = await json(res);
      expect(result.protocolVersion).toBe(agreed);
      expect(result.capabilities).toEqual({ tools: { listChanged: false } });
      expect(result.serverInfo).toMatchObject({
        name: 'hire-adda',
        title: 'Hire Adda',
        version: '1.0.0',
      });
      expect(res.headers.get('mcp-session-id')).toBeNull();
    }
  });

  it('carries on without a session: initialized, tools, ping', async () => {
    const initialized = await mcpResponse(
      post(
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        { 'mcp-protocol-version': '2025-06-18' },
      ),
    );
    expect(initialized.status).toBe(202);
    const list = await json(
      await mcpResponse(legacy('tools/list', {}, { 'mcp-protocol-version': '2025-06-18' })),
    );
    expect(list.result).toEqual({ tools: TOOLS });
    const call = await json(
      await mcpResponse(legacy('tools/call', { name: 'search', arguments: { q: 'x' } })),
    );
    expect(call.result).toEqual({ content: [{ type: 'text', text: '# Search results for: "x"' }] });
    expect((await json(await mcpResponse(legacy('ping')))).result).toEqual({});
    const unknown = await mcpResponse(legacy('prompts/list'));
    expect(unknown.status).toBe(200);
    expect((await json(unknown)).error.code).toBe(-32601);
  });
});

describe('what it refuses', () => {
  it('takes POST only: GET and DELETE 405, a browser goes to the docs', async () => {
    for (const method of ['GET', 'DELETE']) {
      const res = await mcpResponse(
        new NextRequest(`${ORIGIN}/mcp`, { method, headers: { accept: 'text/event-stream' } }),
      );
      expect(res.status).toBe(405);
      expect(res.headers.get('allow')).toBe('POST, OPTIONS');
    }
    const browser = await mcpResponse(
      new NextRequest(`${ORIGIN}/mcp`, { headers: { accept: 'text/html,application/xhtml+xml' } }),
    );
    expect(browser.status).toBe(307);
    expect(browser.headers.get('location')).toBe(`${ORIGIN}/developers/agents#mcp`);
    const options = await mcpResponse(new NextRequest(`${ORIGIN}/mcp`, { method: 'OPTIONS' }));
    expect(options.status).toBe(204);
  });

  it('refuses a request from a web page on another site, but not from our own', async () => {
    const other = await mcpResponse(modern('tools/list', {}, { origin: 'https://evil.example' }));
    expect(other.status).toBe(403);
    expect((await mcpResponse(modern('tools/list', {}, { origin: ORIGIN }))).status).toBe(200);
  });

  it('wants one JSON-RPC message as JSON', async () => {
    const wrongType = await mcpResponse(post('{}', { 'content-type': 'text/plain' }));
    expect(wrongType.status).toBe(415);
    const notJson = await mcpResponse(post('{nope'));
    expect(notJson.status).toBe(400);
    expect((await json(notJson)).error.code).toBe(-32700);
    const batch = await mcpResponse(post([{ jsonrpc: '2.0', id: 1, method: 'ping' }]));
    expect(batch.status).toBe(400);
    expect((await json(batch)).error.code).toBe(-32600);
    const notRpc = await mcpResponse(post({ id: 1, method: 'ping' }));
    expect(notRpc.status).toBe(400);
    const response = await mcpResponse(post({ jsonrpc: '2.0', id: 1, result: {} }));
    expect(response.status).toBe(400);
    const big = await mcpResponse(
      post(`{"jsonrpc":"2.0","id":1,"method":"ping","x":"${'a'.repeat(70 * 1024)}"}`),
    );
    expect(big.status).toBe(413);
  });
});

describe('the AI agents dashboard’s records, and the replies’ CSP (11 Dec 2026)', () => {
  /** The record is made after the reply, from a copy of it: let it finish */
  const settle = async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  };
  const events = () => agentTrafficState().queue;
  beforeEach(() => {
    agentTrafficState().queue.length = 0;
  });

  it('every reply loads nothing: a strict CSP', async () => {
    const res = await mcpResponse(modern('tools/list'));
    expect(res.headers.get('content-security-policy')).toBe(AGENT_ANSWER_CSP);
  });

  it('initialize: the client, its version and the protocol it speaks', async () => {
    await mcpResponse(
      post(
        {
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-06-18',
            capabilities: {},
            clientInfo: { name: 'claude-ai', version: '0.1.0' },
          },
        },
        { 'user-agent': 'Claude-User/1.0' },
      ),
    );
    await settle();
    expect(events()[0]).toMatchObject({
      channel: 'mcp',
      method: 'initialize',
      outcome: 'ok',
      status: 200,
      client: 'claude-ai',
      clientVersion: '0.1.0',
      protocol: '2025-06-18',
      agent: 'Claude-User',
      agentKind: 'ai_assistant',
    });
  });

  it('tool calls and their errors, a JSON-RPC error with its code, and a bad request', async () => {
    const call = () =>
      modern('tools/call', { name: 'search', arguments: { q: 'x' } }, { 'mcp-name': 'search' });
    await mcpResponse(call());
    mockCall.mockResolvedValueOnce({ text: 'Too many questions', isError: true });
    await mcpResponse(call());
    await mcpResponse(modern('no/such/method'));
    await mcpResponse(post('not json'));
    await settle();
    expect(events().map((e) => [e.method, e.tool, e.outcome, e.rpcCode, e.protocol])).toEqual([
      ['tools/call', 'search', 'ok', null, MODERN],
      ['tools/call', 'search', 'tool_error', null, MODERN],
      ['no/such/method', null, 'rpc_error', -32601, MODERN],
      ['POST', null, 'bad_request', -32700, null],
    ]);
  });

  it('a notification, and nothing for a browser’s preflight', async () => {
    await mcpResponse(post({ jsonrpc: '2.0', method: 'notifications/initialized' }));
    await mcpResponse(
      new NextRequest(`${ORIGIN}/mcp`, { method: 'OPTIONS', headers: { host: 'hireadda.in' } }),
    );
    await settle();
    expect(events().map((e) => [e.method, e.outcome, e.status])).toEqual([
      ['notifications/initialized', 'notification', 202],
    ]);
  });
});
