/**
 * Search insights (/super-admin/search-insights): the shapes the backend
 * answers with (backend/src/services/search-events.service.ts and
 * search.service engineInsights).
 */

/** Where a search was made */
export type SearchSurfaceKey = 'JOBS' | 'CANDIDATE_JOBS' | 'CANDIDATES' | 'COMPANIES';

export interface SearchInsightsQuery {
  from?: string;
  to?: string;
  surface?: 'ALL' | SearchSurfaceKey;
  limit?: number;
}

export interface SearchInsightsSummary {
  from: string;
  to: string;
  searches: number;
  searchers: number;
  clicks: number;
  clickedSearches: number;
  clickRate: number | null;
  zeroResultSearches: number;
  zeroResultRate: number | null;
  /** Searches with words typed, and those that found nothing (absent from an older API) */
  wordSearches?: number;
  wordSearchesNothing?: number;
  wordNothingRate?: number | null;
  /** Results pages browsed without words, and those that showed nothing */
  browsedPages?: number;
  browsedPagesNothing?: number;
  browsedNothingRate?: number | null;
  /** Searches by visitors who can't be counted as people (declined analytics, or no session) */
  unidentifiedSearches?: number;
  correctedSearches: number;
  relaxedSearches: number;
  personalizedSearches: number;
  personalizedClickRate: number | null;
  otherClickRate: number | null;
  avgClickPosition: number | null;
  conversions: { opened: number; converted: number; rate: number | null } | null;
  bySurface: Array<{
    surface: SearchSurfaceKey;
    searches: number;
    clickRate: number | null;
    zeroResultRate: number | null;
    wordSearches?: number;
    wordNothingRate?: number | null;
    browsedNothingRate?: number | null;
  }>;
  byDay: Array<{
    day: string;
    searches: number;
    clicked: number;
    zeroResults: number;
    wordSearches?: number;
  }>;
  positions: Array<{ position: string; clicks: number }>;
}

export interface TopQuery {
  query: string;
  searches: number;
  people: number;
  avgResults: number | null;
  clickRate: number | null;
  zeroResultRate: number | null;
  converted: number;
  lastSeen: string;
}

export interface TrendingQuery {
  query: string;
  recent: number;
  previous: number;
  growth: number | null;
}

/**
 * The filters a row of searches ran with besides its words and place (a
 * landing page's company and role, experience, job type…), and the names
 * of the companies they name.
 */
export interface SearchFiltersShown {
  /** The same for every search of the row; {} for none; null when not recorded or different */
  filters: Record<string, string> | null;
  /** How many different sets the row's searches had (0: not recorded, before 12 Nov 2026) */
  filterSets: number;
  /** `company` (a page's slug) and `employer` (the Company filter's id), as names */
  filterNames: Record<string, string>;
}

export interface NotFoundQuery extends SearchFiltersShown {
  query: string;
  location: string | null;
  searches: number;
  people: number;
  nothing: number;
  corrected: number;
  relaxed: number;
  usualCorrection: string | null;
  lastSeen: string;
}

/** A results page opened without words that showed nothing. */
export interface EmptyPageVisit extends SearchFiltersShown {
  surface: SearchSurfaceKey;
  /** Its path ("/companies/capgemini/jobs/work-from-home-jobs"); null before 12 Nov 2026 */
  path: string | null;
  location: string | null;
  visits: number;
  people: number;
  lastSeen: string;
}

/** Words that find something, but nothing with the filters they were searched with. */
export interface FiltersLeftNothingQuery extends SearchFiltersShown {
  query: string;
  location: string | null;
  searches: number;
  people: number;
  /** What the words find alone, with no filter */
  wordsAlone: number;
  lastSeen: string;
}

export interface UnopenedQuery {
  query: string;
  searches: number;
  unopened: number;
  avgResults: number | null;
}

export interface Reformulation {
  query: string;
  /** What the same person searched next, opening nothing first */
  instead: string;
  times: number;
}

export interface OpenedResult {
  surface: SearchSurfaceKey;
  id: string;
  label: string;
  detail: string | null;
  href: string | null;
  clicks: number;
  people: number;
  avgPosition: number | null;
  converted: number | null;
}

export interface SearchInsightsLists {
  top: TopQuery[];
  trending: TrendingQuery[];
  notFound: NotFoundQuery[];
  /** Absent from an API older than 12 Nov 2026 */
  filtersLeftNothing?: FiltersLeftNothingQuery[];
  /** Results pages opened without words that showed nothing (absent from an older API) */
  emptyPages?: EmptyPageVisit[];
  unopened: UnopenedQuery[];
  reformulations: Reformulation[];
  opened: OpenedResult[];
}

/** One search shape from the engine (backend services/query-insights.ts), named for its first search */
export interface EngineQuery {
  /** When the first search of its shape ran in the window */
  at: string | null;
  indices: string[];
  /** Per search: the average over the shape's searches */
  latencyMs: number | null;
  cpuMs: number | null;
  memoryBytes: number | null;
  count: number;
  searchType: string | null;
  /** What the search was ("Job results", "+N more locations"); null if it wasn't named */
  part: string | null;
  /** What ran it: "GET /api/v1/jobs/search", "job:<queue>", "consumer:<event>" or "system" */
  caller: string | null;
  source: string;
}

export interface EngineInsights {
  enabled: boolean;
  latency: EngineQuery[];
  cpu: EngineQuery[];
  memory: EngineQuery[];
}

/** The answers to "How relevant do you find these jobs?" (12 Nov 2026) */
export interface SearchRelevanceInsights {
  from: string;
  to: string;
  /** Searches rated: each search's latest answer counts once */
  responses: number;
  notUseful: number;
  neutral: number;
  veryUseful: number;
  veryUsefulRate: number | null;
  notUsefulRate: number | null;
  /** Very useful minus not useful, as a share of the answers (-1 to 1) */
  netScore: number | null;
  byDay: Array<{ day: string; notUseful: number; neutral: number; veryUseful: number }>;
  leastUseful: Array<{
    query: string | null;
    location: string | null;
    responses: number;
    notUseful: number;
    neutral: number;
    veryUseful: number;
    avgResults: number | null;
  }>;
}

/** Search patterns (16 Nov 2026): when, how and with what people search, against the period before */
export interface SearchTotals {
  searches: number;
  searchers: number;
  clicked: number;
  clickRate: number | null;
  nothing: number;
  nothingRate: number | null;
}

export interface SearchPatterns {
  now: SearchTotals;
  before: SearchTotals;
  change: Record<keyof SearchTotals, number | null>;
  hours: Array<{ dow: number; hour: number; searches: number; clicked: number }>;
  words: Array<{
    bucket: string;
    searches: number;
    clickRate: number | null;
    nothingRate: number | null;
  }>;
  results: Array<{ bucket: string; searches: number; clickRate: number | null }>;
  depth: Array<{ bucket: string; searches: number; clickRate: number | null }>;
  locations: Array<{
    location: string;
    searches: number;
    people: number;
    clickRate: number | null;
    nothingRate: number | null;
  }>;
  filters: Array<{
    key: string;
    searches: number;
    nothingRate: number | null;
    clickRate: number | null;
  }>;
  days: Array<{ day: string; searches: number; clicked: number; before: number }>;
  surfaces: Array<{ surface: string; dow: number; searches: number }>;
}

/* ─── Places (3 Dec 2026): how well the place search reads places ─── */

export interface PlaceInsightCount {
  text: string;
  count: number;
}

/** Search insights → Places (backend services/place-insights.service.ts) */
export interface PlaceInsights {
  /** The indices file records under place ids yet (a deploy rebuilds them first) */
  indexed: { jobs: boolean; candidates: boolean; companies: boolean };
  /** Records by the most precise place they name: locality, city, district, state, country, none */
  precision: {
    jobs: Record<string, number>;
    candidates: Record<string, number>;
    companies: Record<string, number>;
  };
  /** Addresses no place answers, most common first */
  unplaced: {
    jobs: PlaceInsightCount[];
    candidates: PlaceInsightCount[];
    companies: PlaceInsightCount[];
  };
  /** Location box entries over the period: what each was read as, or searched as words */
  typed: {
    read: Array<PlaceInsightCount & { place: string; level: string }>;
    unread: PlaceInsightCount[];
  };
  data: { places: number; byLevel: Record<string, number>; version: string; pincodes: string };
}
