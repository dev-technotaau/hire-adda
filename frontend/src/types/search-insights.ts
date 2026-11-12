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
  }>;
  byDay: Array<{ day: string; searches: number; clicked: number; zeroResults: number }>;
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

export interface NotFoundQuery {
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
  unopened: UnopenedQuery[];
  reformulations: Reformulation[];
  opened: OpenedResult[];
}

export interface EngineQuery {
  at: string | null;
  indices: string[];
  latencyMs: number | null;
  cpuMs: number | null;
  memoryBytes: number | null;
  count: number;
  searchType: string | null;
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
