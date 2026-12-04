import type { Request, Response, NextFunction } from 'express';
import { searchService } from '../services/search.service';
import { AppError } from '../middleware/error';
import { ELASTIC_INDICES } from '../constants';
import { placeLabels as labelsOfPlaces } from '../services/places/resolve';

/**
 * Whether the caller may have suggestions made from candidates' profiles:
 * employers and staff, who search them. Everyone else gets none.
 */
export const seesCandidates = (req: Request): boolean =>
  req.user?.role === 'EMPLOYER' || req.user?.role === 'ADMIN' || req.user?.role === 'SUPER_ADMIN';

const AUTOCOMPLETE_TYPES = ['jobs', 'candidates', 'companies', 'all'] as const;
type AutocompleteType = (typeof AUTOCOMPLETE_TYPES)[number];

/**
 * Autocomplete — returns categorized suggestions (titles, skills, companies, locations)
 * GET /api/v1/search/autocomplete?q=react&type=jobs&limit=10
 * type: jobs | all (job titles, skills, companies, places), companies (company
 * names), candidates (roles, skills, places; employers and staff only).
 */
export const autocomplete = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const q = (req.query.q as string) || '';
    const asked = String(req.query.type ?? 'all') as AutocompleteType;
    const type: AutocompleteType = AUTOCOMPLETE_TYPES.includes(asked) ? asked : 'all';
    const limit = Math.min(Number(req.query.limit) || 10, 20);
    if (type === 'candidates' && !seesCandidates(req)) {
      res.status(200).json({ status: 'success', data: { suggestions: [] } });
      return;
    }

    const results = await searchService.autocomplete(q, type, limit);

    res.status(200).json({ status: 'success', data: { suggestions: results } });
  } catch (error) {
    next(error);
  }
};

/** Suggestions a browser shows under its address bar: about what fits there. */
const OPENSEARCH_SUGGESTIONS = 8;

/**
 * Address-bar suggestions, for browsers that added Hire Adda as a search
 * engine (frontend/public/opensearch.xml, 6 Nov 2026): the job suggestions the
 * site's search box shows (job titles, then skills, companies and places), in
 * the OpenSearch suggestions format a browser reads: `[query, [completions]]`.
 * Each completion opens the public search, /jobs?q=. The route sets the
 * `application/x-suggestions+json` type.
 * GET /api/v1/search/opensearch-suggestions?q=java
 */
export const openSearchSuggestions = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const q = String(req.query.q ?? '');
    const results = await searchService.autocomplete(q.trim(), 'jobs', OPENSEARCH_SUGGESTIONS);
    const seen = new Set<string>();
    const completions: string[] = [];
    for (const result of results) {
      const text = String(result.text ?? '').trim();
      const key = text.toLowerCase();
      if (!text || seen.has(key)) continue;
      seen.add(key);
      completions.push(text);
      if (completions.length === OPENSEARCH_SUGGESTIONS) break;
    }
    res.status(200).json([q, completions]);
  } catch (error) {
    next(error);
  }
};

/**
 * Suggest Skills — for form fields (skills input)
 * GET /api/v1/search/suggest/skills?q=reac&limit=15
 */
export const suggestSkills = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const q = (req.query.q as string) || '';
    const limit = Math.min(Number(req.query.limit) || 15, 30);

    const results = await searchService.suggestSkills(q, limit);

    res.status(200).json({ status: 'success', data: { suggestions: results } });
  } catch (error) {
    next(error);
  }
};

/**
 * Skills for a job title — the skills jobs with that title ask for most
 * GET /api/v1/search/suggest/skills-for-title?q=data%20analyst&limit=20
 */
export const suggestSkillsForTitle = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const q = (req.query.q as string) || '';
    const limit = Math.min(Number(req.query.limit) || 20, 30);

    const results = await searchService.skillsForTitle(q, limit);

    res.status(200).json({ status: 'success', data: { suggestions: results } });
  } catch (error) {
    next(error);
  }
};

/**
 * The approved roles a job title names, the most specific first: the job
 * forms' role suggestions (from the Roles list, as admins keep it).
 * GET /api/v1/search/suggest/roles-for-title?q=Senior%20Backend%20Developer
 */
export const suggestRolesForTitle = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const q = (req.query.q as string) || '';
    const limit = Math.min(Number(req.query.limit) || 8, 20);
    const roles = await searchService.rolesForTitle(q, limit);
    res.status(200).json({
      status: 'success',
      data: { suggestions: roles.map((text) => ({ text, count: 0 })) },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * The contextual lists the forms show first (the degrees a level offers, a
 * certification's issuers, an industry's tech stack…), by key, as admins
 * keep them. GET /api/v1/search/suggest/groups
 */
export const suggestionGroups = async (
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    res.status(200).json({
      status: 'success',
      data: { groups: await searchService.suggestionGroups() },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Suggest Locations — for form fields (location input)
 * GET /api/v1/search/suggest/locations?q=mum&limit=10
 */
export const suggestLocations = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const q = (req.query.q as string) || '';
    const limit = Math.min(Number(req.query.limit) || 10, 20);

    const results = await searchService.suggestLocations(q, limit);

    res.status(200).json({ status: 'success', data: { suggestions: results } });
  } catch (error) {
    next(error);
  }
};

/**
 * The place search's suggestions (services/places): states, districts,
 * cities, neighbourhoods, regions, India, Remote, pincodes and areas
 * matching what's typed, each with what it holds in the search the box is
 * for. Candidates are counted for employers and staff only.
 * GET /api/v1/search/suggest/places?q=maha&scope=jobs&limit=10
 */
export const suggestPlaces = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const q = String(req.query.q ?? '');
    const asked = String(req.query.scope ?? 'jobs');
    const scope =
      asked === 'candidates'
        ? seesCandidates(req)
          ? 'candidates'
          : 'any'
        : asked === 'companies' || asked === 'any'
          ? asked
          : 'jobs';
    const limit = Number(req.query.limit) || 10;
    const suggestions = await searchService.suggestPlaces(q, {
      scope: scope as 'jobs' | 'candidates' | 'companies' | 'any',
      limit,
    });
    res.status(200).json({ status: 'success', data: { suggestions } });
  } catch (error) {
    next(error);
  }
};

/**
 * Picked places' names, for a location box opened from a link that names them by id
 * GET /api/v1/search/places?ids=in.maharashtra|in.maharashtra.pune
 */
export const placeLabels = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const ids = String(req.query.ids ?? '')
      .split('|')
      .map((id) => id.trim())
      .filter(Boolean);
    res.status(200).json({ status: 'success', data: { places: labelsOfPlaces(ids) } });
  } catch (error) {
    next(error);
  }
};

/**
 * Suggest Companies — for form fields
 * GET /api/v1/search/suggest/companies?q=goo&limit=10
 */
export const suggestCompanies = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const q = (req.query.q as string) || '';
    const limit = Math.min(Number(req.query.limit) || 10, 20);

    const results = await searchService.suggestCompanies(q, limit);

    res.status(200).json({ status: 'success', data: { suggestions: results } });
  } catch (error) {
    next(error);
  }
};

/**
 * Suggest Job Titles — for form fields
 * GET /api/v1/search/suggest/titles?q=senior&limit=10
 */
export const suggestJobTitles = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const q = (req.query.q as string) || '';
    const limit = Math.min(Number(req.query.limit) || 10, 20);

    const results = await searchService.suggestJobTitles(q, limit);

    res.status(200).json({ status: 'success', data: { suggestions: results } });
  } catch (error) {
    next(error);
  }
};

/**
 * "Did you mean?" spell correction
 * GET /api/v1/search/did-you-mean?q=javasrcipt&index=jobs
 */
export const didYouMean = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const q = (req.query.q as string) || '';
    const index =
      req.query.index === 'candidates'
        ? ELASTIC_INDICES.CANDIDATES
        : req.query.index === 'companies'
          ? ELASTIC_INDICES.EMPLOYERS
          : ELASTIC_INDICES.JOBS;
    // A correction is made from the profiles' words: for those who search them
    if (index === ELASTIC_INDICES.CANDIDATES && !seesCandidates(req)) {
      res.status(200).json({ status: 'success', data: { suggestion: null } });
      return;
    }

    const suggestion = await searchService.didYouMean(q, index);

    res.status(200).json({ status: 'success', data: { suggestion } });
  } catch (error) {
    next(error);
  }
};

/**
 * Search History — get user's recent searches
 * GET /api/v1/search/history?limit=10
 */
export const getSearchHistory = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const limit = Math.min(Number(req.query.limit) || 10, 20);

    const history = await searchService.getSearchHistory(req.user.id, limit);

    res.status(200).json({ status: 'success', data: { history } });
  } catch (error) {
    next(error);
  }
};

/**
 * Clear search history
 * DELETE /api/v1/search/history
 */
export const clearSearchHistory = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);

    await searchService.clearSearchHistory(req.user.id);

    res.status(200).json({ status: 'success', message: 'Search history cleared' });
  } catch (error) {
    next(error);
  }
};

/**
 * Add to search history
 * POST /api/v1/search/history { query, type }
 */
export const addToSearchHistory = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { query, type } = req.body;

    if (!query || !type) throw new AppError('query and type are required', 400);

    await searchService.addToSearchHistory(req.user.id, query, type);

    res.status(200).json({ status: 'success', message: 'Added to search history' });
  } catch (error) {
    next(error);
  }
};

// ─── Field History (generic per-field, per-user) ────────────────────

/**
 * Get field history
 * GET /api/v1/search/field-history/:field?limit=10
 */
export const getFieldHistory = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { field } = req.params;
    const limit = Math.min(Number(req.query.limit) || 10, 20);

    const history = await searchService.getFieldHistory(req.user.id, field as string, limit);

    res.status(200).json({ status: 'success', data: { history } });
  } catch (error) {
    next(error);
  }
};

/**
 * Add to field history
 * POST /api/v1/search/field-history/:field  { value }
 */
export const addToFieldHistory = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { field } = req.params;
    const { value } = req.body;

    await searchService.addToFieldHistory(req.user.id, field as string, value);

    res.status(200).json({ status: 'success', message: 'Added to field history' });
  } catch (error) {
    next(error);
  }
};

/**
 * Clear field history
 * DELETE /api/v1/search/field-history/:field
 */
export const clearFieldHistory = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { field } = req.params;

    await searchService.clearFieldHistory(req.user.id, field as string);

    res.status(200).json({ status: 'success', message: 'Field history cleared' });
  } catch (error) {
    next(error);
  }
};

/**
 * Unified suggestions — serves all 29 suggestion categories from the suggestions index
 * GET /api/v1/search/suggest?q=reac&category=skill&limit=15
 * GET /api/v1/search/suggest?q=mum&category=location&region=IN&limit=10
 * GET /api/v1/search/suggest?q=&category=revenue_range&limit=50
 */
export const suggest = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const q = (req.query.q as string) || '';
    const category = req.query.category as string;
    const limit = Math.min(Number(req.query.limit) || 15, 100);
    const region = req.query.region as string | undefined;

    const results = await searchService.suggest(q, category, limit, region);

    res.status(200).json({ status: 'success', data: { suggestions: results } });
  } catch (error) {
    next(error);
  }
};

/**
 * Popular searches (trending)
 * GET /api/v1/search/popular?limit=10
 */
export const getPopularSearches = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const limit = Math.min(Number(req.query.limit) || 10, 30);

    const searches = await searchService.getPopularSearches(limit);

    res.status(200).json({ status: 'success', data: { searches } });
  } catch (error) {
    next(error);
  }
};
