import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { bodyAsSent } from './xss-sanitize';
import { sanitizeRichHtml } from '../utils/rich-text';
import { sanitizeEmailHtml } from '../utils/email-html';
import { cleanPostHtml } from '../community/text';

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
 * - 'post': a community post's text (community/text): headings under the
 *   post's own, and only the feed's fixed colours.
 *
 * A path can go into every item of a list (30 Nov 2026), so each role of a
 * requirement keeps its formatting: 'content.requirement.roles[].benefits'.
 *
 * Help desk routes get the same result by sending multipart
 * (`multipart-json.ts`). Bodies bigger than 10 KB need their path in app.ts's
 * bigger JSON parsers.
 */
export type RichTextKind = 'page' | 'email' | 'post';

/** A job's editor fields: the posting and edit forms, employer and staff. */
export const JOB_RICH_TEXT = [
  'description',
  'keyResponsibilities',
  'requirements',
  'benefits',
  // 28 Nov 2026 (docs/benefits-and-job-fields/PLAN.md section 6)
  'keyTechnicalSkills',
  'preferredSkillsText',
];

/** More than any body the JSON parser accepts (app.ts), so nothing is cut. */
const PAGE_MAX_CHARS = 1_000_000;

const CLEAN: Record<RichTextKind, (html: string) => string> = {
  page: (html) => sanitizeRichHtml(html, PAGE_MAX_CHARS),
  email: sanitizeEmailHtml,
  post: (html) => cleanPostHtml(html, PAGE_MAX_CHARS),
};

/**
 * Keep `paths` (dotted, e.g. 'data.description'; `[]` after a list's name for
 * each of its items) as allow-listed HTML of `kind`. `when` limits it to some
 * bodies (a job's draft, not other drafts).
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
    for (const path of paths.flatMap((p) => eachItem(sent, p))) {
      const value = readPath(sent, path);
      if (typeof value !== 'string') continue;
      writePath(body, path, CLEAN[kind](value));
    }
    next();
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A list's item by its position, or a record's own field; undefined for anything else. */
function child(value: unknown, key: string): unknown {
  if (Array.isArray(value)) return /^\d+$/.test(key) ? value[Number(key)] : undefined;
  return isRecord(value) && Object.hasOwn(value, key) ? value[key] : undefined;
}

/** A path with `[]` in it, as one path per item: 'roles[].benefits' → 'roles.0.benefits'… */
function eachItem(sent: Record<string, unknown>, path: string): string[] {
  const at = path.indexOf('[]');
  if (at === -1) return [path];
  const list = readPath(sent, path.slice(0, at));
  if (!Array.isArray(list)) return [];
  const rest = path.slice(at + 2);
  return list.flatMap((_item, i) => eachItem(sent, `${path.slice(0, at)}.${i}${rest}`));
}

function readPath(obj: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>(child, obj);
}

/** Writes only where the sanitised body has the same shape as the one sent. */
function writePath(obj: Record<string, unknown>, path: string, value: string): void {
  const keys = path.split('.');
  const last = keys.pop() as string;
  const parent = keys.reduce<unknown>(child, obj);
  if (isRecord(parent)) parent[last] = value;
}
