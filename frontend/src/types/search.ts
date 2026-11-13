export type SuggestionType = 'job_title' | 'skill' | 'company' | 'location';

export interface AutocompleteResult {
  text: string;
  type: SuggestionType;
  count?: number;
  /** A company hiring (a job search box's suggestions): its id, for "Jobs at …" */
  id?: string;
  /** …and its logo */
  logo?: string | null;
}

/**
 * The listed company a job search's words name (the response's
 * `namedCompany`): with no open jobs, the results say so and link its page.
 */
export interface NamedCompany {
  id: string;
  name: string;
  /** Its page: /companies/{slug} */
  slug: string | null;
  logo: string | null;
  /** Its jobs anyone can find, whatever else the search asks */
  openJobs: number;
}

export interface SuggestionItem {
  text: string;
  count: number;
}

export interface SearchHistoryItem {
  query: string;
  type: 'job' | 'candidate';
  timestamp: number;
}

export interface PopularSearch {
  query: string;
  count: number;
}

export interface FieldHistoryItem {
  value: string;
  timestamp: number;
}

export interface UnifiedSuggestion {
  text: string;
  count: number;
}

export interface FacetBucket {
  key: string;
  count: number;
}

export interface SearchFacets {
  [field: string]: FacetBucket[];
}

export interface SearchResultHighlight {
  [field: string]: string[];
}

/**
 * A search that found nothing as typed and was run again (the search pages):
 * with the words corrected ("Showing results for full stack developer"), or
 * with any of them when nothing had them all.
 */
export interface SearchCorrection {
  /** What was searched instead of the words typed */
  correctedQuery?: string;
  /** The words typed */
  originalQuery?: string;
  /** Nothing had every word: these results have some of them */
  relaxed: boolean;
}

export interface JobSearchResult {
  _score: number;
  _highlight: SearchResultHighlight;
  [key: string]: unknown;
}

export interface CandidateSearchResult {
  _score: number;
  _highlight: SearchResultHighlight;
  [key: string]: unknown;
}
