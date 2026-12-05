/**
 * Controller for /api/v1/public/search-history routes.
 *
 * Authentication is optional: when `req.user` is set (via `optionalAuth`
 * middleware) the user's id owns the row; otherwise a guest sessionId
 * is used.
 *
 * Guest sessionId source (in priority order):
 *   1. `x-guest-session` request header — set by the Next.js BFF route
 *      handlers in `frontend/src/app/api/search-history/*`. The BFF
 *      owns the cookie lifecycle (mint, attach, clear-on-migrate) so
 *      session cookies live on the primary `hireadda.in` domain
 *      alongside `ha_access_token` / `ha_refresh_token`, not on the
 *      `api.*` subdomain.
 *   2. `ha_search_session` cookie — legacy / direct-callers fallback.
 *      Read-only here; this controller never sets the cookie itself
 *      (that would put session state on the API subdomain and split
 *      the cookie family across two origins).
 *
 * Both sources are validated against a strict v4-UUID regex before
 * use, so a hostile or truncated value can't poison a row.
 */
import type { Request, Response, NextFunction } from 'express';
import {
  recordSearch,
  listRecent,
  deleteEntry,
  migrateGuestHistory,
  topPopularPages,
} from '../services/search-history.service';
import { BadRequestError } from '../exceptions';
import type { SearchHistoryType } from '@prisma/client';

const SESSION_COOKIE = 'ha_search_session';
const SESSION_HEADER = 'x-guest-session';
// Strict v4-UUID match — defends against truncated, padded, or
// injected sessionId values being trusted by the service layer.
const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function readSessionId(req: Request): string | undefined {
  const header = req.headers[SESSION_HEADER];
  const headerVal = Array.isArray(header) ? header[0] : header;
  if (typeof headerVal === 'string' && UUID_V4_REGEX.test(headerVal)) {
    return headerVal;
  }
  const cookieVal = req.cookies?.[SESSION_COOKIE];
  if (typeof cookieVal === 'string' && UUID_V4_REGEX.test(cookieVal)) {
    return cookieVal;
  }
  return undefined;
}

function ownerFromReq(req: Request): { userId?: string; sessionId?: string } {
  const userId = (req as { user?: { id?: string } }).user?.id;
  if (userId) return { userId };
  const sessionId = readSessionId(req);
  return sessionId ? { sessionId } : {};
}

export const list = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = ownerFromReq(req);
    const type = String(req.query.type || 'JOB').toUpperCase() as SearchHistoryType;
    const limit = Number(req.query.limit) || 12;
    const items = await listRecent({ ...owner, searchType: type, limit });
    res.status(200).json({ status: 'success', data: { items } });
  } catch (err) {
    next(err);
  }
};

export const record = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = ownerFromReq(req);
    const body = req.body ?? {};
    if (!body.searchType) throw new BadRequestError('searchType is required');
    if (!body.filters) throw new BadRequestError('filters is required');
    const row = await recordSearch({
      ...owner,
      searchType: body.searchType as SearchHistoryType,
      filters: body.filters,
      query: body.query,
      location: body.location,
      resultsCount: typeof body.resultsCount === 'number' ? body.resultsCount : undefined,
    });
    res.status(200).json({ status: 'success', data: row });
  } catch (err) {
    next(err);
  }
};

export const remove = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = ownerFromReq(req);
    const id = String(req.params.id || '');
    const result = await deleteEntry({ ...owner, id });
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
};

/** The most pages /public/search-aggregates gives */
const TOP_PAGES_MAX = 5_000;

/**
 * The most searched pages, the most searches first, at most 5,000: what the
 * popular searches sitemap read whole until 4 Dec 2026, kept for a frontend
 * from before then (a rollout). The sitemap reads every page people searched,
 * a file at a time, from /public/sitemap/popular-searches now.
 *
 * Each search keeps its page since then (`pagePath`, search-history.service
 * `searchPagePath`), so this is one query. It was a GROUP BY over every
 * search, then one more query for each of the 5,000 to work out its page.
 * Searches showing the same page count as one; the plain /jobs and
 * /companies listings, in the sitemap's main file, are left out.
 */
export const aggregates = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const asked = Math.floor(Number(req.query.limit));
    const limit = asked > 0 ? Math.min(asked, TOP_PAGES_MAX) : TOP_PAGES_MAX;
    const pages = await topPopularPages(limit);
    res.status(200).json({
      status: 'success',
      data: {
        items: pages.map((p) => ({ url: p.path, updatedAt: p.updatedAt?.toISOString() ?? null })),
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * Called by the auth flow on successful login. Promotes guest history
 * (sessionId-bound) into the user's history (userId-bound) with dedup.
 *
 * The BFF route handler that fronts this endpoint is responsible for
 * clearing the `ha_search_session` cookie on success. This controller
 * just performs the data migration.
 */
export const migrate = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = (req as { user?: { id?: string } }).user?.id;
    if (!userId) throw new BadRequestError('Auth required');

    // Accept sessionId from body OR header OR cookie. All values are
    // validated against the v4-UUID format so a hostile value can't
    // run an arbitrary migration.
    const bodyRaw = typeof req.body?.sessionId === 'string' ? req.body.sessionId : '';
    const sessionId = bodyRaw && UUID_V4_REGEX.test(bodyRaw) ? bodyRaw : (readSessionId(req) ?? '');

    if (!sessionId) {
      res.status(200).json({ status: 'success', data: { migrated: 0, dedup: 0 } });
      return;
    }
    const result = await migrateGuestHistory(sessionId, userId);
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
};
