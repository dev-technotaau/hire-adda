export interface ApiResponse<T = unknown> {
  status: 'success' | 'fail' | 'error';
  message: string;
  data: T;
}

export interface FacetBucket {
  key: string;
  count: number;
  /** A place facet's bucket (its key is the place id): how the place is shown */
  label?: string;
}

export interface SearchFacets {
  [key: string]: FacetBucket[];
}

export interface PaginatedData<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasMore: boolean;
  facets?: SearchFacets;
  /**
   * Searches only: the words found nothing as typed, so they were searched
   * corrected ("Showing results for…") or loosened (types/search.ts).
   */
  search?: {
    correctedQuery?: string;
    originalQuery?: string;
    relaxed: boolean;
  };
  /** Job searches with words: titles that stand out among the results ("related searches") */
  related?: string[];
  /** A signed-in candidate's job search: the best matches are ranked for their profile */
  personalized?: boolean;
  /** Searches that found nothing: what the words find alone, with no filter (search insights) */
  wordsAlone?: number;
  /**
   * Searches with a location box: what it was read as, and its chips' counts
   * (backend services/places; types/search.ts PlaceSearchSummary)
   */
  places?: import('./search').PlaceSearchSummary;
  /** The CV search's match tools kept these from its first `window` results (20 Nov 2026) */
  matchFiltered?: { window: number };
  /** The CV search's match tools asked for that the plan doesn't have */
  matchFiltersLocked?: string[];
  /** The CV search ranked for a job: that job's hiring priorities, in use */
  hiringPriorities?: string[];
  /** Job searches: the listed company the words name, with its open jobs (types/search.ts NamedCompany) */
  namedCompany?: {
    id: string;
    name: string;
    slug: string | null;
    logo: string | null;
    openJobs: number;
  };
}

export type PaginatedResponse<T> = ApiResponse<PaginatedData<T>>;

export interface PaginationParams {
  page?: number;
  limit?: number;
}

/** Column sorting for admin lists; `sortBy` is a column the list can sort by. */
export interface ListSortParams {
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

export interface ApiError {
  status: 'fail' | 'error';
  message: string;
  statusCode: number;
  errors?: Record<string, string[]> | unknown;
  code?: string;
  requestId?: string;
  /**
   * Structured payload the server attached for the client to act on, as
   * opposed to `errors` which carries field-level validation messages.
   *
   * Used by the admin concurrency layer:
   *   • `STALE_WRITE`     → `{ entity, expected, actual }` so the UI can
   *     offer reload-vs-overwrite instead of a bare "conflict" toast.
   *   • `RESOURCE_LOCKED` → `{ holder }` so the lock banner can name who is
   *     editing rather than saying "someone".
   */
  details?: unknown;
}

export interface SortParams {
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}
