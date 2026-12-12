/**
 * Our MCP server's card (9 Dec 2026; SEP-2127, MCP Server Cards): what the
 * server is and where it answers, for a client to find before it connects.
 * At /mcp/server-card (the "<server address>/server-card" place the spec
 * keeps for it), and listed in /.well-known/ai-catalog.json
 * (lib/well-known.ts), from proxy.ts.
 *
 * As the spec asks: application/mcp-server-card+json; CORS exactly ACAO *,
 * ACAM GET, ACAH Content-Type and If-None-Match, ACEH ETag; kept an hour,
 * with an ETag and 304 for If-None-Match. The card names no tools (cards
 * leave them to tools/list) and nothing private.
 */
import { createHash } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { AGENT_ANSWER_CSP, AGENT_DOCS_PATH, siteOrigin } from '../site';
import {
  MCP_PATH,
  MCP_SERVER_CARD_NAME,
  MCP_SERVER_DESCRIPTION,
  MCP_SERVER_TITLE,
  MCP_SERVER_VERSION,
  MCP_VERSIONS,
} from './protocol';

export const SERVER_CARD_TYPE = 'application/mcp-server-card+json';
export const SERVER_CARD_SCHEMA =
  'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json';

/** The card itself */
export function serverCard(origin: string = siteOrigin()) {
  return {
    $schema: SERVER_CARD_SCHEMA,
    name: MCP_SERVER_CARD_NAME,
    title: MCP_SERVER_TITLE,
    version: MCP_SERVER_VERSION,
    description: MCP_SERVER_DESCRIPTION,
    websiteUrl: `${origin}${AGENT_DOCS_PATH}#mcp`,
    icons: [
      { src: `${origin}/icon-192x192.png`, mimeType: 'image/png', sizes: ['192x192'] },
      { src: `${origin}/icon-512x512.png`, mimeType: 'image/png', sizes: ['512x512'] },
    ],
    remotes: [
      {
        type: 'streamable-http',
        url: `${origin}${MCP_PATH}`,
        supportedProtocolVersions: [...MCP_VERSIONS],
      },
    ],
  };
}

/** The CORS a card (and the AI catalog that lists it) is served with: exactly the spec's */
export const CARD_CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET',
  'Access-Control-Allow-Headers': 'Content-Type, If-None-Match',
  'Access-Control-Expose-Headers': 'ETag',
} as const;

/**
 * A public document as the card's spec serves one: GET and HEAD, an ETag
 * and 304, CORS, kept an hour; OPTIONS answers the preflight, the rest 405.
 * lib/well-known-response.ts serves the /.well-known files made by code
 * with it too.
 */
export function publicDocResponse(request: NextRequest, type: string, body: string): NextResponse {
  const etag = `"${createHash('sha256').update(body).digest('base64url').slice(0, 27)}"`;
  const headers = new Headers({
    ...CARD_CORS,
    'Cache-Control': 'public, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
    // JSON or text that loads nothing (11 Dec 2026)
    'Content-Security-Policy': AGENT_ANSWER_CSP,
    ETag: etag,
  });
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') {
    headers.delete('ETag');
    headers.set('Allow', 'GET, HEAD, OPTIONS');
    return new NextResponse(null, { status: 204, headers });
  }
  if (method !== 'GET' && method !== 'HEAD') {
    headers.delete('ETag');
    headers.set('Allow', 'GET, HEAD, OPTIONS');
    headers.set('Content-Type', 'text/plain; charset=utf-8');
    return new NextResponse('Use GET or HEAD.\n', { status: 405, headers });
  }
  const asked = request.headers.get('if-none-match');
  const tags = asked ? asked.split(',').map((tag) => tag.trim()) : [];
  if (tags.some((tag) => tag === '*' || tag.replace(/^W\//, '') === etag)) {
    return new NextResponse(null, { status: 304, headers });
  }
  headers.set('Content-Type', type);
  return new NextResponse(method === 'HEAD' ? null : body, { status: 200, headers });
}

/** A JSON value as a public document, two-space indented */
export const publicJsonResponse = (request: NextRequest, type: string, value: unknown) =>
  publicDocResponse(request, type, `${JSON.stringify(value, null, 2)}\n`);

export function mcpServerCardResponse(request: NextRequest): NextResponse {
  return publicJsonResponse(request, SERVER_CARD_TYPE, serverCard());
}
