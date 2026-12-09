/** @jest-environment node */
/**
 * Our MCP server's card (lib/agent/mcp/server-card.ts, SEP-2127): its shape
 * as the schema asks, and served with exactly the CORS and caching the spec
 * gives.
 */
import { NextRequest } from 'next/server';
import { MCP_VERSIONS } from '../protocol';
import { mcpServerCardResponse, SERVER_CARD_SCHEMA, serverCard } from '../server-card';

const ORIGIN = 'https://hireadda.in';

beforeAll(() => {
  process.env.NEXT_PUBLIC_APP_URL = ORIGIN;
});

describe('the card', () => {
  const card = serverCard(ORIGIN);

  it('has the fields the schema requires, within its limits', () => {
    expect(card.$schema).toBe(SERVER_CARD_SCHEMA);
    expect(card.name).toMatch(/^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/);
    expect(card.name.length).toBeGreaterThanOrEqual(3);
    expect(card.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(card.description.length).toBeGreaterThan(0);
    expect(card.description.length).toBeLessThanOrEqual(100);
    expect(card.title.length).toBeLessThanOrEqual(100);
  });

  it('says where the server answers, in which protocol versions', () => {
    expect(card.remotes).toEqual([
      {
        type: 'streamable-http',
        url: `${ORIGIN}/mcp`,
        supportedProtocolVersions: [...MCP_VERSIONS],
      },
    ]);
    expect(card.websiteUrl).toBe(`${ORIGIN}/developers/agents#mcp`);
  });
});

describe('mcpServerCardResponse', () => {
  const get = (headers: Record<string, string> = {}, method = 'GET') =>
    mcpServerCardResponse(new NextRequest(`${ORIGIN}/mcp/server-card`, { headers, method }));

  it('serves it as the spec asks: its type, exactly its CORS, an hour, an ETag', async () => {
    const res = get();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/mcp-server-card+json');
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('access-control-allow-methods')).toBe('GET');
    expect(res.headers.get('access-control-allow-headers')).toBe('Content-Type, If-None-Match');
    expect(res.headers.get('access-control-expose-headers')).toBe('ETag');
    expect(res.headers.get('cache-control')).toBe('public, max-age=3600');
    expect(JSON.parse(await res.text())).toEqual(serverCard(ORIGIN));
    const etag = res.headers.get('etag') as string;
    expect(get({ 'if-none-match': etag }).status).toBe(304);
    expect(get({ 'if-none-match': `W/${etag}` }).status).toBe(304);
  });

  it('answers a preflight, and 405 to anything but reading', () => {
    expect(get({}, 'OPTIONS').status).toBe(204);
    expect(get({}, 'POST').status).toBe(405);
  });
});
