import type { Request, Response, NextFunction } from 'express';
import { sanitizeHtml } from '../utils/html-sanitizer';

/**
 * Each request's body as it arrived, before every tag was stripped. Only
 * `middleware/rich-text` reads it, for the fields a route declares as rich
 * text, which it sanitises with an allow-list instead. Weak, so it goes with
 * the request.
 */
const bodiesAsSent = new WeakMap<Request, unknown>();

/** The body as it arrived (undefined when there was none). */
export function bodyAsSent(req: Request): unknown {
  return bodiesAsSent.get(req);
}

/**
 * Recursively sanitize strings in an object to prevent XSS.
 * Uses DOMPurify to strip ALL HTML tags (no double-encode issues).
 */
function sanitize(data: unknown): unknown {
  if (typeof data === 'string') {
    return sanitizeHtml(data, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] });
  }
  if (Array.isArray(data)) {
    return data.map(sanitize);
  }
  if (data !== null && typeof data === 'object') {
    const sanitized: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(data)) {
      sanitized[key] = sanitize(value);
    }
    return sanitized;
  }
  return data;
}

/**
 * Express 5-compatible XSS sanitization middleware.
 * Sanitizes req.body, req.query, and req.params.
 * Note: req.query and req.params are read-only in Express 5, so we use Object.defineProperty.
 */
export const xssSanitize = () => {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (req.body && typeof req.body === 'object') {
      // sanitize() builds a new object, so the parsed original stays as sent
      bodiesAsSent.set(req, req.body);
      req.body = sanitize(req.body);
    }
    if (req.query && typeof req.query === 'object') {
      Object.defineProperty(req, 'query', {
        value: sanitize(req.query),
        writable: true,
        configurable: true,
      });
    }
    if (req.params && typeof req.params === 'object') {
      Object.defineProperty(req, 'params', {
        value: sanitize(req.params),
        writable: true,
        configurable: true,
      });
    }
    next();
  };
};
