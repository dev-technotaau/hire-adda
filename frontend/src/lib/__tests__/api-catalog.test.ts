/** @jest-environment node */
/**
 * Our API catalog (RFC 9727, lib/api-catalog.ts, 8 Dec 2026) and the search's
 * OpenAPI description (lib/agent/search/openapi.ts): a linkset of every public
 * API with its documentation; GET, HEAD with Link rel="api-catalog", readable
 * by anyone's tools.
 */
import { NextRequest } from 'next/server';
import { GET as openApiGet, HEAD as openApiHead } from '@/app/developers/agents/openapi.json/route';
import {
  API_CATALOG_TYPE,
  apiCatalog,
  INTEGRATIONS_API,
  OPENAPI_TYPE,
  PARTNER_API,
} from '@/lib/api-catalog';
import { apiCatalogResponse } from '@/lib/api-catalog-response';
import { RESULT_KINDS } from '@/lib/agent/search/openapi';
import { LIMIT_MAX, QUESTION_MAX, SEARCH_TYPES } from '@/lib/agent/search/request';

const ORIGIN = 'https://hireadda.in';

beforeAll(() => {
  process.env.NEXT_PUBLIC_APP_URL = ORIGIN;
});

const ask = (method: string) =>
  apiCatalogResponse(new NextRequest(`${ORIGIN}/.well-known/api-catalog`, { method }));

describe('apiCatalog', () => {
  it('lists every public API, then each with its documentation', () => {
    const { linkset } = apiCatalog(ORIGIN);
    expect(linkset[0]).toEqual({
      anchor: `${ORIGIN}/.well-known/api-catalog`,
      item: [
        { href: `${ORIGIN}/.well-known/search`, title: 'Search for AI agents' },
        { href: `${ORIGIN}/mcp`, title: 'MCP server' },
        { href: INTEGRATIONS_API, title: 'Integrations API' },
        { href: PARTNER_API, title: 'Partner push API' },
      ],
    });
    const byAnchor = new Map(linkset.slice(1).map((c) => [c.anchor, c]));
    expect(byAnchor.get(`${ORIGIN}/.well-known/search`)).toMatchObject({
      'service-desc': [{ href: `${ORIGIN}/developers/agents/openapi.json`, type: OPENAPI_TYPE }],
      'service-doc': [{ href: `${ORIGIN}/developers/agents`, type: 'text/html' }],
    });
    // 9 Dec 2026: the MCP server with its card, and OpenAPI for the APIs on the API host
    expect(byAnchor.get(`${ORIGIN}/mcp`)).toMatchObject({
      'service-desc': [
        { href: `${ORIGIN}/mcp/server-card`, type: 'application/mcp-server-card+json' },
      ],
      'service-doc': [{ href: `${ORIGIN}/developers/agents#mcp`, type: 'text/html' }],
    });
    expect(byAnchor.get(INTEGRATIONS_API)).toMatchObject({
      'service-desc': [{ href: `${INTEGRATIONS_API}/openapi.json`, type: OPENAPI_TYPE }],
      'service-doc': [{ href: `${ORIGIN}/developers/api` }],
    });
    expect(byAnchor.get(PARTNER_API)).toMatchObject({
      'service-desc': [{ href: `${PARTNER_API}/openapi.json`, type: OPENAPI_TYPE }],
      'service-doc': [{ href: `${ORIGIN}/employers/feeds` }],
    });
    // The same type and addresses the API serves them at (backend utils/openapi.ts)
    expect(OPENAPI_TYPE).toBe('application/vnd.oai.openapi+json;version=3.1');
    expect(`${INTEGRATIONS_API}/openapi.json`).toBe(
      'https://api.hireadda.in/api/v1/integrations/openapi.json',
    );
    expect(`${PARTNER_API}/openapi.json`).toBe(
      'https://api.hireadda.in/api/v1/partner/openapi.json',
    );
    // Every API listed has its own context, and every context an API listed
    const listed = (linkset[0].item as Array<{ href: string }>).map((i) => i.href).sort();
    expect([...byAnchor.keys()].sort()).toEqual(listed);
  });
});

describe('/.well-known/api-catalog', () => {
  it('answers GET with the catalog as a linkset, with the RFC’s profile', async () => {
    const res = ask('GET');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe(API_CATALOG_TYPE);
    expect(API_CATALOG_TYPE).toBe(
      'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"',
    );
    expect(res.headers.get('link')).toBe(`<${ORIGIN}/.well-known/api-catalog>; rel="api-catalog"`);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(await res.json()).toEqual(apiCatalog(ORIGIN));
  });

  it('answers HEAD with the Link that names it, and no body (RFC 9727 section 2)', async () => {
    const res = ask('HEAD');
    expect(res.status).toBe(200);
    expect(res.headers.get('link')).toContain('rel="api-catalog"');
    expect(await res.text()).toBe('');
  });

  it('says what it allows, and refuses the rest', () => {
    const options = ask('OPTIONS');
    expect(options.status).toBe(204);
    expect(options.headers.get('access-control-allow-methods')).toBe('GET, HEAD, OPTIONS');
    const post = ask('POST');
    expect(post.status).toBe(405);
    expect(post.headers.get('allow')).toBe('GET, HEAD, OPTIONS');
  });
});

describe('/developers/agents/openapi.json', () => {
  it('describes the search as it is: its limits, its kinds, its methods', async () => {
    const res = openApiGet();
    expect(res.headers.get('content-type')).toBe(OPENAPI_TYPE);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    const doc = await res.json();
    expect(doc.openapi).toBe('3.1.0');
    expect(doc.servers).toEqual([{ url: ORIGIN }]);
    const path = doc.paths['/.well-known/search'];
    expect(Object.keys(path).sort()).toEqual(['get', 'post']);
    const params = Object.fromEntries(
      path.get.parameters.map((p: { name: string; schema: Record<string, unknown> }) => [
        p.name,
        p.schema,
      ]),
    );
    expect(params.q.maxLength).toBe(QUESTION_MAX);
    expect(params.limit.maximum).toBe(LIMIT_MAX);
    expect(
      path.get.parameters.find((p: { name: string }) => p.name === 'type').description,
    ).toContain(SEARCH_TYPES.join(', '));
    expect(doc.components.schemas.Result.properties.kind.enum).toEqual(RESULT_KINDS);
    expect(Object.keys(path.get.responses).sort()).toEqual([
      '200',
      '400',
      '413',
      '415',
      '429',
      '503',
    ]);
    expect(path.post.description).toContain('QUERY');
  });

  it('answers HEAD with the same headers and no body', async () => {
    const res = openApiHead();
    expect(res.headers.get('content-type')).toBe(OPENAPI_TYPE);
    expect(await res.text()).toBe('');
  });
});
