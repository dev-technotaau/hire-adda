/**
 * proxy.ts's answer at the /.well-known files made by code (9 Dec 2026; the
 * files themselves: lib/well-known.ts). Each is public: GET and HEAD with an
 * ETag (304 for If-None-Match), readable by anyone's tools (CORS *), kept an
 * hour; OPTIONS answers a preflight, other methods 405 (the MCP card's
 * rules, lib/agent/mcp/server-card.ts). passkey-endpoints is a 200, never a
 * redirect, as its spec requires.
 */
import type { NextRequest, NextResponse } from 'next/server';
import { publicDocResponse, publicJsonResponse } from '@/lib/agent/mcp/server-card';
import {
  AI_CATALOG_PATH,
  aiCatalog,
  PASSKEY_ENDPOINTS_PATH,
  passkeyEndpoints,
  SECURITY_TXT_PATH,
  securityTxt,
  TDMREP_PATH,
  tdmRep,
} from '@/lib/well-known';

/** The paths answered here (proxy.ts's matcher names each: it skips /.well-known otherwise) */
export const WELL_KNOWN_PATHS = [
  SECURITY_TXT_PATH,
  TDMREP_PATH,
  PASSKEY_ENDPOINTS_PATH,
  AI_CATALOG_PATH,
] as const;

/** The file at this path, or null when it isn't one of ours */
export function wellKnownResponse(request: NextRequest): NextResponse | null {
  switch (request.nextUrl.pathname) {
    case SECURITY_TXT_PATH:
      return publicDocResponse(request, 'text/plain; charset=utf-8', securityTxt());
    case TDMREP_PATH:
      return publicJsonResponse(request, 'application/json', tdmRep());
    case PASSKEY_ENDPOINTS_PATH:
      return publicJsonResponse(request, 'application/json', passkeyEndpoints());
    case AI_CATALOG_PATH:
      return publicJsonResponse(request, 'application/ai-catalog+json', aiCatalog());
    default:
      return null;
  }
}
