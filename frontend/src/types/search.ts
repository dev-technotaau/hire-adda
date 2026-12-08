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

/* ─── The place search (backend services/places, 3 Dec 2026) ─── */

/** Which search a location box is for: its suggestions count records there */
export type PlaceScope = 'jobs' | 'candidates' | 'companies' | 'any';

export type PlaceLevel =
  | 'country'
  | 'state'
  | 'region'
  | 'district'
  | 'subdistrict'
  | 'city'
  | 'locality'
  | 'village'
  | 'pincode'
  | 'area'
  | 'remote'
  | 'abroad'
  | 'hybrid';

/** A place a location box suggests */
export interface PlaceSuggestion {
  /** Its place id ("in.maharashtra", "in.maharashtra.pune", "pin.411057", "remote") */
  id: string;
  /** "Pune", "Pune District", "Maharashtra" */
  name: string;
  /** "Pune, Maharashtra", "Pune District, Maharashtra" */
  label: string;
  /** What it is: "City in Pune District, Maharashtra", "State", "Anywhere in India" */
  kind: string;
  level: PlaceLevel;
  /**
   * The place as a form keeps it, down to its state: "Pune, Maharashtra",
   * "Bagha Kusmar, Madhubani District, Bihar" (the forms' location fields)
   */
  text: string;
  /** Jobs, candidates or companies filed there (the box's scope), when counted */
  count?: number;
  /**
   * The wider place a search for it is, when not itself: a post-office
   * area's, pincode's, tehsil's or village's district, a Delhi
   * neighbourhood's Delhi. `count` is that place's ("18 jobs in Sri
   * Ganganagar District"): nothing is filed under the smaller place.
   */
  searches?: { id: string; name: string; label: string; level: PlaceLevel };
}

/** A picked place's names, for a box opened from a link */
export interface PlaceLabel {
  id: string;
  name: string;
  label: string;
  level: PlaceLevel;
  kind: string;
}

/**
 * What a search's location box was read as (the responses' `places`): each
 * entry's place, entries searched as words, "Hybrid", and the chips' counts.
 */
export interface PlaceSearchSummary {
  resolved: Array<{
    id: string;
    name: string;
    label: string;
    level: PlaceLevel;
    kind: string;
    /** What was typed or picked */
    text: string;
    picked: boolean;
    /** A spelling mistake read as this place ("maharastra") */
    corrected?: boolean;
    /** The wider place searched for it, when not itself (a tehsil's district) */
    searches?: { id: string; name: string; label: string; level: PlaceLevel };
  }>;
  unresolved: string[];
  hybrid: boolean;
  /**
   * Jobs India-wide only (candidates open to anywhere in India) a city's or
   * state's search leaves out, and whether they're in
   */
  panIndia?: { count: number; included: boolean };
  /** The wider place, when this one has few results */
  widen?: { id: string; name: string; label: string; level: PlaceLevel; count: number };
  /**
   * The places inside this one with the most results (a state's cities,
   * India's states), each with what it holds: the "narrow" chips
   */
  narrow?: Array<{ id: string; name: string; label: string; level: PlaceLevel; count: number }>;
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
