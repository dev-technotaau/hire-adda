/**
 * /.well-known addresses on the API host (8 Dec 2026).
 *
 * Our API catalog (RFC 9727) lives on the website (frontend
 * lib/api-catalog.ts). A client exploring this API host asks for it here, so
 * this address sends it there: the RFC's section 5.1, one catalog and the
 * others pointing to it. Readable by anyone's tools (CORS *), as the catalog is.
 */
import type { Request, Response } from 'express';
import { env } from '../config/env';

export const apiCatalogRedirect = (_req: Request, res: Response): void => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.redirect(308, `${env.NEXT_PUBLIC_APP_URL.replace(/\/+$/, '')}/.well-known/api-catalog`);
};
