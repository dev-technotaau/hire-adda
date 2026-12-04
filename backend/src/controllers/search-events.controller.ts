/**
 * Search insights: the search pages' reports (POST /public/search-events)
 * and the super-admin reads (/super-admin/search-insights).
 * services/search-events.service.ts holds the rules.
 */
import type { Request, Response, NextFunction } from 'express';
import {
  recordSearchEventsSafely,
  scopeOf,
  searchEventsBodySchema,
  searchInsightsLists,
  searchInsightsQuerySchema,
  searchInsightsSummary,
  searchRelevanceInsights,
} from '../services/search-events.service';
import { searchService } from '../services/search.service';

const SESSION_COOKIE = 'ha_search_session';
const SESSION_HEADER = 'x-guest-session';
// The same check the search history makes: only a v4 UUID is a session
const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Who reported: the signed-in user, else the guest's search session (set by the BFF). */
function ownerOf(req: Request): { userId?: string; sessionId?: string } {
  const userId = (req as { user?: { id?: string } }).user?.id;
  if (userId) return { userId };
  const header = req.headers[SESSION_HEADER];
  const fromHeader = Array.isArray(header) ? header[0] : header;
  if (typeof fromHeader === 'string' && UUID_V4_REGEX.test(fromHeader)) {
    return { sessionId: fromHeader };
  }
  const fromCookie = req.cookies?.[SESSION_COOKIE];
  if (typeof fromCookie === 'string' && UUID_V4_REGEX.test(fromCookie)) {
    return { sessionId: fromCookie };
  }
  return {};
}

/**
 * POST /public/search-events — a page of results shown, or a result opened.
 * Always answers 202: a report that can't be stored is logged, never an error
 * the page has to deal with.
 */
export const record = async (req: Request, res: Response) => {
  const parsed = searchEventsBodySchema.safeParse(req.body);
  if (parsed.success) {
    await recordSearchEventsSafely(parsed.data.events, ownerOf(req), req.get('user-agent'));
  }
  res.status(202).json({ status: 'success' });
};

/** GET /super-admin/search-insights/summary — the overview. */
export const summary = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const scope = scopeOf(searchInsightsQuerySchema.parse(req.query));
    res.status(200).json({ status: 'success', data: await searchInsightsSummary(scope) });
  } catch (error) {
    next(error);
  }
};

/** GET /super-admin/search-insights/lists — the queries and results tabs. */
export const lists = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const scope = scopeOf(searchInsightsQuerySchema.parse(req.query));
    res.status(200).json({ status: 'success', data: await searchInsightsLists(scope) });
  } catch (error) {
    next(error);
  }
};

/** GET /super-admin/search-insights/relevance — the answers to "How relevant do you find these jobs?". */
export const relevance = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const scope = scopeOf(searchInsightsQuerySchema.parse(req.query));
    res.status(200).json({ status: 'success', data: await searchRelevanceInsights(scope) });
  } catch (error) {
    next(error);
  }
};

/** GET /super-admin/search-insights/patterns — when, how and with what people search (16 Nov 2026) */
export const patterns = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const scope = scopeOf(searchInsightsQuerySchema.parse(req.query));
    const { searchPatterns } = await import('../services/search-patterns.service');
    res.status(200).json({ status: 'success', data: await searchPatterns(scope) });
  } catch (error) {
    next(error);
  }
};

/** GET /super-admin/search-insights/engine — OpenSearch Query Insights, the last hour. */
/**
 * How well the place search reads places (services/place-insights.service.ts):
 * records by precision, addresses no place answers, location box entries.
 */
export const places = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { placeInsights } = await import('../services/place-insights.service');
    res.status(200).json({
      status: 'success',
      data: await placeInsights(scopeOf(searchInsightsQuerySchema.parse(req.query))),
    });
  } catch (error) {
    next(error);
  }
};

export const engine = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.status(200).json({ status: 'success', data: await searchService.engineInsights() });
  } catch (error) {
    next(error);
  }
};
