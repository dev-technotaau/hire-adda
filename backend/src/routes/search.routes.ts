import { Router, type NextFunction, type Request, type Response } from 'express';
import { optionalAuth, protect } from '../middleware/auth';
import { searchLimiter } from '../middleware/rate-limit';
import { cache } from '../middleware/cache';
import { etagCache } from '../middleware/etag';
import { validate } from '../validators/validate';
import {
  autocompleteQuery,
  placeLabelsQuery,
  placeSuggestQuery,
  suggestQuery,
  didYouMeanQuery,
  popularQuery,
  unifiedSuggestQuery,
  fieldHistoryParams,
  fieldHistoryQuery,
  fieldHistoryBody,
} from '../validators/search.validators';
import * as searchController from '../controllers/search.controller';
import { SUGGESTIONS_TAG } from '../services/cache-tags';

const router = Router();

/**
 * Who's asking, only where it matters: suggestions and corrections made from
 * candidates' profiles go to employers and staff (seesCandidates). Job and
 * company ones stay anonymous, without a session lookup per keystroke.
 */
const aboutCandidates = (req: Request) =>
  req.query.type === 'candidates' || req.query.index === 'candidates';
const signedInForCandidates = (req: Request, res: Response, next: NextFunction) =>
  aboutCandidates(req) ? optionalAuth(req, res, next) : next();
/** Cached apart for those who may see candidates' suggestions and those who may not. */
const audienceKey = (req: Request) =>
  aboutCandidates(req)
    ? `${req.originalUrl}::${searchController.seesCandidates(req) ? 'staff' : 'public'}`
    : req.originalUrl;

/**
 * Suggestions depend on the suggestion lists as admins keep them
 * (services/suggestions): a change there bumps this tag, so a cached answer
 * never outlives it.
 */
const listsTag = () => [SUGGESTIONS_TAG];

// Apply search-specific rate limiter (60 req/min)
router.use(searchLimiter);

// Public routes (no auth required) — with query param validation
router.get(
  '/autocomplete',
  validate({ query: autocompleteQuery }),
  signedInForCandidates,
  etagCache({ ttl: 300 }),
  cache({ ttl: 300, keyGenerator: audienceKey, tags: listsTag }),
  searchController.autocomplete
);
// Address-bar suggestions for browsers that added Hire Adda as a search engine
// (frontend/public/opensearch.xml). The type is set first: a cached hit is
// replayed with res.json, which keeps a type already set.
router.get(
  '/opensearch-suggestions',
  validate({ query: autocompleteQuery }),
  (_req, res, next) => {
    res.type('application/x-suggestions+json');
    next();
  },
  etagCache({ ttl: 300 }),
  cache({ ttl: 300, tags: listsTag }),
  searchController.openSearchSuggestions
);
router.get(
  '/suggest',
  validate({ query: unifiedSuggestQuery }),
  cache({ ttl: 600, tags: listsTag }),
  searchController.suggest
);
// The contextual lists the forms show first, as admins keep them
router.get(
  '/suggest/groups',
  cache({ ttl: 600, tags: listsTag }),
  searchController.suggestionGroups
);
// The approved roles a job title names (the job forms' role suggestions)
router.get(
  '/suggest/roles-for-title',
  validate({ query: suggestQuery }),
  cache({ ttl: 3600, tags: listsTag }),
  searchController.suggestRolesForTitle
);
router.get(
  '/suggest/skills',
  validate({ query: suggestQuery }),
  cache({ ttl: 600, tags: listsTag }),
  searchController.suggestSkills
);
// The skills jobs with this title ask for most (job posting; a candidate's role).
// Titles repeat across forms, so the answer is kept an hour.
router.get(
  '/suggest/skills-for-title',
  validate({ query: suggestQuery }),
  cache({ ttl: 3600, tags: listsTag }),
  searchController.suggestSkillsForTitle
);
router.get(
  '/suggest/locations',
  validate({ query: suggestQuery }),
  cache({ ttl: 600, tags: listsTag }),
  searchController.suggestLocations
);
// The place search's suggestions, counted in the search the box is for
// (services/places). Candidates' counts go to employers and staff only.
const forCandidates = (req: Request) => req.query.scope === 'candidates';
router.get(
  '/suggest/places',
  validate({ query: placeSuggestQuery }),
  (req: Request, res: Response, next: NextFunction) =>
    forCandidates(req) ? optionalAuth(req, res, next) : next(),
  cache({
    ttl: 300,
    keyGenerator: (req) =>
      forCandidates(req)
        ? `${req.originalUrl}::${searchController.seesCandidates(req) ? 'staff' : 'public'}`
        : req.originalUrl,
  }),
  searchController.suggestPlaces
);
// Picked places' names (a location box opened from a link)
router.get(
  '/places',
  validate({ query: placeLabelsQuery }),
  cache({ ttl: 3600 }),
  searchController.placeLabels
);
router.get(
  '/suggest/companies',
  validate({ query: suggestQuery }),
  cache({ ttl: 600, tags: listsTag }),
  searchController.suggestCompanies
);
router.get(
  '/suggest/titles',
  validate({ query: suggestQuery }),
  cache({ ttl: 600, tags: listsTag }),
  searchController.suggestJobTitles
);
router.get(
  '/did-you-mean',
  validate({ query: didYouMeanQuery }),
  signedInForCandidates,
  cache({ ttl: 300, keyGenerator: audienceKey }),
  searchController.didYouMean
);
router.get(
  '/popular',
  validate({ query: popularQuery }),
  etagCache({ ttl: 600 }),
  cache({ ttl: 600 }),
  searchController.getPopularSearches
);

// Protected routes (auth required)
router.get('/history', protect, searchController.getSearchHistory);
router.post('/history', protect, searchController.addToSearchHistory);
router.delete('/history', protect, searchController.clearSearchHistory);

// Field-specific history (generic: location, skill, company)
router.get(
  '/field-history/:field',
  protect,
  validate({ params: fieldHistoryParams, query: fieldHistoryQuery }),
  searchController.getFieldHistory
);
router.post(
  '/field-history/:field',
  protect,
  validate({ params: fieldHistoryParams, body: fieldHistoryBody }),
  searchController.addToFieldHistory
);
router.delete(
  '/field-history/:field',
  protect,
  validate({ params: fieldHistoryParams }),
  searchController.clearFieldHistory
);

export default router;
