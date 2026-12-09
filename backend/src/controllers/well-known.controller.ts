/**
 * The API host's own machine files (8-9 Dec 2026).
 *
 * - /.well-known/api-catalog: our API catalog (RFC 9727) lives on the website
 *   (frontend lib/api-catalog.ts). A client exploring this API host asks for
 *   it here, so this address sends it there: the RFC's section 5.1, one
 *   catalog and the others pointing to it. Readable by anyone's tools (CORS *).
 * - /.well-known/security.txt (and the old /security.txt): RFC 9116 section 3.1
 *   scopes a security.txt to the host it was fetched from, and this host had
 *   none (9 Dec 2026). It sends researchers to the website's one copy, which
 *   names this address among its Canonical URIs (frontend lib/well-known.ts),
 *   so the redirected file is the one for this host too.
 * - /robots.txt: this host answers JSON for our apps, partners and
 *   integrations, never a page to index, and had no robots.txt (9 Dec 2026).
 *   Crawlers are kept out but for the machine files: /.well-known/ and the two
 *   APIs' OpenAPI descriptions.
 * - The OpenAPI descriptions of the integrations API and the partner push API
 *   (services/webhooks/openapi.ts, ingest/push-openapi.ts), which the API
 *   catalog names as their service-desc.
 */
import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';
import { INTEGRATIONS_OPENAPI_PATH, OPENAPI_HEADERS, PARTNER_OPENAPI_PATH } from '../utils/openapi';

const website = () => env.NEXT_PUBLIC_APP_URL.replace(/\/+$/, '');

export const apiCatalogRedirect = (_req: Request, res: Response): void => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.redirect(308, `${website()}/.well-known/api-catalog`);
};

/** This host's security.txt is the website's (it lists this address as Canonical) */
export const securityTxtRedirect = (_req: Request, res: Response): void => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.redirect(308, `${website()}/.well-known/security.txt`);
};

/** The API host's robots.txt */
export function apiRobotsTxt(): string {
  return [
    "# api.hireadda.in: Hire Adda's API, for our apps, partners and integrations.",
    '# Its answers are data, not pages to index. Our pages are on the website:',
    `#   ${website()}/robots.txt and ${website()}/sitemap-index.xml`,
    `# Our APIs, for machines (RFC 9727): ${website()}/.well-known/api-catalog`,
    '',
    'User-agent: *',
    'Allow: /.well-known/',
    `Allow: ${INTEGRATIONS_OPENAPI_PATH}`,
    `Allow: ${PARTNER_OPENAPI_PATH}`,
    'Disallow: /',
    '',
  ].join('\n');
}

export const robotsTxt = (_req: Request, res: Response): void => {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(apiRobotsTxt());
};

/**
 * Built on the first request and kept: a description changes only with a
 * deploy. Loaded then, not with this module, which the redirects above share.
 */
let integrationsDoc: Buffer | null = null;
let partnerDoc: Buffer | null = null;

export const integrationsOpenApiDoc = async (
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { integrationsOpenApi } = await import('../services/webhooks/openapi');
    integrationsDoc ??= Buffer.from(JSON.stringify(integrationsOpenApi()), 'utf8');
    res.set(OPENAPI_HEADERS);
    res.send(integrationsDoc);
  } catch (err) {
    next(err);
  }
};

export const partnerOpenApiDoc = async (
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { partnerOpenApi } = await import('../ingest/push-openapi');
    partnerDoc ??= Buffer.from(JSON.stringify(partnerOpenApi()), 'utf8');
    res.set(OPENAPI_HEADERS);
    res.send(partnerDoc);
  } catch (err) {
    next(err);
  }
};
