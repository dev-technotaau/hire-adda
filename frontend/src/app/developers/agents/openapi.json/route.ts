/**
 * /developers/agents/openapi.json: the search for AI agents described for
 * machines (lib/agent/search/openapi.ts, 8 Dec 2026), named by the API catalog
 * (/.well-known/api-catalog) as the search's service-desc.
 */
import { OPENAPI_TYPE } from '@/lib/api-catalog';
import { siteOrigin } from '@/lib/agent/site';
import { searchOpenApi } from '@/lib/agent/search/openapi';
import { recordDiscovery } from '@/lib/agent/traffic';

const HEADERS = {
  'Content-Type': OPENAPI_TYPE,
  // A public description of a public API: anyone's tools may read it
  'Access-Control-Allow-Origin': '*',
  'Cache-Control': 'public, max-age=3600',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex',
};

export function GET(request?: Request) {
  const started = Date.now();
  // Counted for the AI agents dashboard (lib/agent/traffic.ts, 11 Dec 2026)
  recordDiscovery(request?.headers ?? new Headers(), 'openapi', 'GET', 200, started);
  return new Response(`${JSON.stringify(searchOpenApi(siteOrigin()), null, 2)}\n`, {
    headers: HEADERS,
  });
}

export function HEAD(request?: Request) {
  recordDiscovery(request?.headers ?? new Headers(), 'openapi', 'HEAD', 200, Date.now());
  return new Response(null, { headers: HEADERS });
}
