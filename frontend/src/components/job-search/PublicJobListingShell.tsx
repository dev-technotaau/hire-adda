'use client';

/**
 * PublicJobListingShell — the shared experience powering /jobs and the
 * curated listing variants under /jobs/[...slug].
 *
 * Search-bar parity with the private candidate dashboard:
 *   - keyword       → <SearchBar> (Elasticsearch autosuggest dropdown,
 *                     search history when signed in, trending searches,
 *                     keyboard navigation, debounced)
 *   - location      → <PlacePicker> (the place search: every kind of
 *                     place, several at once, counted) + Popular
 *                     Locations focus section + Recent Locations
 *                     focus section (auth-gated); <PlaceSearchSummary>
 *                     above the results (pan-India, wider and
 *                     narrower places)
 *   - experience    → <ExperienceSelect> (bucket picker + custom range)
 *   - operator help → <KeywordSyntaxHelp> inline in keyword field
 *   - geo radius    → <RadiusSlider>
 *   - filters       → <AdvancedFilters> (left rail) + <ActiveFilterTags>
 *                     above the results
 *   - date posted   → 24h / 3d / 7d / 14d / 30d pill row
 *   - history       → <JobSearchHistoryChips> (existing horizontal
 *                     scrolling chips — preserved as-is)
 *
 * Behaviour:
 *   - URL <-> filter state synced via query params.
 *   - Soft-walls a guest's search by words at 30 results: they page through
 *     those (2 pages of 20), and LoginToContinueBanner shows after the 30th
 *     card. Browsing (a list, a city's or a role's page, filters without
 *     words) pages through to the end for everyone (5 Dec 2026).
 *   - The server renders the first view (`initialResults`) and each page is a
 *     link to its own address, so search engines read every page's jobs.
 *   - Records every successful search to SearchHistory (server-side) so
 *     the chip carousel stays warm.
 *   - Multiple guest CTAs interleaved: InlineSignupCard every 8 cards,
 *     SidebarSignupCard on the right rail (lg+), StickyMobileBottomCta
 *     on mobile.
 */

import { useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Loader2, Filter as FilterIcon, SlidersHorizontal, X } from 'lucide-react';
import Pagination from '@/components/ui/Pagination';
import Card from '@/components/ui/Card';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import LostRobot from '@/components/mascot/LostRobot';
import SearchBar from '@/components/ui/SearchBar';
import { type AdditionalSuggestSection } from '@/components/ui/AutoSuggest';
import PlacePicker from '@/components/search/PlacePicker';
import PlaceSearchSummary from '@/components/search/PlaceSearchSummary';
import { placeEntriesOf } from '@/lib/places';
import { queryToReplace } from '@/lib/query-sync';
import {
  filtersFromQuery,
  JOB_FILTER_KEYS,
  JOB_PAGE_SIZE,
  pageFromQuery,
  sameFilters,
} from '@/lib/list-address';
import ExperienceSelect, { type ExperienceValue } from '@/components/ui/ExperienceSelect';
import AdvancedFilters, {
  ActiveFilterTags,
  withOptions,
  type FilterSection,
} from '@/components/ui/AdvancedFilters';
import RadiusSlider from '@/components/jobs/RadiusSlider';
import Select from '@/components/ui/Select';
import { candidateSearchHref } from '@/lib/candidate-search-address';
import { nearText, useNearLabel } from '@/lib/near-me';
import PublicJobCard from './PublicJobCard';
import LoginToContinueBanner from './LoginToContinueBanner';
import InlineSignupCard from './InlineSignupCard';
import SidebarSignupCard from './SidebarSignupCard';
import StickyMobileBottomCta from './StickyMobileBottomCta';
import CandidatePremiumCard from './CandidatePremiumCard';
import JobsRelevancePrompt from './JobsRelevancePrompt';
import { interstitialsAfter, SalaryFilterCta, WorkModeFilterCta } from './ListingInterstitials';
import { reportSearchFeedback, type RelevanceRating } from '@/lib/search-analytics';
import NarrowResultsCta from './NarrowResultsCta';
import ExitIntentSaveSearchModal from './ExitIntentSaveSearchModal';
import JobSearchHistoryChips from './JobSearchHistoryChips';
import KeywordSyntaxHelp from './KeywordSyntaxHelp';
import {
  publicJobsService,
  type JobSearchCompanyRef,
  type PublicJobSearchResult,
} from '@/services/public-jobs.service';
import { companyFilterSection, useEmployerChoice } from '@/components/jobs/CompanyFilterField';
import { searchHistoryService } from '@/services/search-history.service';
import { useAuthStore } from '@/store/auth.store';
import { useJobMatches } from '@/hooks/use-recommendations';
import { useDidYouMean } from '@/hooks/use-search';
import SearchCorrectionNotice from '@/components/ui/SearchCorrectionNotice';
import CompanyNoJobsNotice from '@/components/job-search/CompanyNoJobsNotice';
import RelatedSearches from '@/components/ui/RelatedSearches';
import { useSearchReporting } from '@/hooks/use-search-reporting';
import { useStaticSuggestions } from '@/hooks/use-suggestions';
import {
  useFieldHistory,
  useAddToFieldHistory,
  useClearFieldHistory,
} from '@/hooks/use-field-history';
import {
  WORK_MODE_LABELS,
  JOB_TYPE_LABELS,
  EXPERIENCE_LEVEL_LABELS,
  COMPANY_TYPE_LABELS,
  EDUCATION_LEVEL_LABELS,
  SHIFT_TYPE_LABELS,
} from '@/constants/enums';
import { cn } from '@/lib/utils';
import type { AutocompleteResult } from '@/types/search';
import Tooltip from '@/components/ui/Tooltip';
import { JOB_FILTER_BENEFIT_OPTIONS } from '@/lib/benefits-catalog';

/**
 * A landing page's own filter that no control shows (its company, its role),
 * as a chip the visitor can remove: it names the filter, and the page that
 * shows the same jobs without it.
 */
export interface PresetChip {
  /** The filter in `initialFilters` it stands for */
  key: 'company' | 'role';
  /** What it says: "Meesho", "Logistics" */
  label: string;
  /** The page without it: "/companies/meesho/jobs/in/ludhiana-district" */
  without: string;
}

interface Props {
  /** Initial filter preset from a curated landing slug (e.g. role+city). */
  initialFilters?: Record<string, string>;
  /** Override the page H1 — typically supplied by curated landings. */
  heroH1?: string;
  /** Optional sub-headline below the H1. */
  heroSubtitle?: string;
  /** When true, render an SEO-friendly intro paragraph above the results. */
  seoIntro?: string;
  /**
   * The page's own company and role, shown as removable chips (12 Nov 2026):
   * visitors could search a company's logistics page for minutes without
   * seeing they were inside it.
   */
  presetChips?: PresetChip[];
  /**
   * The list as the server fetched it for this address (5 Dec 2026): the
   * filters it asked with (the page's own and the address's) and the page.
   * Its job cards are then in the page's HTML, where search engines read
   * them: the browser's own fetch goes through /api/, which robots.txt keeps
   * them out of. The list refreshes it once in the background, as it fetched
   * it before. Left out for a search by words, which a guest's list caps.
   */
  initialResults?: {
    filters: Record<string, string>;
    page: number;
    result: PublicJobSearchResult;
  };
}

// The filters in the address (lib/list-address.ts, shared with the server pages)
const FILTER_KEYS = JOB_FILTER_KEYS;

/** The address's parameters this shell owns: the filters and the page */
const SHELL_PARAMS: ReadonlySet<string> = new Set<string>([...FILTER_KEYS, 'page']);
const isShellParam = (key: string) => SHELL_PARAMS.has(key);

/** The filters without "near me" (a place typed or picked instead, or Clear). */
function withoutPoint(filters: Record<string, string>): Record<string, string> {
  const next = { ...filters };
  delete next.latitude;
  delete next.longitude;
  delete next.radiusKm;
  // Nearest first needs a point
  if (next.sortBy === 'distance') delete next.sortBy;
  return next;
}

/** How "near me" results are ordered: best match (closer ones first among equals) or nearest */
const NEAR_SORT_OPTIONS = [
  { value: 'relevance', label: 'Best match' },
  { value: 'distance', label: 'Nearest first' },
];

const DATE_POSTED_OPTIONS = [
  { value: '', label: 'Any time' },
  { value: '1', label: 'Last 24h' },
  { value: '3', label: 'Last 3 days' },
  { value: '7', label: 'Last 7 days' },
  { value: '14', label: 'Last 14 days' },
  { value: '30', label: 'Last 30 days' },
];

const FILTER_SECTIONS: FilterSection[] = [
  {
    key: 'workMode',
    label: 'Work Mode',
    type: 'multiselect',
    options: WORK_MODE_LABELS,
    anyOfOnly: true,
  },
  {
    key: 'jobType',
    label: 'Job Type',
    type: 'multiselect',
    options: JOB_TYPE_LABELS,
    anyOfOnly: true,
  },
  {
    key: 'experienceLevel',
    label: 'Experience Level',
    type: 'multiselect',
    options: EXPERIENCE_LEVEL_LABELS,
    anyOfOnly: true,
  },
  { key: 'salary', label: 'Salary Range', type: 'range', rangePrefix: '₹' },
  {
    key: 'companyType',
    label: 'Company Type',
    type: 'multiselect',
    options: COMPANY_TYPE_LABELS,
    anyOfOnly: true,
  },
  { key: 'industry', label: 'Industry', type: 'multiselect', anyOfOnly: true },
  {
    key: 'educationRequired',
    label: 'Education',
    type: 'multiselect',
    options: EDUCATION_LEVEL_LABELS,
    anyOfOnly: true,
  },
  {
    key: 'shiftType',
    label: 'Shift Type',
    type: 'multiselect',
    options: SHIFT_TYPE_LABELS,
    anyOfOnly: true,
  },
  // Jobs that take applications here, not on another site (task 2.8).
  {
    key: 'easyApply',
    label: 'How to apply',
    type: 'select',
    options: { '': 'Every job', true: 'Easy apply on Hire Adda' },
  },
  // What jobs offer (28 Nov 2026, D6): any of these, the job's own or its company's
  {
    key: 'benefits',
    label: 'Benefits',
    type: 'multiselect',
    options: JOB_FILTER_BENEFIT_OPTIONS,
    anyOfOnly: true,
  },
];

function paramsToFilters(sp: URLSearchParams): Record<string, string> {
  return filtersFromQuery(sp, FILTER_KEYS);
}

/** The address's query: what the visitor chose, not what the landing page already says. */
function filtersToParams(
  filters: Record<string, string>,
  page: number,
  initialFilters?: Record<string, string>,
): URLSearchParams {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) {
    if (v && v !== '' && initialFilters?.[k] !== v) sp.set(k, v);
  }
  if (page > 1) sp.set('page', String(page));
  return sp;
}

export default function PublicJobListingShell({
  initialFilters,
  heroH1,
  heroSubtitle,
  seoIntro,
  presetChips,
  initialResults,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const role = useAuthStore((s) => s.user?.role);

  // URL-driven filter state (with optional curated overrides).
  const [filters, setFilters] = useState<Record<string, string>>(() => ({
    ...(initialFilters ?? {}),
    ...paramsToFilters(searchParams ?? new URLSearchParams()),
  }));
  // Where a guest's sign-up saves this search: the signed-in search, with the
  // same filters (the landing page's own among them)
  const saveSearchAt = useMemo(() => candidateSearchHref(filters), [filters]);
  // "Near me": the point jobs are measured from, and what it's called
  const hasPoint = Boolean(filters.latitude && filters.longitude);
  const nearPlace = useNearLabel(filters.latitude, filters.longitude);
  // Read as the server reads it (lib/list-address.ts), so its first view is this one
  const [page, setPage] = useState<number>(() => pageFromQuery(searchParams));
  const [advancedOpen, setAdvancedOpen] = useState(false);
  /**
   * Which Date-Posted chip is highlighted.
   *
   * Tracked separately from `filters.postedAfter` because the two are no
   * longer the same value: the chips carry a day count ('7') while the filter
   * carries the ISO timestamp the backend's date range actually needs. Reading
   * the chip state off `postedAfter` would leave no chip ever highlighted.
   *
   * Deliberately not derived from the ISO value at render time — that would
   * need `Date.now()` during render and risk an SSR/client hydration
   * mismatch. The cost is that deep-linking `?postedAfter=<iso>` does not
   * pre-highlight a chip; the filter itself still applies.
   */
  const [postedDays, setPostedDays] = useState('');

  // Sync filters → URL (replaceState — no history pollution). Not when the
  // address has them already in another order, and what isn't the shell's
  // (utm_*, gclid, fbclid) stays: a replace loads the page again (lib/query-sync.ts)
  useEffect(() => {
    const query = queryToReplace(
      filtersToParams(filters, page, initialFilters),
      searchParams,
      isShellParam,
    );
    if (query !== null) router.replace(query ? `?${query}` : '?', { scroll: false });
  }, [filters, page, router, searchParams, initialFilters]);

  // The server's fetch of this very view, while the visitor hasn't changed it
  const serverView =
    initialResults && initialResults.page === page && sameFilters(initialResults.filters, filters)
      ? initialResults.result
      : undefined;

  // Server query — drives the results list.
  const { data, isLoading, isFetching, isPlaceholderData } = useQuery({
    queryKey: ['public-jobs', filters, page],
    queryFn: () =>
      publicJobsService.search({
        ...filters,
        page,
        limit: JOB_PAGE_SIZE,
      }),
    placeholderData: (prev) => prev,
    // In the HTML from the start (search engines read it), then refreshed once
    // in the background as before: `initialDataUpdatedAt: 0` makes it stale
    initialData: serverView,
    ...(serverView ? { initialDataUpdatedAt: 0 } : {}),
  });
  // That background refresh says nothing on screen: the list is already there
  const refreshingServerView = Boolean(serverView) && data === serverView;
  // A spelling the jobs know better, for words that found something (the
  // server corrects words that found nothing itself: data.search)
  const { data: didYouMeanData } = useDidYouMean(filters.q ?? '', 'jobs');

  const { data: industries } = useQuery({
    queryKey: ['public-job-industries'],
    queryFn: () => publicJobsService.industries(),
    staleTime: 10 * 60 * 1000,
  });
  // The Company filter, except on a company's own job pages (they show that company)
  const companyFixed = Boolean(initialFilters?.company);
  const { company: employerCompany, remember: rememberEmployer } = useEmployerChoice(
    filters.employer,
    data?.employer,
  );
  const filterSections = useMemo(() => {
    const sections = withOptions(FILTER_SECTIONS, 'industry', industries);
    return companyFixed
      ? sections
      : [companyFilterSection(filters.employer, employerCompany, rememberEmployer), ...sections];
  }, [industries, companyFixed, filters.employer, employerCompany, rememberEmployer]);

  // History recording moved into the keyword handlers (`handleKeywordSearch`
  // + `handleKeywordSelect`) so the chip carousel only gathers searches
  // the user explicitly performed via the SearchBar. The previous
  // useEffect ran on every `filters` change, which meant curated landings
  // (`/jobs/in/bangalore`, etc.) and any pill / dropdown toggle flooded
  // the carousel with chips the user never actually "searched for".

  // ── The location box's recent and popular places (its suggestions are its own) ──
  const { suggestions: popularLocations, isLoading: isLoadingPopular } = useStaticSuggestions(
    'location',
    8,
  );
  const { data: locationHistory } = useFieldHistory('location');
  const addLocationHistory = useAddToFieldHistory('location');
  const clearLocationHistory = useClearFieldHistory('location');

  const locationFocusSections = useMemo(() => {
    const sections: AdditionalSuggestSection[] = [];
    const historyItems = locationHistory?.data?.history ?? [];
    if (isAuthenticated && historyItems.length > 0) {
      sections.push({
        label: 'Recent Locations',
        options: historyItems.map((h) => ({ label: h.value, value: h.value })),
        onClear: () => clearLocationHistory.mutate(),
      });
    }
    sections.push({
      label: 'Popular Locations',
      options: popularLocations.map((loc) => ({ label: loc, value: loc })),
      isLoading: isLoadingPopular,
    });
    return sections;
  }, [isAuthenticated, locationHistory, popularLocations, isLoadingPopular, clearLocationHistory]);

  // ── Derived UI state ──
  const experienceValue: ExperienceValue | null = useMemo(() => {
    const minRaw = filters.experienceMin;
    const maxRaw = filters.experienceMax;
    if (!minRaw && !maxRaw) return null;
    const min = minRaw ? Number(minRaw) : 0;
    if (Number.isNaN(min)) return null;
    if (maxRaw && !Number.isNaN(Number(maxRaw))) {
      return { min, max: Number(maxRaw) };
    }
    return { min };
  }, [filters.experienceMin, filters.experienceMax]);

  const activeFilterCount = useMemo(
    () =>
      FILTER_SECTIONS.reduce(
        (count, section) => {
          if (section.type === 'range') {
            if (filters[`${section.key}Min`] || filters[`${section.key}Max`]) return count + 1;
            return count;
          }
          return filters[section.key] ? count + 1 : count;
        },
        // The Company filter's section is built with its company's name, below
        filters.employer ? 1 : 0,
      ),
    [filters],
  );

  // ── Handlers ──
  // SearchBar Enter / suggestion-select are the two paths we treat as
  // an "explicit search" — they trigger a write to the global search-
  // history store. Filter pills, location autosuggest, exp slider,
  // advanced-filters dropdowns, etc. only update local state — they
  // don't pollute the history carousel.
  function recordKeywordSearch(q: string, nextFilters: Record<string, string>) {
    if (!q.trim()) return;
    searchHistoryService
      .record({
        searchType: 'JOB',
        filters: nextFilters,
        query: q,
        location: nextFilters.location,
      })
      .catch(() => {});
  }

  function handleKeywordSearch(q: string) {
    setFilters((prev) => {
      const next = { ...prev, q };
      recordKeywordSearch(q, next);
      return next;
    });
    setPage(1);
  }

  function handleKeywordSelect(item: AutocompleteResult) {
    setFilters((prev) => {
      const next = { ...prev, q: item.text };
      recordKeywordSearch(item.text, next);
      return next;
    });
    setPage(1);
  }

  // The location box (backend services/places): its entries and the picked
  // ones' place ids. A place clears "near me"; a new place search starts
  // without the pan-India jobs
  function handleLocationChange(next: { location?: string; place?: string }) {
    const before = new Set(placeEntriesOf(filters.location, filters.place).map((e) => e.label));
    setFilters((prev) => {
      const updated: Record<string, string> = next.location
        ? withoutPoint({ ...prev })
        : { ...prev };
      delete updated.location;
      delete updated.place;
      delete updated.panIndia;
      if (next.location) updated.location = next.location;
      if (next.place) updated.place = next.place;
      return updated;
    });
    setPage(1);
    if (isAuthenticated) {
      for (const entry of placeEntriesOf(next.location, next.place)) {
        if (!before.has(entry.label)) addLocationHistory.mutate(entry.label);
      }
    }
  }

  // "Hybrid" in the location box: the hybrid work mode, beside any other picked
  function handleHybrid() {
    setFilters((prev) => {
      const modes = (prev.workMode ?? '').split(',').filter(Boolean);
      return modes.includes('HYBRID')
        ? prev
        : { ...prev, workMode: [...modes, 'HYBRID'].join(',') };
    });
    setPage(1);
  }

  // The results' place chips: the India-wide jobs too, or a wider or narrower place instead
  function handlePanIndia(include: boolean) {
    setFilters((prev) => {
      const next = { ...prev };
      if (include) next.panIndia = 'true';
      else delete next.panIndia;
      return next;
    });
    setPage(1);
  }
  function handlePlaceChip(chosen: { id: string; label: string }) {
    setFilters((prev) => {
      const next: Record<string, string> = { ...prev, location: chosen.label, place: chosen.id };
      delete next.panIndia;
      return next;
    });
    setPage(1);
  }

  // A place picked in the keyword box's suggestions ("pune"): where, not what
  function handleKeywordPlace(place: string) {
    setFilters((prev) => {
      const next: Record<string, string> = withoutPoint({ ...prev, location: place });
      delete next.q;
      delete next.place;
      delete next.panIndia;
      return next;
    });
    setPage(1);
    if (isAuthenticated) addLocationHistory.mutate(place);
  }

  function handleExperienceChange(val: ExperienceValue | null) {
    setFilters((prev) => {
      const next = { ...prev };
      if (val) {
        next.experienceMin = String(val.min);
        if (val.max !== undefined) {
          next.experienceMax = String(val.max);
        } else {
          delete next.experienceMax;
        }
      } else {
        delete next.experienceMin;
        delete next.experienceMax;
      }
      return next;
    });
    setPage(1);
  }

  function handleDatePosted(value: string) {
    setPostedDays(value);
    setFilters((prev) => {
      const next = { ...prev };
      if (value) {
        // DATE_POSTED_OPTIONS carry a DAY COUNT ('7'), but `postedAfter` goes
        // into an Elasticsearch range on `publishedAt`. Sending the raw count
        // made ES read it as epoch milliseconds — '7' meant 7ms after 1 Jan
        // 1970 — so the filter matched every job and silently did nothing.
        // Convert to a real ISO timestamp.
        const days = Number(value);
        next.postedAfter = Number.isFinite(days)
          ? new Date(Date.now() - days * 86_400_000).toISOString()
          : value;
      } else {
        delete next.postedAfter;
      }
      return next;
    });
    setPage(1);
  }

  function handleAdvancedChange(key: string, value: string | undefined) {
    setFilters((prev) => {
      const next = { ...prev };
      if (value === undefined || value === '') delete next[key];
      else next[key] = value;
      return next;
    });
    setPage(1);
  }

  function handleClearAdvanced() {
    setFilters((prev) => {
      const next = { ...prev };
      // Strip every key managed by FILTER_SECTIONS (incl. range Min/Max).
      for (const section of FILTER_SECTIONS) {
        if (section.type === 'range') {
          delete next[`${section.key}Min`];
          delete next[`${section.key}Max`];
        } else {
          delete next[section.key];
        }
      }
      delete next.employer;
      return next;
    });
    setPage(1);
  }

  // A landing page's own company or role removed: the page that shows the
  // same jobs without it, with everything the visitor chose here carried over
  function handleRemovePreset(chip: PresetChip) {
    const kept = filtersToParams(filters, 1, initialFilters);
    kept.delete(chip.key);
    const qs = kept.toString();
    router.push(qs ? `${chip.without}?${qs}` : chip.without);
  }

  // "Jobs at …" picked in the keyword box's suggestions: that company's jobs,
  // as the Company filter shows them; its name leaves the words
  function handleKeywordCompany(company: JobSearchCompanyRef) {
    rememberEmployer(company);
    setFilters((prev) => {
      const next: Record<string, string> = { ...prev, employer: company.id };
      delete next.q;
      return next;
    });
    setPage(1);
  }

  // A job card's company logo or name: only that company's jobs, as the
  // Company filter shows them, from the top of the list
  function handleCompanyFilter(company: JobSearchCompanyRef) {
    rememberEmployer(company);
    setFilters((prev) => ({ ...prev, employer: company.id }));
    setPage(1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // "Near me": jobs within the radius (25 km unless chosen) of the visitor's
  // point (rounded to about 1 km), by distance alone. The place it's in is the
  // radius control's label (lib/near-me), not a place filter.
  function handleGeoLocation(lat: string, lng: string) {
    setFilters((prev) => {
      const next: Record<string, string> = {
        ...prev,
        latitude: lat,
        longitude: lng,
        radiusKm: prev.radiusKm || '25',
      };
      delete next.location;
      delete next.place;
      delete next.panIndia;
      return next;
    });
    setPage(1);
  }

  function handleRadiusChange(radiusKm: string) {
    setFilters((prev) => ({ ...prev, radiusKm }));
    setPage(1);
  }

  function handleClearGeo() {
    setFilters((prev) => withoutPoint(prev));
    setPage(1);
  }

  function handleNearSort(value: string) {
    setFilters((prev) => {
      const next: Record<string, string> = { ...prev };
      if (value === 'distance') next.sortBy = 'distance';
      else delete next.sortBy;
      return next;
    });
    setPage(1);
  }

  // Back to the top, like the candidate jobs page: the next page can be much shorter (a
  // guest's second page has 10 results), which would leave the visitor below the list.
  function handlePageChange(next: number) {
    setPage(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /** A page of this list at its own address: the visitor's filters and the page number */
  function pageHref(next: number): string {
    const query = filtersToParams(filters, next, initialFilters).toString();
    return `${pathname ?? ''}${query ? `?${query}` : ''}`;
  }

  const items = data?.items ?? [];
  // A signed-in candidate's match on each (the listing is the same for everyone)
  const matches = useJobMatches(items.map((job) => job.id));
  // Search insights: each page of results shown, and each job opened from it
  const openHandlers = useSearchReporting('JOBS', filters, {
    ready: Boolean(data) && !isPlaceholderData && !isLoading,
    page,
    pageSize: JOB_PAGE_SIZE,
    total: data?.pagination.totalMatching ?? data?.pagination.total ?? 0,
    query: filters.q,
    location: filters.location,
    correctedQuery: data?.search?.correctedQuery,
    relaxed: data?.search?.relaxed,
    wordsAlone: data?.wordsAlone,
  });
  const total = data?.pagination.total ?? 0;
  const cap = data?.pagination.cap;
  const loginRequired = data?.pagination.loginRequired;
  const totalMatching = data?.pagination.totalMatching;
  // Guests can only page through up to `cap` results before the soft-wall;
  // bound the numbered pages so we never offer pages past the guest cap.
  const pageSize = JOB_PAGE_SIZE;
  const navigableTotal = cap ? Math.min(total, cap) : total;
  // Page numbers also stop at the search engine's result window (`maxPage`,
  // 500 pages of 20); deeper results are reachable by narrowing the search.
  const maxPage = data?.pagination.maxPage;
  const totalPages = Math.min(Math.ceil(navigableTotal / pageSize), maxPage ?? Infinity);
  // A page past the end has nothing to show (an old link, or a guest's ?page=3): go to the
  // last one that does. Past the result window the API answers with a total of 0, so that
  // case goes by `maxPage` first.
  const lastPage = data?.pagination.cursorRequired ? (maxPage ?? 1) : Math.max(totalPages, 1);
  if (data && !isPlaceholderData && page > lastPage) setPage(lastPage);

  // What sits between the job cards, after so many of them: a salary filter
  // suggestion, the relevance question (at the end of a shorter list), a
  // work-mode suggestion, and for guests the signup card every 8.
  const salaryOpen = !filters.salaryMin && !filters.salaryMax && !filters.salaryBucket;
  const workModeOpen = !filters.workMode;
  const cards = useMemo(() => {
    const out: Array<
      | { kind: 'job'; data: (typeof items)[number]; index: number }
      | { kind: 'inline-cta' }
      | { kind: 'salary' }
      | { kind: 'relevance' }
      | { kind: 'work-mode' }
    > = [];
    items.forEach((it, i) => {
      out.push({ kind: 'job', data: it, index: i });
      const shown = i + 1;
      // Interleave inline CTA every 8 cards for guests.
      if (!isAuthenticated && shown % 8 === 0 && shown !== items.length) {
        out.push({ kind: 'inline-cta' });
      }
      for (const kind of interstitialsAfter(shown, items.length, {
        salary: salaryOpen,
        workMode: workModeOpen,
      })) {
        out.push({ kind });
      }
    });
    return out;
  }, [items, isAuthenticated, salaryOpen, workModeOpen]);

  // A filter suggestion between the cards: applied as the filter panel would,
  // from the top of the list
  function applyQuickFilter(patch: Record<string, string>) {
    setFilters((prev) => ({ ...prev, ...patch }));
    setPage(1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // "How relevant do you find these jobs?": rates the search on screen
  function handleRelevance(rating: RelevanceRating) {
    reportSearchFeedback({
      surface: 'JOBS',
      filters,
      rating,
      query: filters.q,
      location: filters.location,
      resultCount: data?.pagination.totalMatching ?? data?.pagination.total ?? 0,
      page,
    });
  }

  return (
    <div className="bg-[var(--bg)]">
      {/* Hero */}
      <section className="under-public-header bg-gradient-to-b from-[var(--bg-secondary)] to-[var(--bg)] px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <h1 className="text-3xl font-extrabold tracking-tight text-[var(--text)] sm:text-4xl lg:text-5xl">
            {heroH1 ?? 'Find Jobs'}
          </h1>
          {heroSubtitle && (
            <p className="hero-subtitle mt-2 text-sm text-[var(--text-secondary)] sm:text-base">
              {heroSubtitle}
            </p>
          )}
          {seoIntro && (
            <p
              data-speakable="true"
              className="mt-3 max-w-3xl text-sm leading-relaxed text-[var(--text-secondary)]"
            >
              {seoIntro}
            </p>
          )}

          {/* Search Card — parity with /candidate/jobs */}
          <Card className="mt-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
              <div className="min-w-0 flex-1">
                <SearchBar
                  placeholder="Job title, skills, or company"
                  searchType="jobs"
                  defaultValue={filters.q ?? ''}
                  onSearch={handleKeywordSearch}
                  onSelect={handleKeywordSelect}
                  onLocationSelect={handleKeywordPlace}
                  onCompanySelect={companyFixed ? undefined : handleKeywordCompany}
                  size="lg"
                  fullWidth
                  // Operator syntax while the field is empty; the clear (×)
                  // button takes its place once there's text
                  trailing={<KeywordSyntaxHelp />}
                />
              </div>
              <ExperienceSelect
                value={experienceValue}
                onChange={handleExperienceChange}
                size="lg"
                className="w-full shrink-0 sm:w-40"
              />
              <div className="min-w-0 flex-1 sm:max-w-xs">
                <PlacePicker
                  scope="jobs"
                  placeholder={hasPoint ? nearText(nearPlace) : 'City, state, pincode or remote'}
                  location={filters.location}
                  place={filters.place}
                  onChange={handleLocationChange}
                  onHybrid={handleHybrid}
                  inputSize="lg"
                  focusSections={locationFocusSections}
                />
              </div>
            </div>

            {/* Pro tip + geo radius */}
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              {/* data-agent-skip: not in the page as Markdown (lib/agent/html/to-markdown.ts) */}
              <div
                data-agent-skip
                className="hidden items-center gap-1.5 text-[10px] text-[var(--text-muted)] sm:flex"
              >
                <span>Pro tip:</span>
                <span className="rounded bg-[var(--bg-secondary)] px-1 py-0.5 font-mono">AND</span>
                <span className="rounded bg-[var(--bg-secondary)] px-1 py-0.5 font-mono">OR</span>
                <span className="rounded bg-[var(--bg-secondary)] px-1 py-0.5 font-mono">NOT</span>
                <span>operators supported</span>
              </div>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <RadiusSlider
                  latitude={filters.latitude}
                  longitude={filters.longitude}
                  radiusKm={filters.radiusKm}
                  onLocationChange={handleGeoLocation}
                  onRadiusChange={handleRadiusChange}
                  onClear={handleClearGeo}
                />
                {/* "Near me": best match (closer ones lead among equals) or nearest first */}
                {hasPoint && (
                  <Select
                    options={NEAR_SORT_OPTIONS}
                    value={filters.sortBy === 'distance' ? 'distance' : 'relevance'}
                    onChange={handleNearSort}
                    clearable={false}
                    size="sm"
                    className="w-36"
                  />
                )}
              </div>
            </div>
          </Card>

          {/* The page's own company and role: shown, and each removable */}
          {presetChips && presetChips.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-xs text-[var(--text-secondary)]">This page shows only</span>
              {presetChips.map((chip) => (
                <span
                  key={chip.key}
                  className="text-primary inline-flex max-w-full min-w-0 items-center gap-1 rounded-full border border-[var(--primary-light)] bg-[var(--primary-light)] py-1 pr-1 pl-3 text-xs font-medium"
                >
                  <span className="truncate">{chip.label}</span>
                  <Tooltip
                    content={`Show jobs without “${chip.label}”`}
                    inline
                    className="shrink-0"
                  >
                    <button
                      type="button"
                      onClick={() => handleRemovePreset(chip)}
                      aria-label={`Remove “${chip.label}”: show jobs without it`}
                      className="hover:text-primary inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-white"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </Tooltip>
                </span>
              ))}
            </div>
          )}

          {/* Date-posted pill row */}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {DATE_POSTED_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => handleDatePosted(opt.value)}
                className={cn(
                  'cursor-pointer rounded-full px-3 py-1.5 text-xs font-medium transition-colors',
                  postedDays === opt.value
                    ? 'bg-primary text-white shadow-sm'
                    : 'border border-[var(--border)] bg-white text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]',
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Active filter chips */}
          {activeFilterCount > 0 && (
            <ActiveFilterTags
              className="mt-3"
              sections={filterSections}
              values={filters}
              onChange={handleAdvancedChange}
              onClear={handleClearAdvanced}
            />
          )}

          {/* Search history chips (preserved as-is — complementary to
              SearchBar's internal dropdown history). */}
          <JobSearchHistoryChips type="JOB" destination="/jobs" className="mt-4" hideWhenEmpty />
        </div>
      </section>

      {/* Results + sidebar */}
      <section className="px-4 py-8 sm:px-6 lg:px-8">
        <div className="mx-auto grid max-w-7xl gap-6 lg:grid-cols-[260px_1fr_300px]">
          {/* Filters sidebar (left rail) — Advanced filters drawer. Not in the
              page as Markdown (data-agent-skip, lib/agent/html/to-markdown.ts) */}
          <aside data-agent-skip className="hidden flex-col gap-3 lg:flex">
            <div className="flex items-center justify-between text-sm font-semibold text-[var(--text)]">
              <span className="inline-flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4" /> Filters
                {activeFilterCount > 0 && (
                  <span className="bg-primary inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10px] font-semibold text-white">
                    {activeFilterCount}
                  </span>
                )}
              </span>
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={handleClearAdvanced}
                  className="text-primary text-xs font-medium hover:underline"
                >
                  Clear all
                </button>
              )}
            </div>
            <AdvancedFilters
              sections={filterSections}
              values={filters}
              onChange={handleAdvancedChange}
              onClear={handleClearAdvanced}
              activeCount={activeFilterCount}
              layout="sidebar"
              title="Refine search"
            />
          </aside>

          {/* Results column */}
          <div className="min-w-0">
            {/* "Showing results for…", loosened words, or "Did you mean" */}
            {!isPlaceholderData && (
              <>
                {/* The words name a company with none open: "… has no open jobs right now" */}
                <CompanyNoJobsNotice company={data?.namedCompany} className="mb-3" />
                <SearchCorrectionNotice
                  correction={data?.search}
                  didYouMean={didYouMeanData?.data?.suggestion}
                  query={filters.q}
                  onSearch={handleKeywordSearch}
                  noun="jobs"
                  className="mb-3"
                />
                {/* Where was searched, and the pan-India, wider and narrower place chips */}
                <PlaceSearchSummary
                  summary={data?.places}
                  total={total}
                  noun="jobs"
                  onPanIndia={handlePanIndia}
                  onWiden={handlePlaceChip}
                  onNarrow={handlePlaceChip}
                  className="mb-3"
                />
                <RelatedSearches
                  items={data?.related}
                  onSearch={handleKeywordSearch}
                  className="mb-3"
                />
              </>
            )}
            <div className="mb-4 flex items-center justify-between gap-3">
              <p className="text-sm text-[var(--text-secondary)]">
                {isLoading ? (
                  <span className="inline-flex items-center gap-1">
                    <Loader2 className="h-3 w-3 animate-spin" /> Loading…
                  </span>
                ) : (
                  <>
                    Showing <strong className="text-[var(--text)]">{items.length}</strong> of{' '}
                    <strong className="text-[var(--text)]">{total.toLocaleString('en-IN')}</strong>{' '}
                    {total === 1 ? 'job' : 'jobs'}
                    {cap ? (
                      <span className="text-[var(--text-muted)]">
                        {' '}
                        · capped at {cap} for guests
                      </span>
                    ) : null}
                  </>
                )}
              </p>
              <button
                type="button"
                aria-label="Open filters"
                onClick={() => setAdvancedOpen(true)}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border)] bg-white px-3 py-1.5 text-xs text-[var(--text-secondary)] lg:hidden"
              >
                <FilterIcon className="h-3.5 w-3.5" />
                Filters
                {activeFilterCount > 0 && (
                  <span className="bg-primary inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold text-white">
                    {activeFilterCount}
                  </span>
                )}
              </button>
            </div>

            {(isLoading || isPlaceholderData) && items.length === 0 ? (
              <div className="space-y-3">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Skeleton key={i} className="h-32 w-full rounded-2xl" />
                ))}
              </div>
            ) : items.length === 0 ? (
              <EmptyState
                art={<LostRobot size="list" className="mb-2" />}
                title="No matching jobs"
                description="Try removing some filters, broadening the location, or use simpler keywords."
              />
            ) : (
              <ul className="space-y-3">
                {cards.map((c, i) =>
                  c.kind === 'inline-cta' ? (
                    <li key={`cta-${i}`}>
                      <InlineSignupCard saveSearchAt={saveSearchAt} />
                    </li>
                  ) : c.kind === 'salary' ? (
                    <li key={`salary-${i}`} className="empty:hidden">
                      <SalaryFilterCta onPick={(salaryMin) => applyQuickFilter({ salaryMin })} />
                    </li>
                  ) : c.kind === 'work-mode' ? (
                    <li key={`work-mode-${i}`} className="empty:hidden">
                      <WorkModeFilterCta onPick={(workMode) => applyQuickFilter({ workMode })} />
                    </li>
                  ) : c.kind === 'relevance' ? (
                    <li key={`relevance-${i}`} className="empty:hidden">
                      <JobsRelevancePrompt onAnswer={handleRelevance} />
                    </li>
                  ) : (
                    <li key={c.data.id} {...openHandlers(c.data.id, c.index)}>
                      <PublicJobCard
                        job={c.data}
                        searchKeyword={filters.q}
                        isGuest={!isAuthenticated}
                        userLat={hasPoint ? Number(filters.latitude) : undefined}
                        userLng={hasPoint ? Number(filters.longitude) : undefined}
                        onCompanyFilter={companyFixed ? undefined : handleCompanyFilter}
                        match={matches.get(c.data.id)}
                      />
                    </li>
                  ),
                )}
              </ul>
            )}

            {/* Soft-wall after 30 results for guests: on their last page. */}
            {loginRequired && page >= totalPages && (
              <LoginToContinueBanner
                totalAvailable={totalMatching ?? total}
                shown={navigableTotal}
              />
            )}
            {isFetching && items.length > 0 && !refreshingServerView && (
              <div className="mt-3 flex items-center justify-center gap-1 text-xs text-[var(--text-muted)]">
                <Loader2 className="h-3 w-3 animate-spin" /> Refreshing…
              </div>
            )}

            {/* Guests too, up to the cap. `loginRequired` can't decide this: the API sends it on
                every page whenever more than the cap matched. Each page is a link
                to its own address (5 Dec 2026), which search engines follow. */}
            {totalPages > 1 && (
              <Pagination
                className="mt-6"
                currentPage={page}
                totalPages={totalPages}
                onPageChange={handlePageChange}
                totalItems={navigableTotal}
                pageSize={pageSize}
                hrefFor={pageHref}
              />
            )}
          </div>

          {/* Right-rail sidebar: guests' signup card, then the Premium card
              (guests, and candidates without it), then for guests the
              niche-search alert. Kept in view while the list scrolls on
              screens tall enough to hold it all. */}
          {(!isAuthenticated || role === 'CANDIDATE') && (
            <div className={isAuthenticated ? 'hidden lg:block' : undefined}>
              <div className="space-y-4 lg:[@media(min-height:924px)]:sticky lg:[@media(min-height:924px)]:top-[calc(6rem+var(--launch-bar-h,0px))]">
                {!isAuthenticated && <SidebarSignupCard saveSearchAt={saveSearchAt} />}
                <CandidatePremiumCard />
                {/* Niche-search CTA — visible only when filters narrow
                    results below 10. Encourages saved-search alerts. */}
                <NarrowResultsCta
                  resultCount={data?.pagination?.total ?? 0}
                  saveSearchAt={saveSearchAt}
                />
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Mobile filter drawer */}
      {advancedOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end bg-black/40 lg:hidden"
          onClick={() => setAdvancedOpen(false)}
        >
          <div
            data-lenis-prevent
            // dvh: measured against the screen the toolbars leave; the bottom
            // padding clears an iPhone's home indicator
            className="max-h-[85dvh] w-full overflow-y-auto overscroll-contain rounded-t-2xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-semibold text-[var(--text)]">Filters</h3>
              <button
                type="button"
                onClick={() => setAdvancedOpen(false)}
                className="text-sm text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                Done
              </button>
            </div>
            <AdvancedFilters
              sections={filterSections}
              values={filters}
              onChange={handleAdvancedChange}
              onClear={handleClearAdvanced}
              activeCount={activeFilterCount}
              layout="panel"
              title=""
            />
          </div>
        </div>
      )}

      {/* Mobile sticky bottom CTA */}
      <StickyMobileBottomCta saveSearchAt={saveSearchAt} />

      {/* Exit-intent modal — capped to once per 30 days for guests. */}
      {!isAuthenticated && <ExitIntentSaveSearchModal saveSearchAt={saveSearchAt} />}
    </div>
  );
}
