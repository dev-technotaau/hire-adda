import type { Request } from 'express';
import { bffSecretMatches } from '../config/csrf';

/**
 * A server-side render by the Next.js frontend (listing and landing pages,
 * feeds, sitemaps): it carries the BFF secret AND says it is the server with
 * `x-bff-caller: server`. The secret alone proves nothing here — the BFF proxy
 * adds it to every browser call it forwards — but the proxy never forwards
 * `x-bff-caller`, so a browser can't claim to be a render.
 *
 * Renders see past the guest result cap and may ask for bigger pages (task
 * 0.9), but get no signed-in detail: what they fetch is shown to everyone.
 * They come from a frontend pod's address rather than the visitor's, so the
 * per-IP rate limits and the DDoS guard leave them alone.
 */
export function isServerRender(req: Request): boolean {
  return (
    req.headers['x-bff-caller'] === 'server' &&
    bffSecretMatches(req.headers['x-bff-secret'] as string | undefined)
  );
}
