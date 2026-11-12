import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { bodyAsSent } from './xss-sanitize';
import { sanitizeRichHtml } from '../utils/rich-text';
import { sanitizeEmailHtml } from '../utils/email-html';

/**
 * Rich text in a JSON body.
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The global sanitiser (`xss-sanitize.ts`) strips every tag from every string
 * of a JSON body. That is right for plain fields, but it erased an editor's
 * formatting and ran its paragraphs together: a job description saved as
 * "…a backend developer.Node.jsPostgreSQL" (found 11 Nov 2026). A route lists
 * its rich fields with `richText()`, before `validate()`. Their values as sent
 * are sanitised with an allow-list instead; every other field stays stripped.
 *
 * - 'page': rich text shown on the site (job descriptions, plan and coupon
 *   descriptions). The editor's structure and emphasis (utils/rich-text).
 * - 'email': email HTML (utils/email-html): tables, images and styles too.
 *
 * Help desk routes get the same result by sending multipart
 * (`multipart-json.ts`). Bodies bigger than 10 KB need their path in app.ts's
 * bigger JSON parsers.
 */
export type RichTextKind = 'page' | 'email';

/** A job's editor fields: the posting and edit forms, employer and staff. */
export const JOB_RICH_TEXT = ['description', 'keyResponsibilities', 'requirements', 'benefits'];

/** More than any body the JSON parser accepts (app.ts), so nothing is cut. */
const PAGE_MAX_CHARS = 1_000_000;

/**
 * Keep `paths` (dotted, e.g. 'data.description') as allow-listed HTML of
 * `kind`. `when` limits it to some bodies (a job's draft, not other drafts).
 */
export function richText(
  kind: RichTextKind,
  paths: readonly string[],
  opts: { when?: (body: Record<string, unknown>) => boolean } = {}
): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const sent = bodyAsSent(req);
    const body = req.body as unknown;
    if (!isRecord(sent) || !isRecord(body)) return next();
    if (opts.when && !opts.when(body)) return next();
    for (const path of paths) {
      const value = readPath(sent, path);
      if (typeof value !== 'string') continue;
      writePath(
        body,
        path,
        kind === 'email' ? sanitizeEmailHtml(value) : sanitizeRichHtml(value, PAGE_MAX_CHARS)
      );
    }
    next();
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readPath(obj: Record<string, unknown>, path: string): unknown {
  let current: unknown = obj;
  for (const key of path.split('.')) {
    if (!isRecord(current) || !Object.hasOwn(current, key)) return undefined;
    current = current[key];
  }
  return current;
}

/** Writes only where the sanitised body has the same shape as the one sent. */
function writePath(obj: Record<string, unknown>, path: string, value: string): void {
  const keys = path.split('.');
  let current = obj;
  for (const key of keys.slice(0, -1)) {
    const child = current[key];
    if (!isRecord(child)) return;
    current = child;
  }
  current[keys[keys.length - 1]] = value;
}
