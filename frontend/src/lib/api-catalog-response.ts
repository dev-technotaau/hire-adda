/**
 * proxy.ts's answer at /.well-known/api-catalog (RFC 9727, 8 Dec 2026; the
 * catalog itself: lib/api-catalog.ts). GET: the catalog as
 * application/linkset+json with the RFC's profile. HEAD: the same headers,
 * Link rel="api-catalog" among them. OPTIONS: what it allows. Any other
 * method: 405. Readable by anyone's tools (CORS *), kept an hour.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { siteOrigin } from '@/lib/agent/site';
import { API_CATALOG_TYPE, apiCatalog, apiCatalogLink } from '@/lib/api-catalog';

const ALLOW = 'GET, HEAD, OPTIONS';

export function apiCatalogResponse(request: NextRequest): NextResponse {
  const origin = siteOrigin();
  const headers = new Headers({
    'Content-Type': API_CATALOG_TYPE,
    Link: apiCatalogLink(origin),
    // A public list of public addresses: anyone's tools may read it
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Expose-Headers': 'Link',
    'Cache-Control': 'public, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
  });
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') {
    headers.delete('Content-Type');
    headers.set('Access-Control-Allow-Methods', ALLOW);
    headers.set('Allow', ALLOW);
    return new NextResponse(null, { status: 204, headers });
  }
  if (method !== 'GET' && method !== 'HEAD') {
    headers.set('Allow', ALLOW);
    headers.set('Content-Type', 'text/plain; charset=utf-8');
    return new NextResponse('Use GET or HEAD.\n', { status: 405, headers });
  }
  const body = `${JSON.stringify(apiCatalog(origin), null, 2)}\n`;
  return new NextResponse(method === 'HEAD' ? null : body, { status: 200, headers });
}
