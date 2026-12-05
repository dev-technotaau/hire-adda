/**
 * Public-API controller — handlers for `/api/v1/public/*`.
 *
 * Auth is optional on every route here; we read `req.user` if present
 * (the optional-auth middleware fills it when a valid token is sent),
 * and pass `authenticated: !!req.user` into the services so sanitisation
 * and the soft-wall behave correctly.
 */
import type { Request, Response, NextFunction } from 'express';
import {
  searchPublicJobs,
  getPublicJobBySlug,
  getEndedJobSummary,
  countPublicJobs,
  countPublicJobsMatching,
  listPublicJobsForSitemap,
  listPublicJobsInSitemapBucket,
  jobSearchCompanies,
  type PublicJobSearchInput,
} from '../services/public-jobs.service';
import {
  LANDING_KINDS,
  landingFeed,
  landingFeedBucket,
  landingNeighbours,
  legacyLandings,
  type LandingKind,
} from '../services/landing-catalogue.service';
import {
  searchPublicCompanies,
  getPublicCompanyBySlug,
  getCompanyJobs,
  countPublicCompanies,
  listPublicCompaniesForSitemap,
  listPublicCompaniesInSitemapBucket,
  countCompanyReviewPages,
  listCompanyReviewPagesByOffset,
  listCompanyReviewPagesInSitemapBucket,
} from '../services/public-companies.service';
import { listCompanyLandings } from '../services/public-stats.service';
import {
  countPopularPages,
  listPopularPagesByOffset,
  listPopularPagesInBucket,
} from '../services/search-history.service';
import {
  countPublicVendorsForSitemap,
  listPublicVendorsForSitemap,
  listPublicVendorsInSitemapBucket,
  listVendorLandings,
} from '../services/vendor.service';
import { BadRequestError } from '../exceptions';
import { isServerRender } from '../utils/server-render';
import { bucketIdRange, parseBucket } from '../utils/sitemap-buckets';
import { SEARCH_SURFACES, type SearchSurface } from '../ingest/search-profile';
import { benefitKeysFromQuery } from '../services/job-benefit-filter';

function isAuthenticated(req: Request): boolean {
  return Boolean((req as any).user?.id);
}

/** Which version of a public list a request gets: signed in, server render or guest. */
export function audienceBucket(req: Request): string {
  if (isAuthenticated(req)) return 'a1';
  return isServerRender(req) ? 's1' : 'a0';
}

function toInt(v: unknown): number | undefined {
  if (v == null || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Normalise a caller-supplied date to ISO, or drop it.
 *
 * This value goes straight into an Elasticsearch `range` on `createdAt`. It
 * used to be forwarded with only a `typeof === 'string'` check, so anything
 * unparseable reached the query builder and made a PUBLIC endpoint 500.
 *
 * A bare day-count (the frontend's Date Posted filter sends `'7'`) is also
 * wrong here — ES reads a bare number as epoch millis, i.e. 1970, so the filter
 * silently matched everything. Rejecting it is better than pretending: the
 * caller gets unfiltered results rather than a crash, and the frontend fix
 * sends a real ISO date.
 */
function toIsoDate(v: unknown): string | undefined {
  if (typeof v !== 'string' || v === '') return undefined;
  const ms = Date.parse(v);
  return Number.isNaN(ms) ? undefined : new Date(ms).toISOString();
}

/** A public job search from its query parameters (the listing pages' vocabulary). */
/** A coordinate within ±`limit` degrees, to 4 places (about 11 m); anything else is none. */
function toCoordinate(value: unknown, limit: number): number | undefined {
  if (typeof value !== 'string' || value.trim() === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) && Math.abs(n) <= limit ? Math.round(n * 1e4) / 1e4 : undefined;
}

/** "Near me" (11 Nov 2026): a point, with its radius when one is given. */
function nearMeInput(
  q: Record<string, unknown>
): Pick<PublicJobSearchInput, 'latitude' | 'longitude' | 'radiusKm'> {
  const latitude = toCoordinate(q.latitude, 90);
  const longitude = toCoordinate(q.longitude, 180);
  if (latitude === undefined || longitude === undefined) return {};
  const radius = toInt(q.radiusKm);
  return {
    latitude,
    longitude,
    ...(radius !== undefined && radius >= 1 && radius <= 500 ? { radiusKm: radius } : {}),
  };
}

function publicSearchInput(q: Record<string, unknown>): PublicJobSearchInput {
  return {
    query: typeof q.q === 'string' ? q.q : undefined,
    curated: typeof q.curated === 'string' ? q.curated : undefined,
    role: typeof q.role === 'string' ? q.role : undefined,
    title: typeof q.title === 'string' ? q.title : undefined,
    skills: typeof q.skills === 'string' ? q.skills : undefined,
    designation: typeof q.designation === 'string' ? q.designation : undefined,
    cities: typeof q.cities === 'string' ? q.cities : undefined,
    location: typeof q.location === 'string' ? q.location.slice(0, 1000) : undefined,
    // The picked places' ids, aligned with location's entries (services/places)
    place: typeof q.place === 'string' ? q.place.slice(0, 1000) : undefined,
    // A city's or state's search with the India-wide jobs too
    panIndia: q.panIndia === 'true' ? true : undefined,
    company: typeof q.company === 'string' ? q.company : undefined,
    // The Company filter: a company's id (the service checks its shape)
    employer: typeof q.employer === 'string' ? q.employer.slice(0, 64) : undefined,
    experienceMin: toInt(q.experienceMin),
    experienceMax: toInt(q.experienceMax),
    workMode: typeof q.workMode === 'string' ? q.workMode : undefined,
    jobType: typeof q.jobType === 'string' ? q.jobType : undefined,
    experienceLevel: typeof q.experienceLevel === 'string' ? q.experienceLevel : undefined,
    educationRequired: typeof q.educationRequired === 'string' ? q.educationRequired : undefined,
    companyType: typeof q.companyType === 'string' ? q.companyType : undefined,
    industry: typeof q.industry === 'string' ? q.industry : undefined,
    department: typeof q.department === 'string' ? q.department : undefined,
    category: typeof q.category === 'string' ? q.category : undefined,
    qualification: typeof q.qualification === 'string' ? q.qualification : undefined,
    shiftType: typeof q.shiftType === 'string' ? q.shiftType : undefined,
    salaryMin: toInt(q.salaryMin),
    salaryMax: toInt(q.salaryMax),
    postedAfter: toIsoDate(q.postedAfter),
    // "Near me": both coordinates or neither, and a radius of 1 to 500 km
    ...nearMeInput(q),
    sortBy: typeof q.sortBy === 'string' ? (q.sortBy as any) : undefined,
    page: toInt(q.page),
    limit: toInt(q.limit),
    cursor: typeof q.cursor === 'string' ? q.cursor : undefined,
    surface:
      typeof q.surface === 'string' && (SEARCH_SURFACES as readonly string[]).includes(q.surface)
        ? (q.surface as SearchSurface)
        : undefined,
    origin: q.origin === 'NATIVE' || q.origin === 'EXTERNAL' ? q.origin : undefined,
    easyApply: q.easyApply === 'true' ? true : undefined,
    // Benefits (28 Nov 2026): catalogue keys, comma-separated, unknown ones dropped
    benefits: benefitKeysFromQuery(q.benefits, { forJobs: true }),
  };
}

export const searchJobs = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const input = publicSearchInput(req.query as Record<string, unknown>);
    const result = await searchPublicJobs({
      ...input,
      authenticated: isAuthenticated(req),
      serverRender: isServerRender(req),
      // The search page: nothing found is retried, and the answer says so.
      // Feeds, related lists and counts name a surface and get exact answers.
      correct: !input.surface,
      // …and words that name a company bring its jobs first, or say it has none
      nameCompanies: !input.surface,
    });
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /public/jobs/companies?q=&limit= — companies hiring on the job search,
 * for its Company filter: by the words of their name (two letters or more),
 * else the most hiring, each with its number of jobs.
 */
export const jobCompanies = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const limit = toInt(req.query.limit) ?? 8;
    res
      .status(200)
      .json({ status: 'success', data: { companies: await jobSearchCompanies(q, limit) } });
  } catch (err) {
    next(err);
  }
};

/** GET /public/jobs/:slug/ended — an ended job's title and city, for its 404's similar jobs. */
export const getEndedJob = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res
      .status(200)
      .json({ status: 'success', data: await getEndedJobSummary(String(req.params.slug)) });
  } catch (err) {
    next(err);
  }
};

/** Landing presets counted per call, and how many count at once. */
const LANDING_COUNTS_MAX = 100;
const LANDING_COUNTS_PARALLEL = 8;

/**
 * POST /public/jobs/landing-counts — how many jobs each landing page shows,
 * so the sitemaps leave out landings with fewer than 5 (task 1.20). Server
 * renders only. External jobs count where their source allows landing
 * counts. Body: { presets: [{ q, cities, category, … }] }; answers
 * { counts: [n | null] } in the same order (null: that count failed).
 */
export const landingCounts = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!isServerRender(req)) {
      res.status(403).json({ status: 'error', message: 'Server renders only' });
      return;
    }
    const presets = (req.body as { presets?: unknown })?.presets;
    if (
      !Array.isArray(presets) ||
      presets.length > LANDING_COUNTS_MAX ||
      presets.some((p) => typeof p !== 'object' || p === null || Array.isArray(p))
    ) {
      throw new BadRequestError(`Send { presets: [...] }, at most ${LANDING_COUNTS_MAX}`);
    }
    const counts: Array<number | null> = new Array(presets.length).fill(null);
    let next_ = 0;
    const worker = async () => {
      while (next_ < presets.length) {
        const i = next_++;
        try {
          counts[i] = await countPublicJobsMatching({
            ...publicSearchInput(presets[i] as Record<string, unknown>),
            surface: 'landingCounts',
          });
        } catch {
          counts[i] = null;
        }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(LANDING_COUNTS_PARALLEL, presets.length) }, worker)
    );
    res.status(200).json({ status: 'success', data: { counts } });
  } catch (err) {
    next(err);
  }
};

/** Rows per page of a sitemap feed. A full sitemap file of 50,000 takes 25 requests. */
const SITEMAP_FEED_PAGE = 2_000;

/**
 * A sitemap feed: every job or company search engines may index, in a fixed
 * order, whatever a visitor's search would rank or cap (a guest's stops at 30).
 * Server renders only: it isn't a way to page through the whole site.
 */
const sitemapFeed =
  (
    list: (page: { offset: number; limit: number }) => Promise<unknown[]>,
    count: () => Promise<number>,
    listBucket: (page: {
      range: { gte?: string; lt?: string };
      after: string | null;
      limit: number;
    }) => Promise<{ items: unknown[]; cursor: string | null }>
  ) =>
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!isServerRender(req)) {
        res.status(403).json({ status: 'error', message: 'Server renders only' });
        return;
      }
      const limit = Math.min(
        Math.max(Math.floor(toInt(req.query.limit) ?? SITEMAP_FEED_PAGE), 1),
        SITEMAP_FEED_PAGE
      );
      // One sitemap file, a fixed range of ids (utils/sitemap-buckets.ts,
      // 6 Nov 2026), a page at a time by id. The answer names the file, so a
      // sitemap knows this backend split it.
      if (req.query.level !== undefined || req.query.bucket !== undefined) {
        const split = parseBucket(req.query.level, req.query.bucket);
        if (!split) throw new BadRequestError('No such sitemap file');
        const after = sitemapCursor(req.query.after);
        const page = await listBucket({
          range: bucketIdRange(split.level, split.bucket),
          after,
          limit,
        });
        res.status(200).json({
          status: 'success',
          data: {
            items: page.items,
            bucket: { level: split.level, index: split.bucket },
            cursor: page.cursor,
          },
        });
        return;
      }
      const offset = Math.max(Math.floor(toInt(req.query.offset) ?? 0), 0);
      const [items, total] = await Promise.all([list({ offset, limit }), count()]);
      res
        .status(200)
        .json({ status: 'success', data: { items, pagination: { total, offset, limit } } });
    } catch (err) {
      next(err);
    }
  };

/** A sitemap page's cursor: where the last page ended (an id or an address), or null. */
function sitemapCursor(value: unknown): string | null {
  if (typeof value !== 'string' || value === '') return null;
  if (value.length > 400) throw new BadRequestError('No such sitemap page');
  return value;
}

/** GET /public/sitemap/jobs: only jobs search engines may index. */
export const sitemapJobs = sitemapFeed(
  listPublicJobsForSitemap,
  countPublicJobs,
  listPublicJobsInSitemapBucket
);

/** GET /public/sitemap/companies: every company the directory lists. */
export const sitemapCompanies = sitemapFeed(
  listPublicCompaniesForSitemap,
  countPublicCompanies,
  listPublicCompaniesInSitemapBucket
);

/**
 * GET /public/sitemap/company-reviews: each listed company whose reviews pages
 * search engines may index (2 pages each), split by company id as the
 * companies are (4 Dec 2026). /public/companies-with-reviews-sitemap still
 * reads them whole, for a frontend from before the split.
 */
export const sitemapCompanyReviews = sitemapFeed(
  listCompanyReviewPagesByOffset,
  countCompanyReviewPages,
  listCompanyReviewPagesInSitemapBucket
);

/**
 * GET /public/sitemap/vendors: every vendor the directory lists, split by
 * vendor id as the companies are (4 Dec 2026). The sitemap read the
 * directory's own search before, which gives 50 a page: it asked for 100 and
 * stopped at the first page.
 */
export const sitemapVendors = sitemapFeed(
  listPublicVendorsForSitemap,
  countPublicVendorsForSitemap,
  listPublicVendorsInSitemapBucket
);

/**
 * GET /public/sitemap/popular-searches: every page people searched, once each
 * however many searches show it (`path`, and `updatedAt`, when it was last
 * searched), split by a hash of the address as the landing pages are (4 Dec
 * 2026). It was the top 5,000 searches, read whole from
 * /public/search-aggregates, which a frontend from before still reads.
 */
export const sitemapPopularSearches = sitemapFeed(
  listPopularPagesByOffset,
  countPopularPages,
  listPopularPagesInBucket
);

/** GET /public/sitemap/company-landings: the city and industry pages, and what each lists. */
export const sitemapCompanyLandings = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!isServerRender(req)) {
      res.status(403).json({ status: 'error', message: 'Server renders only' });
      return;
    }
    res.status(200).json({ status: 'success', data: await listCompanyLandings() });
  } catch (err) {
    next(err);
  }
};

/** GET /public/sitemap/vendor-landings: the vendor directory's place pages, and what each lists. */
export const sitemapVendorLandings = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!isServerRender(req)) {
      res.status(403).json({ status: 'error', message: 'Server renders only' });
      return;
    }
    res.status(200).json({ status: 'success', data: { places: await listVendorLandings() } });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /public/sitemap/community: the community posts search engines may list,
 * a page at a time after the last page's `cursor`. None while the feed is off.
 * With a `level` and `bucket`, one sitemap file's posts (4 Dec 2026): a fixed
 * range of post ids, as the jobs' files are, so the posts can fill 16 or 256
 * files. The answer names the file, so the sitemap knows this backend split
 * it. Without them, the page and the total, as before the split.
 */
export const sitemapCommunity = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!isServerRender(req)) {
      res.status(403).json({ status: 'error', message: 'Server renders only' });
      return;
    }
    const { LISTED_PAGE, listedPosts, listedPostsInBucket } = await import('../community/listed');
    const limit = Math.min(
      Math.max(Math.floor(toInt(req.query.limit) ?? LISTED_PAGE), 1),
      LISTED_PAGE
    );
    const after = sitemapCursor(req.query.after);
    if (req.query.level !== undefined || req.query.bucket !== undefined) {
      const split = parseBucket(req.query.level, req.query.bucket);
      if (!split) throw new BadRequestError('No such sitemap file');
      const page = await listedPostsInBucket({
        range: bucketIdRange(split.level, split.bucket),
        after,
        limit,
      });
      res.status(200).json({
        status: 'success',
        data: {
          items: page.items,
          bucket: { level: split.level, index: split.bucket },
          cursor: page.cursor,
        },
      });
      return;
    }
    res.status(200).json({ status: 'success', data: await listedPosts({ after, limit }) });
  } catch (err) {
    next(err);
  }
};

/** Landings per request to the catalogue's feed, as the other sitemap feeds. */
const LANDING_FEED_PAGE = 2_000;

/**
 * GET /public/sitemap/job-landings: the job landing pages worth indexing,
 * with their counts, from the catalogue landing-catalogue.service.ts keeps,
 * biggest first. `kinds` (comma-separated), `plain` (only pages about no
 * place, and for companies no role), `offset` or `page`, and `limit` (at most
 * 2,000) page through it; `pagination.total` is the filtered total. Without
 * any of them: the biggest 5,000, for a frontend that reads the list whole.
 */
export const sitemapJobLandings = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!isServerRender(req)) {
      res.status(403).json({ status: 'error', message: 'Server renders only' });
      return;
    }
    const q = req.query as Record<string, unknown>;
    if (
      ['offset', 'page', 'limit', 'kinds', 'plain', 'level', 'bucket', 'after'].every(
        (key) => q[key] === undefined
      )
    ) {
      res.status(200).json({ status: 'success', data: await legacyLandings() });
      return;
    }
    const limit = Math.min(
      Math.max(Math.floor(toInt(q.limit) ?? LANDING_FEED_PAGE), 1),
      LANDING_FEED_PAGE
    );
    const kinds =
      typeof q.kinds === 'string'
        ? q.kinds
            .split(',')
            .filter((kind): kind is LandingKind => LANDING_KINDS.includes(kind as LandingKind))
        : undefined;
    // One sitemap file, a fixed set of addresses (utils/sitemap-buckets.ts,
    // 6 Nov 2026), a page at a time by address. The answer names the file.
    if (q.level !== undefined || q.bucket !== undefined) {
      const split = parseBucket(q.level, q.bucket);
      if (!split) throw new BadRequestError('No such sitemap file');
      const page = await landingFeedBucket({
        kinds,
        level: split.level,
        bucket: split.bucket,
        after: sitemapCursor(q.after),
        limit,
      });
      res.status(200).json({
        status: 'success',
        data: {
          landings: page.landings,
          builtAt: page.builtAt,
          pagination: { total: page.total, limit },
          bucket: { level: split.level, index: split.bucket },
          cursor: page.cursor,
        },
      });
      return;
    }
    const offset =
      q.offset !== undefined
        ? Math.max(Math.floor(toInt(q.offset) ?? 0), 0)
        : (Math.max(Math.floor(toInt(q.page) ?? 1), 1) - 1) * limit;
    const feed = await landingFeed({
      kinds,
      plain: q.plain === '1' || q.plain === 'true',
      offset,
      limit,
    });
    res.status(200).json({
      status: 'success',
      data: {
        landings: feed.landings,
        builtAt: feed.builtAt,
        pagination: { total: feed.total, offset, limit },
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /public/sitemap/job-landings/related?path=&role=&city=&years=&company=:
 * a landing page's neighbours in the catalogue (its related searches), and
 * whether the page itself is listed (null before the first build).
 */
export const sitemapJobLandingsRelated = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    if (!isServerRender(req)) {
      res.status(403).json({ status: 'error', message: 'Server renders only' });
      return;
    }
    const q = req.query as Record<string, unknown>;
    const path = typeof q.path === 'string' ? q.path : '';
    if (!/^\/[a-z0-9/-]{1,300}$/i.test(path)) throw new BadRequestError('A page path is required');
    const word = (value: unknown) =>
      typeof value === 'string' && /^[a-z0-9-]{1,120}$/i.test(value)
        ? value.toLowerCase()
        : undefined;
    const years = toInt(q.years);
    res.status(200).json({
      status: 'success',
      data: await landingNeighbours({
        path: path.toLowerCase(),
        role: word(q.role),
        city: word(q.city),
        company: word(q.company),
        years: years !== undefined && years >= 0 ? Math.floor(years) : undefined,
      }),
    });
  } catch (err) {
    next(err);
  }
};

export const getJobBySlug = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const slug = String(req.params.slug || '');
    if (!slug) throw new BadRequestError('Slug is required');
    const result = await getPublicJobBySlug(slug, isAuthenticated(req));
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
};

export const searchCompanies = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const q = req.query;
    const result = await searchPublicCompanies({
      query: typeof q.q === 'string' ? q.q : undefined,
      curated: typeof q.curated === 'string' ? q.curated : undefined,
      industry: typeof q.industry === 'string' ? q.industry : undefined,
      location: typeof q.location === 'string' ? q.location.slice(0, 1000) : undefined,
      // The picked places' ids, aligned with location's entries (services/places)
      place: typeof q.place === 'string' ? q.place.slice(0, 1000) : undefined,
      city: typeof q.city === 'string' ? q.city : undefined,
      cities: typeof q.cities === 'string' ? q.cities : undefined,
      size: typeof q.size === 'string' ? q.size : undefined,
      companyType: typeof q.companyType === 'string' ? q.companyType : undefined,
      category: typeof q.category === 'string' ? q.category : undefined,
      isVerified: q.isVerified === 'true',
      hasOpenJobs: q.hasOpenJobs === 'true',
      // Benefits (28 Nov 2026, D6): companies offering any of these
      benefits: benefitKeysFromQuery(q.benefits, { forJobs: false }),
      featured: q.featured === 'true',
      sortBy: typeof q.sortBy === 'string' ? (q.sortBy as any) : undefined,
      page: toInt(q.page),
      limit: toInt(q.limit),
      // The companies page: nothing found is retried, and the answer says so
      correct: true,
      authenticated: isAuthenticated(req),
      serverRender: isServerRender(req),
    });
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
};

export const getCompanyBySlug = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const slug = String(req.params.slug || '');
    if (!slug) throw new BadRequestError('Slug is required');
    const userId = (req as { user?: { id?: string } }).user?.id ?? null;
    const result = await getPublicCompanyBySlug(slug, isAuthenticated(req), userId);
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /public/companies/:slug/jobs — paginated, filterable jobs feed
 * for the company-detail Jobs tab. Returns dynamic facets so the
 * filter pills only show options that exist in the company's posted
 * jobs.
 */
export const getCompanyJobsBySlug = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const slug = String(req.params.slug || '');
    if (!slug) throw new BadRequestError('Slug is required');
    const q = req.query;
    const result = await getCompanyJobs({
      slug,
      jobType: typeof q.jobType === 'string' ? q.jobType : undefined,
      workMode: typeof q.workMode === 'string' ? q.workMode : undefined,
      location: typeof q.location === 'string' ? q.location : undefined,
      experienceLevel: typeof q.experienceLevel === 'string' ? q.experienceLevel : undefined,
      department: typeof q.department === 'string' ? q.department : undefined,
      page: toInt(q.page),
      limit: toInt(q.limit),
      authenticated: isAuthenticated(req),
    });
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
};
