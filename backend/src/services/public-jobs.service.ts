/**
 * Public-jobs service. Wraps the existing ES-backed `searchService` and
 * the Prisma single-row reads, then runs every response through
 * `public-sanitiser` before returning.
 *
 * Used by:
 *   - `/api/v1/public/jobs` (list/search)
 *   - `/api/v1/public/jobs/:slug` (detail)
 *   - Sitemap generators (`listPublicJobsForSitemap`)
 */
import { prisma } from '../config/prisma';
import {
  jobPlaceFields,
  searchService,
  type JobSearchCompany,
  type LandingFacets,
  type LandingFacetsSpec,
  type SearchScope,
} from './search.service';
import { ASKED_NOW } from './screening-questions';
import type { JobPageLandings } from './landing-catalogue.service';
import type { JobCuratedFacts } from './job-curated-pages';

/** The landing pages a job is on, for its page (jobLandingsOf) */
export interface PublicJobLandings extends JobPageLandings {
  /** The curated pages that list it, worth indexing ("IT Jobs", "Work From Home Jobs") */
  curated: Array<{ path: string; label: string }>;
  /** The pages its facts name: its functional area's, its department's, its role's */
  factPages: { functionalArea?: string; department?: string; role?: string };
}

const NO_LANDINGS: PublicJobLandings = {
  home: null,
  places: [],
  roles: [],
  company: [],
  curatedPlaces: [],
  rolePage: null,
  curated: [],
  factPages: {},
};
import { applyGuestResultCap, guestCapExempt, sanitiseJobForPublic } from './public-sanitiser';
import {
  RECRUITER_COMPANY_SELECT,
  directHrContactAvailable,
  hiringTeamFor,
} from './recruiter-contact.service';
import { NotFoundError } from '../exceptions';
import logger from '../config/logger';
import { decodeSearchCursor } from '../utils/search-cursor';
import { type SearchSurface } from '../ingest/search-profile';
import { INDEXABLE_JOB_WHERE, INDEXABLE_SEO_MODES, jobSurfaceWhere } from '../ingest/surface-scope';
import { EXTERNAL_JOB_INCLUDE, externalJobBlock } from '../ingest/job-page';
import { jobPlacesOf, resolveIndiaPlace } from '../ingest/geo/india-places';
import { getBySlug } from './curated.service';
import {
  isCompanyListing,
  jobSearchFromPreset,
  titleClause,
  type JobPresetSearch,
} from './curated-filters';
import { LISTED_COMPANY_WHERE, companyIdsWithOpenJobs } from './curated-companies';
import { districtKey, placeLevelOf } from '../ingest/geo/india-districts';
import {
  HYBRID_JOBS,
  PAN_INDIA_JOBS,
  panIndiaApplies,
  placeClause,
  placeShould,
  type PlaceSearchFilter,
} from './places/clauses';
import { filterIdOf, INDIA_ID, placeById, widerPlace, type Place } from './places/model';
import { resolvePlaceRequest, type PlaceResolution } from './places/resolve';
import { narrowerPlaces, placeSummaryOf, type PlaceSearchSummary } from './places/summary';
import { placeListDecisions } from './places/list-decisions';
import { hasOperatorChars, parseMultiValue } from '../lib/operator-parser';
import { isCompanyId, normaliseCompanyId } from '../utils/company-id';
import { applicantBand, COUNTED_APPLICATION } from '../utils/applicant-band';
import { COMPANY_OFFER_SELECT, withCompanyOffer } from './job-benefits';

export interface PublicJobSearchInput {
  /** Free-text. */
  query?: string;
  /** A curated page's slug: its saved filter, beneath the visitor's own choices. */
  curated?: string;
  /**
   * A landing URL's role ("it", "software-engineer"): the curated page of that
   * name when there is one, else jobs with those words in their title.
   */
  role?: string;
  /** Jobs with these words in their title. */
  title?: string;
  /** Comma-separated. Operators: `,` AND, `|` OR, `!` NOT prefix. */
  skills?: string;
  designation?: string;
  cities?: string;
  /**
   * The location box's entries, "|"-separated: places typed or picked. Read
   * by the place search (services/places): "India" is every job in India, a
   * state or district every job in any of its towns, "Remote" remote jobs,
   * "Hybrid" the hybrid work mode; text no place answers matches the
   * address's words, as it always did.
   */
  location?: string;
  /**
   * The picked entries' place ids, "|"-separated and aligned with
   * `location`'s ("" for an entry typed rather than picked).
   */
  place?: string;
  /**
   * A city's, district's or state's search with the India-wide jobs too
   * ("India", "Pan India"), which the 3 Nov 2026 rule otherwise leaves to
   * India-wide searches: the "+ N pan-India jobs" chip.
   */
  panIndia?: boolean;
  /**
   * Internal, never from a request: this place filter instead of the places
   * asked for (the summary's counts: pan-India jobs, a wider place).
   */
  placeFilter?: PlaceSearchFilter;
  /** One company's jobs, by the company page's slug */
  company?: string;
  /**
   * The job search's Company filter (12 Nov 2026): one company's jobs, by its
   * id. Any company with jobs in the search, unlike `company`, which only
   * takes a listed company's page (and keeps its SEO landing pages as they were).
   */
  employer?: string;
  experienceMin?: number;
  experienceMax?: number;
  /** These six and `industry` take a sidebar's several picks (lib/filter-picks.ts). */
  workMode?: string;
  jobType?: string;
  shiftType?: string;
  experienceLevel?: string;
  educationRequired?: string;
  companyType?: string;
  industry?: string;
  department?: string;
  category?: string;
  qualification?: string;
  salaryMin?: number;
  salaryMax?: number;
  postedAfter?: string;
  /**
   * "Near me" (11 Nov 2026): jobs within `radiusKm` (25 by default) of this
   * point, by distance alone. Both or neither.
   */
  latitude?: number;
  longitude?: number;
  radiusKm?: number;
  sortBy?: 'relevance' | 'date' | 'salary' | 'salary_asc' | 'distance';
  page?: number;
  limit?: number;
  /**
   * The previous page's `nextCursor`, for pages past OpenSearch's result
   * window (`search_after`). Takes the place of `page`.
   */
  cursor?: string;
  /** Provided by the route handler from req.user — drives sanitisation. */
  authenticated?: boolean;
  /**
   * A server-side render (listing pages, feeds, sitemaps; see
   * `isServerRender`): no guest cap and pages up to 100, sanitised like a guest.
   */
  serverRender?: boolean;
  /**
   * A search that finds nothing is retried: the words corrected, else any of
   * them, and the answer says so (`search`). The search page only; internal
   * counts and audits must see "nothing" as nothing.
   */
  correct?: boolean;
  /**
   * Words that name a company bring its jobs first (however its name was
   * typed), and the answer names it with its open jobs (`namedCompany`).
   * The search page only, like `correct`.
   */
  nameCompanies?: boolean;
  /**
   * Where the list is shown (homepage, trending, related, companyPages,
   * rssFeeds, landingCounts…): external jobs appear only where their source
   * allows (external-jobs-free-routes-scope.md §3.8).
   */
  surface?: SearchSurface;
  /** NATIVE or EXTERNAL jobs only */
  origin?: 'NATIVE' | 'EXTERNAL';
  /** Listed on Hire Adda since (publishedAt): the saved-search "new" count */
  listedAfter?: string;
  /** "Easy apply on Hire Adda": only jobs that take applications here */
  easyApply?: boolean;
  /** The Benefits filter (28 Nov 2026): jobs offering any of these catalogue keys */
  benefits?: string[];
  /**
   * Count it as a person's search (Kafka `search.performed`). By default not
   * for a list our pages show (a `surface`), nor a listing or landing page our
   * server rendered without words: those were ~320k a day, crawlers loading
   * pages, 97% of the KafkaEvent table (23 Nov 2026). Internal lookups pass
   * false. Never read from a request.
   */
  track?: boolean;
  /**
   * Only jobs search engines may index (INDEXABLE_JOB_WHERE's SEO modes): the
   * agent search (services/agent-search, 8 Dec 2026) passes on no job that is
   * kept out of search engines. Never read from a request.
   */
  indexableOnly?: boolean;
  /**
   * The agent search's question (services/agent-search, 11 Dec 2026): one
   * page of up to MAX_AGENT_PAGE_SIZE jobs, past the 30 a guest's search by
   * words stops at (owner decision: an agent can't sign in, and each job it
   * gets is one a signed-out visitor can open). Sanitised like a guest's all
   * the same. Never read from a request.
   */
  agentSearch?: boolean;
}

/**
 * INDEXABLE_JOB_WHERE as a search filter (the same INDEXABLE_SEO_MODES). A job
 * indexed before the index had `seoMode` has none there: it was a native job,
 * which search engines index. Built when asked for, never at load.
 */
function indexableJobClause(): Record<string, unknown> {
  return {
    bool: {
      should: [
        { terms: { seoMode: [...INDEXABLE_SEO_MODES] } },
        { bool: { must_not: { exists: { field: 'seoMode' } } } },
      ],
      minimum_should_match: 1,
    },
  };
}

/**
 * Whether a jobs search is a person's search (see `track`): words typed, or a
 * list a visitor's browser asked for; not a page our server rendered.
 */
export function countsAsSearch(
  input: Pick<PublicJobSearchInput, 'track' | 'surface' | 'serverRender' | 'query'>
): boolean {
  if (input.track !== undefined) return input.track;
  if (input.surface) return false;
  return !input.serverRender || Boolean(input.query?.trim());
}

/** "Near me" without a radius chosen */
const NEAR_ME_RADIUS_KM = 25;

const GUEST_RESULT_CAP = 30;
const MAX_PAGE_SIZE = 30;
/** Feeds and sitemaps fetch up to this many per call. */
const MAX_SERVER_PAGE_SIZE = 100;
/** The agent search's one page: its AGENT_LIMIT_MAX (services/agent-search/query.ts, a test holds them) */
export const MAX_AGENT_PAGE_SIZE = 50;
/** OpenSearch's `max_result_window`: `from + size` beyond it needs a cursor. */
const RESULT_WINDOW = 10_000;

/**
 * Search public jobs. Always restricts to `publicSearchable: true` and
 * `status: OPEN` so guests never see closed/expired/private jobs.
 */
export async function searchPublicJobs(input: PublicJobSearchInput) {
  // Browsing pages through to the end for everyone; a guest's search by words keeps the wall
  const capExempt = guestCapExempt(input);
  const limit = Math.max(
    1,
    Math.min(
      input.limit ?? 20,
      input.serverRender
        ? MAX_SERVER_PAGE_SIZE
        : input.agentSearch
          ? MAX_AGENT_PAGE_SIZE
          : MAX_PAGE_SIZE
    )
  );
  const page = Math.max(input.page ?? 1, 1);
  // Guests can't page past the cap, so a cursor would only help them around it.
  const searchAfter = capExempt && input.cursor ? decodeSearchCursor(input.cursor) : undefined;
  const maxPage = Math.max(1, Math.floor(RESULT_WINDOW / limit));
  if (!searchAfter && page > maxPage) {
    // Beyond the result window page numbers can't be served; the cursor can.
    return {
      items: [],
      pagination: { page, limit, total: 0, maxPage, cursorRequired: true },
    };
  }

  // Compose filters for the existing ES search. `searchJobs` pages with
  // from/size; page/limit were passed alone until Oct 2026, so every page
  // returned page 1.
  const plan = await publicSearchPlan(input);
  const near =
    input.latitude !== undefined && input.longitude !== undefined
      ? {
          latitude: input.latitude,
          longitude: input.longitude,
          radiusKm: input.radiusKm ?? NEAR_ME_RADIUS_KM,
        }
      : null;
  const filters: Record<string, unknown> = {
    page,
    limit,
    from: searchAfter ? 0 : (page - 1) * limit,
    size: limit,
    // Nearest first needs a point; without one it is the usual order
    sortBy: input.sortBy === 'distance' && !near ? 'relevance' : (input.sortBy ?? 'relevance'),
    ...(searchAfter ? { searchAfter } : {}),
    ...plan.filters,
    // Within the radius of the visitor's point (searchJobs geo_distance)
    ...(near ?? {}),
  };

  const result = await searchService.searchJobs(input.query || '', filters, {
    scope: plan.scope,
    correct: input.correct,
    nameCompanies: input.nameCompanies,
    track: countsAsSearch(input),
  });
  const finished = await finishPublicSearch(result, input, { page, limit, capExempt, maxPage });
  const [wordsAlone, places] = await Promise.all([
    wordsAloneFor(input, result.total),
    plan.places
      ? placeSearchSummary(plan.places, result.total, {
          // A person's search only: never a server render, a feed or a count
          count:
            input.serverRender || input.surface || input.placeFilter
              ? undefined
              : (placeFilter) =>
                  countPublicJobsMatching({
                    ...input,
                    location: undefined,
                    place: undefined,
                    panIndia: undefined,
                    cursor: undefined,
                    placeFilter,
                    track: false,
                  }),
          panIndiaIncluded: input.panIndia === true,
          // The narrow chips: read from this search's own Location counts
          facets: result.facets as Record<string, unknown> | undefined,
        })
      : undefined,
  ]);
  return {
    ...finished,
    // What the location box's entries were read as, and the chips' counts
    ...(places ? { places } : {}),
    // What the words find with no filter, when the search found nothing
    ...(wordsAlone !== undefined ? { wordsAlone } : {}),
    // The Company filter's chip names the company, also on a link opened afresh
    ...(input.employer !== undefined ? { employer: await employerSummary(input.employer) } : {}),
  };
}

/** What narrows a search besides its words: a landing page's own filters, the sidebar's, a place. */
const NARROWING_INPUTS: ReadonlyArray<keyof PublicJobSearchInput> = [
  'curated',
  'role',
  'title',
  'skills',
  'designation',
  'cities',
  'location',
  'place',
  'company',
  'employer',
  'experienceMin',
  'experienceMax',
  'workMode',
  'jobType',
  'shiftType',
  'experienceLevel',
  'educationRequired',
  'companyType',
  'industry',
  'department',
  'category',
  'qualification',
  'salaryMin',
  'salaryMax',
  'postedAfter',
  'latitude',
  'longitude',
  'origin',
  'listedAfter',
  'easyApply',
  'benefits',
];

/**
 * For a search page's search with words that found nothing: how many jobs
 * the words find alone, with no filter (search insights tell "the words
 * found nothing" from "the filters left nothing"). 0 without filters, as
 * that is what was searched; undefined when there's nothing to say.
 */
async function wordsAloneFor(
  input: PublicJobSearchInput,
  found: number
): Promise<number | undefined> {
  const words = input.query?.trim();
  if (!input.correct || !words || found > 0) return undefined;
  const narrowed = NARROWING_INPUTS.some((key) => {
    const value = input[key];
    return value !== undefined && value !== null && value !== '' && value !== false;
  });
  if (!narrowed) return 0;
  return countPublicJobsMatching({ query: words }).catch((err) => {
    logger.debug(`Counting the words alone failed: ${(err as Error).message}`);
    return undefined;
  });
}

/**
 * How many jobs a search shows (the sitemap's thin-landing check, task
 * 1.20): the same filters as `searchPublicJobs`, counted without hits.
 */
export async function countPublicJobsMatching(input: PublicJobSearchInput): Promise<number> {
  const plan = await publicSearchPlan(input);
  const result = await searchService.searchJobs(input.query || '', plan.filters, {
    countOnly: true,
    scope: plan.scope,
  });
  return result.total;
}

/**
 * The ids of the jobs a search shows, or null when there are more than one
 * request returns (10,000). The landing catalogue's estimates.
 */
export async function landingFacetsFor(
  input: PublicJobSearchInput,
  spec: LandingFacetsSpec
): Promise<LandingFacets> {
  const plan = await publicSearchPlan(input);
  const result = (await searchService.searchJobs(input.query || '', plan.filters, {
    facets: spec,
    scope: plan.scope,
  })) as { landingFacets?: LandingFacets };
  return result.landingFacets ?? { total: 0, places: {}, years: {}, companies: {} };
}

const COMPANY_ID_TTL_MS = 10 * 60_000;
const companyIds = new Map<string, { at: number; id: string | null }>();

export interface EmployerSummary {
  id: string;
  name: string;
  logo: string | null;
}

const employers = new Map<string, { at: number; summary: EmployerSummary | null }>();

/**
 * The company a Company filter names, for its chip (kept for 10 minutes), or
 * null when there's no such company. Its name and logo are what its job cards
 * already show, so a company that hides its page is named too; it has no link.
 */
export async function employerSummary(id: string): Promise<EmployerSummary | null> {
  if (!isCompanyId(id)) return null;
  const key = normaliseCompanyId(id);
  const held = employers.get(key);
  if (held && Date.now() - held.at < COMPANY_ID_TTL_MS) return held.summary;
  const row = await prisma.companyProfile.findUnique({
    where: { id: key },
    select: { id: true, companyName: true, logo: true },
  });
  const summary = row?.companyName
    ? { id: row.id, name: row.companyName, logo: row.logo ?? null }
    : null;
  if (employers.size > 5_000) employers.clear();
  employers.set(key, { at: Date.now(), summary });
  return summary;
}

/**
 * Companies hiring on the job search, for its Company filter: those whose
 * public jobs match the words typed (two letters or more), else those with the
 * most jobs. The same jobs `/jobs` shows, so picking one never shows nothing.
 */
export async function jobSearchCompanies(q: string, limit = 8): Promise<JobSearchCompany[]> {
  const name = q.trim().slice(0, 100);
  const plan = await publicSearchPlan({});
  const result = await searchService.searchJobs(
    '',
    { ...plan.filters, ...(name.length >= 2 ? { companyNameMatch: name } : {}) },
    { scope: plan.scope, companies: { size: Math.min(Math.max(limit, 1), 20) } }
  );
  return result.companies ?? [];
}

/** A listed company's id by its page's slug (kept for 10 minutes), or null. */
async function listedCompanyId(slug: string): Promise<string | null> {
  const key = slug.trim().toLowerCase();
  const held = companyIds.get(key);
  if (held && Date.now() - held.at < COMPANY_ID_TTL_MS) return held.id;
  const row = LISTING_SLUG.test(key)
    ? await prisma.companyProfile.findFirst({
        where: { ...LISTED_COMPANY_WHERE, slug: key },
        select: { id: true },
      })
    : null;
  if (companyIds.size > 5_000) companyIds.clear();
  companyIds.set(key, { at: Date.now(), id: row?.id ?? null });
  return row?.id ?? null;
}

const LISTING_SLUG = /^[a-z0-9-]{1,120}$/;

/** A curated job page's search, or null when it shows nothing. */
async function curatedJobSearch(slug: string): Promise<JobPresetSearch | null> {
  if (!LISTING_SLUG.test(slug)) return null;
  const row = await getBySlug(slug);
  if (!row?.isPublic || isCompanyListing(row.type)) return null;
  return jobSearchFromPreset(row.filterPreset);
}

/** A role from a landing URL: a curated page by that name, else its words in the job's title. */
async function roleJobSearch(role: string): Promise<JobPresetSearch | null> {
  const slug = role.trim().toLowerCase();
  if (LISTING_SLUG.test(slug)) {
    for (const candidate of [`${slug}-jobs`, slug]) {
      const row = await getBySlug(candidate);
      if (row?.isPublic && !isCompanyListing(row.type)) {
        return jobSearchFromPreset(row.filterPreset);
      }
    }
  }
  const clause = titleClause(slug);
  return clause ? { params: {}, filters: {}, clauses: [clause], mustNot: [] } : null;
}

/** Regions that are several cities; each is one of the names jobs are filed under. */
const REGION_CITIES: Record<string, string> = {
  'delhi ncr': 'Delhi,Gurugram,Gurgaon,Noida,Faridabad,Ghaziabad',
  ncr: 'Delhi,Gurugram,Gurgaon,Noida,Faridabad,Ghaziabad',
};

/** A region's cities as the job index files them, "Delhi NCR" itself among them. */
function regionPlaces(region: string, name: string): string[] {
  const cities = region
    .split(',')
    .map((city) => resolveIndiaPlace(city)?.city ?? city)
    .concat(resolveIndiaPlace(name)?.city ?? []);
  return [...new Set(cities)];
}

/** The regions a landing page can be about ("Delhi NCR": /jobs/in/delhi-ncr). */
export const LANDING_REGIONS: ReadonlyArray<{ slug: string; label: string; cities: string[] }> = [
  {
    slug: 'delhi-ncr',
    label: 'Delhi NCR',
    cities: regionPlaces(REGION_CITIES['delhi ncr'], 'Delhi NCR'),
  },
];

/**
 * A location as the index files it: a region's cities, or a city's current name
 * as well as the one typed. External jobs say "Bengaluru" and "Gurugram" while
 * people (and employers on Hire Adda) still write "Bangalore" and "Gurgaon".
 */
export function locationFilters(
  location: string,
  placesIndexed: boolean
): {
  location?: string;
  cities?: string;
  placeCity?: string;
  placeCityAny?: string[];
  placeState?: string;
  placeDistrict?: string;
} {
  const typed = location.trim();
  const key = typed.toLowerCase().replace(/[-\s]+/g, ' ');
  const region = REGION_CITIES[key];
  if (region) {
    return placesIndexed ? { placeCityAny: regionPlaces(region, typed) } : { cities: region };
  }
  // A plain name only: "Noida, Uttar Pradesh" from the suggestions already matches as written.
  if (!/^[a-z .]+$/.test(key)) return { location };
  // A place the index files: every job naming it, or a place in it, wherever
  // the job puts the name ("Chakan", "Pune, MH", its other locations). Until
  // a rebuild adds those fields, a city matches its name in the location text.
  const place = placeLevelOf(typed);
  if (place.level === 'district') return { placeDistrict: districtKey(place.district) };
  if (place.level === 'state') return { placeState: place.state };
  if (place.level === 'city' && placesIndexed) return { placeCity: place.city };
  const city = resolveIndiaPlace(typed)?.city;
  return city && city.toLowerCase() !== key ? { cities: `${city},${typed}` } : { location };
}

/**
 * Which jobs suit an experience in years. A job with no upper limit stays open
 * to anyone past its minimum. "5+" (no maximum asked) means the job's own range
 * reaches 5 years or more, so each landing page holds different jobs. Jobs whose
 * source states no experience match no value (stored as 0).
 */
/**
 * The filter a landing page's "N years" adds (as `publicSearchPlan` does for
 * experienceMin N, and a maximum of 1 for a fresher's 0): for counting levels
 * of experience in one search (the landing catalogue's facets).
 */
export function experienceFilter(years: number): Record<string, unknown> {
  return {
    bool: {
      filter: experienceClauses(years, years === 0 ? 1 : undefined),
      must_not: [{ term: { experienceKnown: false } }],
    },
  };
}

function experienceClauses(min?: number, max?: number): Array<Record<string, unknown>> {
  if (min == null && max == null) return [];
  if (min == null) return [{ range: { experienceMin: { lte: max } } }];
  const noUpperLimit = { bool: { must_not: [{ exists: { field: 'experienceMax' } }] } };
  const reachesMin = { range: { experienceMax: { gte: min } } };
  if (max == null) {
    return [
      {
        bool: {
          should: [{ range: { experienceMin: { gte: min } } }, reachesMin],
          minimum_should_match: 1,
        },
      },
    ];
  }
  return [
    { range: { experienceMin: { lte: max } } },
    { bool: { should: [reachesMin, noUpperLimit], minimum_should_match: 1 } },
  ];
}

const definedFields = <T extends object>(value: T): Partial<T> =>
  Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;

/**
 * A public search: what the visitor asked for over any landing page's saved
 * filter, and only public, open jobs.
 */
async function publicSearchPlan(input: PublicJobSearchInput): Promise<{
  filters: Record<string, unknown>;
  scope?: SearchScope;
  /** What the location box's entries were read as (services/places) */
  places?: PlacesAsked;
}> {
  const filters: Record<string, unknown> = {};
  const clauses: Array<Record<string, unknown>> = [];
  const mustNot: Array<Record<string, unknown>> = [];
  const nothing = { filters, scope: { none: true } };

  let asked: PublicJobSearchInput = input;
  const landing =
    input.curated !== undefined
      ? await curatedJobSearch(input.curated)
      : input.role !== undefined
        ? await roleJobSearch(input.role)
        : undefined;
  if (landing === null) return nothing;
  if (landing) {
    // These three are how pages used to filter: an old link can still carry them in its address.
    const {
      category: _category,
      department: _department,
      qualification: _qualification,
      ...own
    } = input;
    asked = { ...landing.params, ...definedFields(own) };
    Object.assign(filters, landing.filters);
    clauses.push(...landing.clauses);
    mustNot.push(...landing.mustNot);
    if (landing.companyOpenJobsAtLeast) {
      const ids = await companyIdsWithOpenJobs(landing.companyOpenJobsAtLeast);
      if (ids.length === 0) return nothing;
      // The field has no mapping of its own: a text field, whose exact value is under .keyword.
      clauses.push({ terms: { 'companyId.keyword': ids } });
    }
    if (landing.params.sortBy && !input.sortBy) filters.sortBy = landing.params.sortBy;
  }
  if (input.title) {
    const clause = titleClause(input.title);
    if (!clause) return nothing;
    clauses.push(clause);
  }
  if (input.indexableOnly) clauses.push(indexableJobClause());
  // A company page's jobs: never a confidential posting's (the index files those under no company).
  if (input.company !== undefined) {
    const companyId = await listedCompanyId(input.company);
    if (!companyId) return nothing;
    filters.companyId = companyId;
  }
  // The Company filter: one company's jobs, by id (on a company's own page, that company)
  if (input.employer !== undefined) {
    if (!isCompanyId(input.employer)) return nothing;
    const employer = normaliseCompanyId(input.employer);
    if (filters.companyId !== undefined && filters.companyId !== employer) return nothing;
    filters.companyId = employer;
  }

  // Operator-aware skills parsing — `,` AND (default), `|` OR, `!` NOT.
  if (asked.skills) {
    if (hasOperatorChars(asked.skills)) {
      filters.skillsBool = parseMultiValue(asked.skills);
    } else {
      filters.skills = asked.skills;
    }
  }
  if (asked.designation) filters.designation = asked.designation;
  if (asked.cities) filters.cities = asked.cities;
  let places: PlacesAsked | undefined;
  if (input.placeFilter) {
    filters.places = input.placeFilter;
  } else if (asked.place || (asked.location && !asked.cities)) {
    // The place search: every entry of the location box, picked or typed
    const placed = await jobPlaceFilter(
      { location: asked.location, place: asked.place, panIndia: asked.panIndia },
      { correct: input.correct }
    );
    if (placed.filter) filters.places = placed.filter;
    if (placed.resolution) {
      places = {
        resolution: placed.resolution,
        idsIndexed: placed.idsIndexed,
        hybrid: placed.resolution.hybrid,
      };
    }
  } else if (asked.location) {
    // Beside the old multi-city filter, a place's words as before
    filters.location = asked.location;
  }
  const experience = experienceClauses(asked.experienceMin, asked.experienceMax);
  if (experience.length > 0) {
    clauses.push(...experience);
    mustNot.push({ term: { experienceKnown: false } });
  }
  if (asked.workMode) filters.workMode = asked.workMode;
  if (asked.jobType) filters.type = asked.jobType;
  if (asked.shiftType) filters.shiftType = asked.shiftType;
  if (asked.experienceLevel) filters.experienceLevel = asked.experienceLevel;
  if (asked.companyType) filters.companyType = asked.companyType;
  if (asked.industry) filters.industry = asked.industry;
  if (asked.department) filters.department = asked.department;
  if (asked.category) filters.roleCategory = asked.category;
  const education = asked.educationRequired ?? asked.qualification;
  if (education) filters.educationRequired = education;
  if (asked.salaryMin != null) filters.salaryMin = asked.salaryMin;
  if (asked.salaryMax != null) filters.salaryMax = asked.salaryMax;
  if (asked.postedAfter) filters.postedAfter = asked.postedAfter;
  if (asked.surface) filters.surface = asked.surface;
  if (asked.listedAfter) filters.listedAfter = asked.listedAfter;
  if (asked.easyApply) filters.easyApply = true;
  if (asked.benefits?.length) filters.benefits = asked.benefits;
  if (asked.origin) filters.origin = asked.origin;
  // Public-only filter — excludes private/confidential jobs from the board.
  filters.publicSearchable = true;
  filters.status = 'OPEN';
  return {
    filters,
    scope: clauses.length > 0 || mustNot.length > 0 ? { clauses, mustNot } : undefined,
    ...(places ? { places } : {}),
  };
}

/** A search's location box as read (publicSearchPlan) */
export interface PlacesAsked {
  resolution: PlaceResolution;
  /** The jobs index files place ids yet (else picked places search by name) */
  idsIndexed: boolean;
  hybrid: boolean;
}

/** A place picked before the jobs index has place ids: its name, as the old filter reads it */
function legacyPlaceName(place: Place): string {
  return (placeById(filterIdOf(place)) ?? place).name;
}

/**
 * The place search's filter on the jobs index (services/places): any of the
 * places asked for, each as every job filed under it, and each typed entry's
 * old match (locationFilters) beside it, so a search never finds less than it
 * did. Null when the box asked for nothing. The signed-in search uses it too.
 */
export async function jobPlaceFilter(
  req: { location?: string | null; place?: string | null; panIndia?: boolean },
  opts: { correct?: boolean } = {}
): Promise<{
  filter: PlaceSearchFilter | null;
  resolution: PlaceResolution | null;
  idsIndexed: boolean;
}> {
  if (!req.location?.trim() && !req.place?.trim()) {
    return { filter: null, resolution: null, idsIndexed: false };
  }
  const [placesIndexed, idsIndexed] = await Promise.all([
    searchService.jobPlacesIndexed(),
    searchService.placeIdsIndexed('jobs'),
    // Staff's merges in the Places list: other names for places
    placeListDecisions(),
  ]);
  const resolution = resolvePlaceRequest(
    { location: req.location, place: req.place },
    { correct: opts.correct }
  );
  const should: Array<Record<string, unknown>> = [];
  const legacy: Array<Record<string, unknown>> = [];
  if (idsIndexed) {
    should.push(...placeShould('jobs', resolution, { panIndia: req.panIndia }));
  } else {
    for (const { place, picked } of resolution.places) {
      if (picked) legacy.push(locationFilters(legacyPlaceName(place), placesIndexed));
    }
  }
  for (const text of resolution.typed) legacy.push(locationFilters(text, placesIndexed));
  const and = resolution.hybrid ? [HYBRID_JOBS] : [];
  const filter: PlaceSearchFilter = { should, legacy, and };
  const empty = should.length === 0 && legacy.length === 0 && and.length === 0;
  return { filter: empty ? null : filter, resolution, idsIndexed };
}

/** A search with fewer jobs than this offers the wider place's ("Only 3 in Wakad · 2,100 in Pune") */
const WIDEN_BELOW = 10;

export type { PlaceSearchSummary };

/**
 * The location box's entries as read, for the results' header and chips:
 * how many pan-India jobs a narrower search could also show, and the wider
 * place when this one finds few, counted by `count` (the same search with
 * another place filter; none, no counts). The signed-in search uses it too.
 */
export async function placeSearchSummary(
  asked: PlacesAsked,
  total: number,
  opts: {
    count?: (filter: PlaceSearchFilter) => Promise<number>;
    panIndiaIncluded?: boolean;
    /** The search's facets: the places inside its one place (the narrow chips) */
    facets?: Record<string, unknown>;
  }
): Promise<PlaceSearchSummary> {
  const { resolution } = asked;
  const summary = placeSummaryOf(resolution);
  const narrow = asked.idsIndexed ? narrowerPlaces(resolution, opts.facets) : undefined;
  if (narrow) summary.narrow = narrow;
  const count = opts.count;
  if (!asked.idsIndexed || !count) return summary;
  const and = asked.hybrid ? [HYBRID_JOBS] : [];
  const countWith = (should: Array<Record<string, unknown>>) => count({ should, and });
  const counts: Array<Promise<void>> = [];
  if (panIndiaApplies(resolution)) {
    counts.push(
      (async () => {
        const n = await countWith([PAN_INDIA_JOBS]);
        summary.panIndia = { count: n, included: opts.panIndiaIncluded === true };
      })()
    );
  }
  const only = resolution.places.length === 1 ? resolution.places[0].place : null;
  const base = only ? (placeById(filterIdOf(only)) ?? only) : null;
  const wider = base && base.country === 'IN' && base.id !== INDIA_ID ? widerPlace(base) : null;
  if (wider && total < WIDEN_BELOW) {
    counts.push(
      (async () => {
        const n = await countWith([placeClause('jobs', wider)]);
        if (n > total) {
          summary.widen = {
            id: wider.id,
            name: wider.name,
            label: wider.label,
            level: wider.level,
            count: n,
          };
        }
      })()
    );
  }
  const settled = await Promise.allSettled(counts);
  for (const r of settled) {
    if (r.status === 'rejected') {
      logger.debug(`Place search summary count failed: ${(r.reason as Error)?.message}`);
    }
  }
  return summary;
}

/** Sanitise a public search's hits, attach ratings and apply the guest cap. */
async function finishPublicSearch(
  result: Awaited<ReturnType<typeof searchService.searchJobs>>,
  input: PublicJobSearchInput,
  {
    page,
    limit,
    capExempt,
    maxPage,
  }: { page: number; limit: number; capExempt: boolean; maxPage: number }
) {
  // Sanitise + apply guest cap.
  const sanitisedItems = (result.hits as any[]).map((j) =>
    sanitiseJobForPublic(j, { authenticated: input.authenticated })
  );

  // Attach averageRating + totalReviews per job's company so the cards
  // can render the rating badge inline.
  await Promise.all([
    attachCompanyRatings(sanitisedItems),
    attachCompanyVisibility(sanitisedItems),
  ]);

  const capped = applyGuestResultCap(
    sanitisedItems,
    {
      page,
      limit,
      total: result.total,
    },
    {
      authenticated: capExempt,
      guestResultCap: GUEST_RESULT_CAP,
    }
  );
  return {
    ...capped,
    pagination: {
      ...capped.pagination,
      maxPage,
      // Only for those who may page on; null on the last page.
      ...(capExempt
        ? { nextCursor: (result as { nextCursor?: string | null }).nextCursor ?? null }
        : {}),
    },
    // Titles that stand out among the matches ("related searches")
    ...(result.relatedSearches?.length ? { related: result.relatedSearches } : {}),
    // The words found nothing as typed: what was searched instead
    ...(result.correctedQuery || result.relaxed
      ? {
          search: {
            correctedQuery: result.correctedQuery,
            originalQuery: result.originalQuery,
            relaxed: result.relaxed === true,
          },
        }
      : {}),
    // The listed company the words name, with its open jobs ("… has no open jobs right now")
    ...(result.namedCompany ? { namedCompany: result.namedCompany } : {}),
  };
}

/**
 * Hydrates `company.averageRating` + `company.totalReviews` on a list
 * of job rows. Bulk one-shot fetch — no N+1.
 */
async function attachCompanyRatings(rows: Array<{ company?: { id?: string } }>): Promise<void> {
  const ids: string[] = [];
  for (const r of rows) {
    const id = r.company?.id;
    if (id && !ids.includes(id)) ids.push(id);
  }
  if (ids.length === 0) return;
  const { getAggregatesForCompanyIds } = await import('./review-aggregate.service');
  const aggMap = await getAggregatesForCompanyIds(ids);
  for (const r of rows) {
    if (!r.company || !r.company.id) continue;
    const agg = aggMap.get(r.company.id);
    (r.company as Record<string, unknown>).averageRating = agg?.averageRating ?? 0;
    (r.company as Record<string, unknown>).totalReviews = agg?.totalReviews ?? 0;
  }
}

/**
 * Whether each result's company has a public page (5 Dec 2026): its owner can
 * hide it (Settings → Privacy), and its jobs stay listed. Job cards link the
 * company name to its page only when `publicSearchable` is true. Left unset
 * when it can't be read: the card then shows the name without a link.
 */
async function attachCompanyVisibility(
  rows: Array<{ company?: { id?: string } | null }>
): Promise<void> {
  const ids = [...new Set(rows.map((r) => r.company?.id).filter((id): id is string => !!id))];
  if (ids.length === 0) return;
  try {
    const shown = await prisma.companyProfile.findMany({
      where: { id: { in: ids }, publicSearchable: true },
      select: { id: true },
    });
    const visible = new Set(shown.map((c) => c.id));
    for (const r of rows) {
      if (r.company?.id) {
        (r.company as Record<string, unknown>).publicSearchable = visible.has(r.company.id);
      }
    }
  } catch (err) {
    logger.debug('public-jobs: company visibility unread', err);
  }
}

/**
 * Fetch a single public job by slug. Strips contact + internal fields.
 *   - 404 when no matching job, expired, or `publicSearchable: false`.
 *   - Includes hiring company's public summary in `company`.
 *   - Includes top 3 related jobs from the same company / role category.
 */
export async function getPublicJobBySlug(slug: string, authenticated = false) {
  const job = await prisma.jobPost.findFirst({
    where: {
      slug,
      publicSearchable: true,
      // A soft-hidden external job (its source went quiet, or reports hid it)
      // keeps its page, with a notice, while it is out of search (master §6.4).
      OR: [{ status: 'OPEN' }, { status: 'PAUSED', origin: 'EXTERNAL' }],
    },
    include: {
      ...EXTERNAL_JOB_INCLUDE,
      company: {
        select: {
          id: true,
          slug: true,
          companyName: true,
          claimStatus: true,
          origin: true,
          tagline: true,
          logo: true,
          industry: true,
          companySize: true,
          city: true,
          state: true,
          headquarters: true,
          isVerified: true,
          companyType: true,
          website: true,
          // false: the company's page is hidden (its owner's choice, or a
          // review), so the job page names the company without linking it
          publicSearchable: true,
          // Read for the hiring team and Call-HR flag; the sanitiser strips them.
          ...RECRUITER_COMPANY_SELECT,
          // What it offers: read for companyBenefitItems, then taken off
          ...COMPANY_OFFER_SELECT,
        },
      },
      screeningQuestions: {
        where: ASKED_NOW,
        select: {
          id: true,
          question: true,
          questionType: true,
          isRequired: true,
          options: true,
          displayOrder: true,
        },
        orderBy: { displayOrder: 'asc' },
      },
    },
  });
  if (!job) throw new NotFoundError('Job not found or no longer accepting applications');

  // An external job: its attribution and the apply route through /go/job
  // (the raw apply link stays server-side: aggregator links are paid clicks).
  const { source: _source, externalLink: _externalLink, ...jobRow } = job;
  const external = externalJobBlock(job);
  if (external) delete (jobRow as Record<string, unknown>).externalApplyUrl;

  // Related jobs (up to 3): OpenSearch's more-like-this, native employers
  // first (master §8 row 26); when search is off, the same role category or
  // city from the database, native first. Best-effort; failures don't break
  // the response. They render as job cards, so they carry what a card shows
  // (experience, posted date, salary, an external job's source chip).
  let related: Array<Record<string, unknown>> = [];
  try {
    const relatedSelect = {
      id: true,
      slug: true,
      title: true,
      location: true,
      workMode: true,
      type: true,
      experienceMin: true,
      experienceMax: true,
      salaryMin: true,
      salaryMax: true,
      salaryDisclosed: true,
      salaryNegotiable: true,
      salaryType: true,
      currency: true,
      urgencyLevel: true,
      isFeatured: true,
      applyMethod: true,
      // Read for an external job's attribution ("Apply on acme.com"); never sent.
      externalApplyUrl: true,
      publishedAt: true,
      createdAt: true,
      origin: true,
      seoMode: true,
      status: true,
      sourcePostedAt: true,
      experienceKnown: true,
      jobTypeKnown: true,
      isConfidential: true, // lets sanitiseJobForPublic mask the employer
      // The card's snippet and up to 3 of what the job offers (28 Nov 2026)
      summary: true,
      benefitItems: true,
      jobPerks: true,
      accommodationProvided: true,
      relocationAssistance: true,
      ...EXTERNAL_JOB_INCLUDE,
      company: {
        select: {
          id: true,
          slug: true,
          companyName: true,
          logo: true,
          isVerified: true,
          claimStatus: true,
        },
      },
    } as const;
    // External jobs only where their source allows "related".
    const onRelated = await jobSurfaceWhere('related');
    const ids = await searchService.relatedJobIds({
      id: job.id,
      title: job.title,
      skillsRequired: job.skillsRequired,
      roleCategory: job.roleCategory,
      location: job.location,
    });
    const rows = ids?.length
      ? (
          await prisma.jobPost.findMany({
            where: {
              id: { in: ids },
              publicSearchable: true,
              status: 'OPEN',
              AND: [onRelated],
            },
            select: relatedSelect,
          })
        ).sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
      : await prisma.jobPost.findMany({
          where: {
            publicSearchable: true,
            status: 'OPEN',
            id: { not: job.id },
            OR: [
              job.roleCategory ? { roleCategory: job.roleCategory } : {},
              { location: job.location },
            ],
            AND: [onRelated],
          },
          select: relatedSelect,
          orderBy: [{ origin: 'asc' }, { publishedAt: 'desc' }],
          take: 3,
        });
    related = rows.map((row) => {
      const block = externalJobBlock(row);
      const {
        source: _source,
        externalLink: _externalLink,
        externalApplyUrl: _externalApplyUrl,
        seoMode: _seoMode,
        status: _status,
        ...card
      } = row;
      return {
        ...card,
        sourceLabel: block?.attribution?.cardLabel ?? null,
        postedAt: block?.postedAt ?? card.publishedAt ?? card.createdAt,
      };
    });
  } catch (err) {
    logger.warn('public-jobs.related fetch failed', err);
  }

  // How many have applied, as a band ("20+"), never the exact number; none
  // for an external job (people apply on the employer's site)
  const applicantsBand = external
    ? null
    : applicantBand(
        await prisma.jobApplication.count({ where: { jobId: job.id, ...COUNTED_APPLICATION } })
      );

  const sanitisedJob = sanitiseJobForPublic(
    withCompanyOffer({
      ...jobRow,
      applicantsBand,
      // An external job shows its attribution, not a hiring team.
      hiringTeam: external ? null : hiringTeamFor(job),
      directHrContact: external ? false : directHrContactAvailable(job),
      external,
      // The state for the JobPosting address (the job keeps only its city).
      region: resolveIndiaPlace(job.location)?.state ?? null,
      // Every city it names, a JobPosting address apiece.
      places: jobPlacesOf(job.location, job.additionalLocations),
    }),
    { authenticated }
  );
  const sanitisedRelated = related.map((r) => sanitiseJobForPublic(r, { authenticated }));
  await Promise.all([
    attachCompanyRatings([sanitisedJob, ...sanitisedRelated]),
    attachCompanyVisibility(sanitisedRelated),
  ]);

  return {
    job: sanitisedJob,
    related: sanitisedRelated,
    landings: await jobLandingsOf(job),
  };
}

/**
 * The landing pages a job is on (5 Dec 2026): its city's, its role's there
 * and across India, its company's job pages, for its page's breadcrumbs and
 * links (landing-catalogue.service jobPageLandings). None for a confidential
 * job's company; none at all when the catalogue can't be read.
 */
async function jobLandingsOf(
  job: Omit<JobCuratedFacts, 'companyIsVerified' | 'companyType' | 'postedAt'> & {
    location: string | null;
    additionalLocations: string[];
    isConfidential: boolean | null;
    role?: string | null;
    sourcePostedAt?: Date | null;
    publishedAt?: Date | null;
    createdAt?: Date | null;
    company: {
      slug: string | null;
      publicSearchable: boolean | null;
      isVerified?: boolean | null;
      companyType?: string | null;
    } | null;
  }
): Promise<PublicJobLandings> {
  try {
    // Imported here: the catalogue imports this module
    const [{ jobPageLandings }, { curatedPagesOfJob }] = await Promise.all([
      import('./landing-catalogue.service'),
      import('./job-curated-pages'),
    ]);
    // The curated pages that list it (5 Dec 2026): its category, department, type…
    const curated = await curatedPagesOfJob(
      {
        ...job,
        postedAt: job.sourcePostedAt ?? job.publishedAt ?? job.createdAt ?? null,
        companyIsVerified: job.company?.isVerified ?? null,
        companyType: job.company?.companyType ?? null,
      },
      {
        count: (slug) => countPublicJobsMatching({ curated: slug, surface: 'landingCounts' }),
        everyJob: () => countPublicJobsMatching({ surface: 'landingCounts' }),
      }
    );
    const landings = await jobPageLandings({
      title: job.title,
      places: jobPlaceFields(job.location, job.additionalLocations),
      home: jobPlaceFields(job.location, []),
      company:
        job.isConfidential || job.company?.publicSearchable === false
          ? null
          : (job.company?.slug ?? null),
      curatedRoles: curated.map((page) => page.role).filter((role): role is string => !!role),
      roleText: job.role ?? null,
    });
    const about = (fact: 'functionalArea' | 'department') =>
      curated.find((page) => page.about === fact)?.path;
    const factPages = {
      functionalArea: about('functionalArea'),
      department: about('department'),
      role: landings.rolePage?.path,
    };
    return {
      ...landings,
      curated: curated.map(({ path, label }) => ({ path, label })),
      factPages: Object.fromEntries(
        Object.entries(factPages).filter(([, href]) => Boolean(href))
      ) as PublicJobLandings['factPages'],
    };
  } catch (err) {
    logger.warn('public-jobs.landings failed', err);
    return NO_LANDINGS;
  }
}

/**
 * A job page that has ended (closed or expired): what its 404 needs to show
 * similar open jobs. Nothing for a job that never had a public page.
 */
export async function getEndedJobSummary(slug: string) {
  const job = await prisma.jobPost.findFirst({
    where: { slug, publicSearchable: true, status: { in: ['CLOSED', 'EXPIRED'] } },
    select: {
      title: true,
      location: true,
      isConfidential: true,
      company: { select: { companyName: true } },
    },
  });
  if (!job) throw new NotFoundError('Job not found');
  return {
    title: job.title,
    location: job.location,
    companyName: job.isConfidential ? null : (job.company?.companyName ?? null),
  };
}

/** Jobs with a public page: open ones, and soft-hidden external ones. */
const SITEMAP_JOB_WHERE = {
  publicSearchable: true,
  slug: { not: null },
  OR: [{ status: 'OPEN' as const }, { status: 'PAUSED' as const, origin: 'EXTERNAL' as const }],
};

/**
 * A page of the jobs sitemap's feed. `updatedAt` lets the sitemap honour each
 * job's freshness, and `logo` is its image entry.
 */
export async function listPublicJobsForSitemap({
  offset,
  limit,
}: {
  offset: number;
  limit: number;
}) {
  const rows = await prisma.jobPost.findMany({
    // Only jobs search engines may index: an external job that failed the
    // quality gate, or waits for a place in the day's quota, stays out (task
    // 1.20). A soft-hidden one keeps its entry: its page stays up and it is
    // usually back within hours.
    where: { ...SITEMAP_JOB_WHERE, ...INDEXABLE_JOB_WHERE },
    select: {
      slug: true,
      updatedAt: true,
      isConfidential: true,
      company: { select: { logo: true } },
    },
    orderBy: { id: 'asc' },
    skip: offset,
    take: limit,
  });
  // A confidential posting's logo would name the employer it hides.
  return rows.map(({ slug, updatedAt, isConfidential, company }) => ({
    slug,
    updatedAt,
    logo: isConfidential ? null : (company?.logo ?? null),
  }));
}

/**
 * A page of one sitemap file's jobs, the file a fixed range of job ids
 * (utils/sitemap-buckets.ts, 6 Nov 2026): the jobs as the feed above lists
 * them, by id, after `after`. `cursor` is the last id when the page is full,
 * for the next page; null when none follow.
 */
export async function listPublicJobsInSitemapBucket({
  range,
  after,
  limit,
}: {
  range: { gte?: string; lt?: string };
  after: string | null;
  limit: number;
}) {
  const rows = await prisma.jobPost.findMany({
    where: {
      AND: [
        { ...SITEMAP_JOB_WHERE, ...INDEXABLE_JOB_WHERE },
        { id: { ...range, ...(after ? { gt: after } : {}) } },
      ],
    },
    select: {
      id: true,
      slug: true,
      updatedAt: true,
      isConfidential: true,
      company: { select: { logo: true } },
    },
    orderBy: { id: 'asc' },
    take: limit,
  });
  return {
    items: rows.map(({ slug, updatedAt, isConfidential, company }) => ({
      slug,
      updatedAt,
      logo: isConfidential ? null : (company?.logo ?? null),
    })),
    cursor: rows.length === limit ? rows[rows.length - 1].id : null,
  };
}

/**
 * Count total public jobs — used by sitemap shard planner to determine
 * how many shards to allocate.
 */
export async function countPublicJobs(): Promise<number> {
  return prisma.jobPost.count({
    where: { ...SITEMAP_JOB_WHERE, ...INDEXABLE_JOB_WHERE },
  });
}
