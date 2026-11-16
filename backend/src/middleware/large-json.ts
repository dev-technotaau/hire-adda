import express, { type Request, type RequestHandler } from 'express';
import { COOKIE_NAMES } from '../utils/cookie-helpers';

/**
 * Whether a request carries a session as `protect` reads one (middleware/auth.ts):
 * a bearer token, or the access-token cookie. Read from the raw headers: body
 * parsers run before the cookie parser.
 */
export function carriesSession(req: Pick<Request, 'headers'>): boolean {
  if (req.headers.authorization?.startsWith('Bearer ')) return true;
  const cookies = req.headers.cookie ?? '';
  return cookies.split(';').some((c) => c.trim().startsWith(`${COOKIE_NAMES.ACCESS_TOKEN}=`));
}

/**
 * A JSON parser bigger than the global 10 KB one, for callers with a session
 * (16 Nov 2026). The staff routes behind these limits all need one, but body
 * parsers run before authentication: without this anyone could make the server
 * read megabytes before being turned away. A request without a session falls
 * through to the 10 KB parser, and then to the 401.
 */
export function largeJson(limit: string): RequestHandler {
  const parse = express.json({ limit });
  return (req, res, next) => (carriesSession(req) ? parse(req, res, next) : next());
}
