'use client';

/**
 * Public companies listing shell — analog of PublicJobListingShell.
 * Shared by /companies and the curated landings under /companies/*.
 *
 * Search-bar parity with the private candidate dashboard:
 *   - keyword       → <SearchBar> (Elasticsearch autosuggest dropdown,
 *                     search history when signed in, trending searches,
 *                     keyboard navigation, debounced)
 *   - location      → <PlacePicker> (the place search: every kind of place,
 *                     several at once, companies counted) + Popular
 *                     Locations focus section + Recent Locations
 *                     focus section (auth-gated)
 *   - filters       → <AdvancedFilters> (left rail) + <ActiveFilterTags>
 *                     above the results — industry, company type,
 *                     verified-only, hiring-now toggles
 *   - history       → <JobSearchHistoryChips type="COMPANY"> (preserved)
 */

import { useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Search, Loader2, Filter as FilterIcon, SlidersHorizontal } from 'lucide-react';
import Button from '@/components/ui/Button';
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
  COMPANY_FILTER_KEYS,
  COMPANY_PAGE_SIZE,
  filtersFromQuery,
  pageFromQuery,
  sameFilters,
} from '@/lib/list-address';
import AdvancedFilters, {
  ActiveFilterTags,
  withOptions,
  type FilterSection,
} from '@/components/ui/AdvancedFilters';
import PublicCompanyCard from './PublicCompanyCard';
import CompaniesForYouRail from './CompaniesForYouRail';
import Select from '@/components/ui/Select';
import { recommendationService } from '@/services/recommendation.service';
import { useCompanyFits, useIsCandidate } from '@/hooks/use-recommendations';
import { QUERY_KEYS } from '@/constants/config';
import LoginToContinueBanner from '@/components/job-search/LoginToContinueBanner';
import InlineSignupCard from '@/components/job-search/InlineSignupCard';
import SidebarSignupCard from '@/components/job-search/SidebarSignupCard';
import StickyMobileBottomCta from '@/components/job-search/StickyMobileBottomCta';
import CandidatePremiumCard from '@/components/job-search/CandidatePremiumCard';
import JobSearchHistoryChips from '@/components/job-search/JobSearchHistoryChips';
import {
  publicCompaniesService,
  type PublicCompanySearchResult,
} from '@/services/public-companies.service';
import { searchHistoryService } from '@/services/search-history.service';
import { useAuthStore } from '@/store/auth.store';
import { useDidYouMean } from '@/hooks/use-search';
import SearchCorrectionNotice from '@/components/ui/SearchCorrectionNotice';
import KeywordSyntaxHelp from '@/components/job-search/KeywordSyntaxHelp';
import { useSearchReporting } from '@/hooks/use-search-reporting';
import { useStaticSuggestions } from '@/hooks/use-suggestions';
import { useRememberAddress } from '@/hooks/use-url-state';
import {
  useFieldHistory,
  useAddToFieldHistory,
  useClearFieldHistory,
} from '@/hooks/use-field-history';
import { COMPANY_TYPE_LABELS } from '@/constants/enums';
import { cn } from '@/lib/utils';
import type { AutocompleteResult } from '@/types/search';
import { COMPANY_FILTER_BENEFIT_OPTIONS } from '@/lib/benefits-catalog';

interface Props {
  initialFilters?: Record<string, string>;
  heroH1?: string;
  heroSubtitle?: string;
  seoIntro?: string;
  /**
   * A signed-in candidate's order when they pick none: "fit" is Best fit for
   * you (the candidate panel's Find Companies). Relevance otherwise.
   */
  defaultSort?: 'fit';
  /**
   * The list as the server fetched it for this address (5 Dec 2026,
   * lib/company-list.ts): the filters it asked with and the page. Its
   * company cards are then in the page's HTML, where search engines read
   * them: the browser's own fetch goes through /api/, which robots.txt keeps
   * them out of. Refreshed once in the background, as it was fetched before.
   */
  initialResults?: {
    filters: Record<string, string>;
    page: number;
    result: PublicCompanySearchResult;
  };
}

/** The orders the companies search offers (its index holds no open-jobs count). */
const SORT_OPTIONS = [
  { value: 'relevance', label: 'Relevance' },
  { value: 'recency', label: 'Recently updated' },
  { value: 'alphabetical', label: 'Name (A–Z)' },
];
/** A signed-in candidate's own order: their best-fitting companies first. */
const FIT_SORT_OPTION = { value: 'fit', label: 'Best fit for you' };

// The filters in the address (lib/list-address.ts, shared with the server pages)
const FILTER_KEYS = COMPANY_FILTER_KEYS;

/** The address's parameters this shell owns: the filters and the page */
const SHELL_PARAMS: ReadonlySet<string> = new Set<string>([...FILTER_KEYS, 'page']);
const isShellParam = (key: string) => SHELL_PARAMS.has(key);

const FILTER_SECTIONS: FilterSection[] = [
  {
    key: 'companyType',
    label: 'Company Type',
    type: 'multiselect',
    options: COMPANY_TYPE_LABELS,
    anyOfOnly: true,
  },
  {
    key: 'size',
    label: 'Company Size',
    type: 'multiselect',
    anyOfOnly: true,
    options: {
      '1-10': '1-10',
      '11-50': '11-50',
      '51-200': '51-200',
      '201-500': '201-500',
      '501-1000': '501-1000',
      '1001-5000': '1001-5000',
      '5001-10000': '5001-10000',
      '10000+': '10000+',
    },
  },
  { key: 'industry', label: 'Industry', type: 'multiselect', anyOfOnly: true },
  {
    key: 'isVerified',
    label: 'Verified Only',
    type: 'select',
    options: { true: 'Verified employers only' },
  },
  {
    key: 'hasOpenJobs',
    label: 'Currently Hiring',
    type: 'select',
    options: { true: 'Has open positions' },
  },
  // What companies offer (28 Nov 2026, D6): any of these
  {
    key: 'benefits',
    label: 'Benefits',
    type: 'multiselect',
    options: COMPANY_FILTER_BENEFIT_OPTIONS,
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

export default function PublicCompanyListingShell({
  initialFilters,
  heroH1,
  heroSubtitle,
  seoIntro,
  defaultSort,
  initialResults,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // Remember the search for "Back to companies" links
  useRememberAddress();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const role = useAuthStore((s) => s.user?.role);
  const isCandidate = useIsCandidate();

  const [filters, setFilters] = useState<Record<string, string>>(() => ({
    ...(initialFilters ?? {}),
    ...paramsToFilters(searchParams ?? new URLSearchParams()),
  }));
  // Read as the server reads it (lib/list-address.ts), so its first view is this one
  const [page, setPage] = useState<number>(() => pageFromQuery(searchParams));
  const [advancedOpen, setAdvancedOpen] = useState(false);

  // Filters → address. Not when it has them already in another order, and what
  // isn't the shell's (utm_*, gclid, fbclid) stays: a replace loads the page
  // again (lib/query-sync.ts)
  useEffect(() => {
    const query = queryToReplace(
      filtersToParams(filters, page, initialFilters),
      searchParams,
      isShellParam,
    );
    if (query !== null) router.replace(query ? `?${query}` : '?', { scroll: false });
  }, [filters, page, router, searchParams, initialFilters]);

  // The order: the visitor's pick, else a candidate's default, else relevance.
  // "Best fit for you" is a signed-in candidate's (their own search, 20 Nov 2026)
  const defaultSortBy = isCandidate && defaultSort === 'fit' ? 'fit' : 'relevance';
  const sortBy =
    filters.sortBy && (filters.sortBy !== 'fit' || isCandidate) ? filters.sortBy : defaultSortBy;
  const featured = filters.featured === 'true';
  const byFit = sortBy === 'fit' && isCandidate && !featured;
  // The server's fetch of this very view, while the visitor hasn't changed it
  const serverView =
    initialResults &&
    !byFit &&
    initialResults.page === page &&
    sameFilters(initialResults.filters, filters)
      ? initialResults.result
      : undefined;
  const { data, isLoading, isFetching, isPlaceholderData } = useQuery({
    queryKey: byFit
      ? QUERY_KEYS.RECOMMENDATIONS.COMPANIES_SEARCH({ ...filters, page })
      : ['public-companies', filters, page],
    queryFn: () =>
      byFit
        ? recommendationService.searchCompaniesForYou({
            ...filters,
            page,
            limit: COMPANY_PAGE_SIZE,
          })
        : publicCompaniesService.search({
            ...filters,
            // Relevance is the search's own default (one shared cache entry)
            sortBy: sortBy === 'relevance' || sortBy === 'fit' ? undefined : sortBy,
            page,
            limit: COMPANY_PAGE_SIZE,
          }),
    placeholderData: (prev) => prev,
    // In the HTML from the start (search engines read it), then refreshed once
    // in the background as before: `initialDataUpdatedAt: 0` makes it stale
    initialData: serverView,
    ...(serverView ? { initialDataUpdatedAt: 0 } : {}),
  });
  // That background refresh says nothing on screen: the list is already there
  const refreshingServerView = Boolean(serverView) && data === serverView;
  // A company name spelled the way the directory has it, for words that
  // found something (words that found nothing are corrected by the server)
  const { data: didYouMeanData } = useDidYouMean(filters.q ?? '', 'companies');

  const { data: industries } = useQuery({
    queryKey: ['public-company-industries'],
    queryFn: () => publicCompaniesService.industries(),
    staleTime: 10 * 60 * 1000,
  });
  const filterSections = useMemo(
    () => withOptions(FILTER_SECTIONS, 'industry', industries),
    [industries],
  );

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

  // ── Active filter count ──
  const activeFilterCount = useMemo(
    () =>
      FILTER_SECTIONS.reduce((count, section) => {
        if (section.type === 'range') {
          if (filters[`${section.key}Min`] || filters[`${section.key}Max`]) return count + 1;
          return count;
        }
        return filters[section.key] ? count + 1 : count;
      }, 0),
    [filters],
  );

  // ── Handlers ──
  // Mirror of the job-shell behaviour: only an explicit SearchBar
  // submit (Enter) or suggestion-pick writes to the global search-
  // history store. Industry / city / verified-only toggles and other
  // refinements stay local — they don't pollute the chip carousel.
  function recordKeywordSearch(q: string, nextFilters: Record<string, string>) {
    if (!q.trim()) return;
    searchHistoryService
      .record({
        searchType: 'COMPANY',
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
  // The location box (backend services/places): its entries and the picked ones' place ids
  function handleLocationChange(next: { location?: string; place?: string }) {
    const before = new Set(placeEntriesOf(filters.location, filters.place).map((e) => e.label));
    setFilters((prev) => {
      const updated: Record<string, string> = { ...prev };
      delete updated.location;
      delete updated.place;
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
  function handleAdvancedChange(key: string, value: string | undefined) {
    setFilters((prev) => {
      const next = { ...prev };
      if (value === undefined || value === '') delete next[key];
      else next[key] = value;
      return next;
    });
    setPage(1);
  }
  function handleSortChange(value: string) {
    setFilters((prev) => {
      const next = { ...prev };
      if (!value || value === defaultSortBy) delete next.sortBy;
      else next.sortBy = value;
      return next;
    });
    setPage(1);
  }
  function handleClearAdvanced() {
    setFilters((prev) => {
      const next = { ...prev };
      for (const section of FILTER_SECTIONS) {
        if (section.type === 'range') {
          delete next[`${section.key}Min`];
          delete next[`${section.key}Max`];
        } else {
          delete next[section.key];
        }
      }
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
  // A signed-in candidate: how each company's open jobs fit them (the
  // best-fit order brings its own)
  const fits = useCompanyFits(
    items.map((company) => company.id),
    { enabled: !byFit },
  );
  const sortOptions = isCandidate ? [FIT_SORT_OPTION, ...SORT_OPTIONS] : SORT_OPTIONS;
  // Their own companies on the directory's first page, before any words or landing filters
  const showForYou = isCandidate && page === 1 && !filters.q && !initialFilters && !featured;
  const total = data?.pagination.total ?? 0;
  const cap = data?.pagination.cap;
  const loginRequired = data?.pagination.loginRequired;
  const totalMatching = data?.pagination.totalMatching;
  // Guests can only page through up to `cap` results before the soft-wall;
  // bound the numbered pages so we never offer pages past the guest cap.
  const pageSize = COMPANY_PAGE_SIZE;
  const navigableTotal = cap ? Math.min(total, cap) : total;
  const totalPages = Math.ceil(navigableTotal / pageSize);
  // A page past the end has nothing to show (an old link, or a guest's ?page=3): go to the
  // last one that does.
  const lastPage = Math.max(totalPages, 1);
  if (data && !isPlaceholderData && page > lastPage) setPage(lastPage);

  // Search insights: each page of results shown, and each company opened from it
  const openHandlers = useSearchReporting('COMPANIES', filters, {
    ready: Boolean(data) && !isPlaceholderData && !isLoading,
    page,
    pageSize,
    total: data?.pagination.totalMatching ?? total,
    query: filters.q,
    location: filters.location,
    correctedQuery: data?.search?.correctedQuery,
    relaxed: data?.search?.relaxed,
    wordsAlone: data?.wordsAlone,
  });

  const cards = items.flatMap((it, i) => {
    const arr: Array<{ kind: 'company'; data: typeof it; index: number } | { kind: 'inline-cta' }> =
      [{ kind: 'company', data: it, index: i }];
    if (!isAuthenticated && (i + 1) % 8 === 0 && i !== items.length - 1) {
      arr.push({ kind: 'inline-cta' });
    }
    return arr;
  });

  return (
    <div className="bg-[var(--bg)]">
      <section className="under-public-header bg-gradient-to-b from-[var(--bg-secondary)] to-[var(--bg)] px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        <div className="mx-auto max-w-7xl">
          {filters.featured === 'true' && (
            <span className="bg-primary/10 text-primary mb-2 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-wider uppercase">
              ★ Featured
            </span>
          )}
          <h1 className="text-3xl font-extrabold tracking-tight text-[var(--text)] sm:text-4xl lg:text-5xl">
            {filters.featured === 'true'
              ? 'Featured Companies Hiring'
              : (heroH1 ?? 'Browse Companies')}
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

          {/* Search Card — parity with /candidate/jobs (no experience field) */}
          <Card className="mt-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
              <div className="min-w-0 flex-1">
                <SearchBar
                  placeholder="Company name, industry, or tagline"
                  searchType="companies"
                  defaultValue={filters.q ?? ''}
                  onSearch={handleKeywordSearch}
                  onSelect={handleKeywordSelect}
                  size="lg"
                  fullWidth
                  // Operator syntax (industry:fintech, city:pune) while the field
                  // is empty; the clear (×) button takes its place once there's text
                  trailing={<KeywordSyntaxHelp surface="companies" />}
                />
              </div>
              <div className="min-w-0 flex-1 sm:max-w-xs">
                <PlacePicker
                  scope="companies"
                  placeholder="City, state, pincode or remote"
                  location={filters.location}
                  place={filters.place}
                  onChange={handleLocationChange}
                  inputSize="lg"
                  focusSections={locationFocusSections}
                />
              </div>
              <Button
                variant="primary"
                size="lg"
                leftIcon={<Search className="h-4 w-4" />}
                onClick={() => setPage(1)}
                className="shrink-0"
              >
                Search
              </Button>
            </div>
          </Card>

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

          {/* Recent searches chip carousel */}
          <div className="mt-4">
            <JobSearchHistoryChips type="COMPANY" destination="/companies" hideWhenEmpty />
          </div>
        </div>
      </section>

      <section className="px-4 py-8 sm:px-6 lg:px-8">
        <div className="mx-auto grid max-w-7xl gap-6 lg:grid-cols-[260px_1fr_300px]">
          {/* The filters: not in the page as Markdown (data-agent-skip, lib/agent/html/to-markdown.ts) */}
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

          <div className="min-w-0">
            {showForYou && <CompaniesForYouRail className="mb-6" />}
            {/* "Showing results for…", loosened words, or "Did you mean" */}
            {!isPlaceholderData && (
              <>
                <SearchCorrectionNotice
                  correction={data?.search}
                  didYouMean={didYouMeanData?.data?.suggestion}
                  query={filters.q}
                  onSearch={handleKeywordSearch}
                  noun="companies"
                  className="mb-3"
                />
                {/* Where was searched */}
                <PlaceSearchSummary summary={data?.places} noun="companies" className="mb-3" />
              </>
            )}
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-[var(--text-secondary)]">
                {isLoading ? (
                  <span className="inline-flex items-center gap-1">
                    <Loader2 className="h-3 w-3 animate-spin" /> Loading…
                  </span>
                ) : (
                  <>
                    Showing <strong className="text-[var(--text)]">{items.length}</strong> of{' '}
                    <strong className="text-[var(--text)]">{total.toLocaleString('en-IN')}</strong>{' '}
                    {total === 1 ? 'company' : 'companies'}
                    {cap ? (
                      <span className="text-[var(--text-muted)]">
                        {' '}
                        · capped at {cap} for guests
                      </span>
                    ) : null}
                  </>
                )}
              </p>
              <div className="flex items-center gap-2">
                {/* The featured list has its own order */}
                {!featured && (
                  <Select
                    options={sortOptions}
                    value={sortBy}
                    onChange={handleSortChange}
                    clearable={false}
                    size="sm"
                    className="w-36 sm:w-44"
                  />
                )}
                <button
                  type="button"
                  aria-label="Open filters"
                  onClick={() => setAdvancedOpen(true)}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-white px-3 py-1.5 text-xs text-[var(--text-secondary)] lg:hidden',
                  )}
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
            </div>

            {(isLoading || isPlaceholderData) && items.length === 0 ? (
              <div className="space-y-3">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Skeleton key={i} className="h-28 w-full rounded-2xl" />
                ))}
              </div>
            ) : items.length === 0 ? (
              <EmptyState
                art={<LostRobot size="list" className="mb-2" />}
                title="No matching companies"
                description="Try removing filters or broadening your search."
              />
            ) : (
              <ul className="space-y-3">
                {cards.map((c, i) =>
                  c.kind === 'inline-cta' ? (
                    <li key={`cta-${i}`}>
                      <InlineSignupCard
                        variant="companies"
                        headline="Follow companies you love"
                        subheadline="Sign up free to follow companies and get notified about new openings."
                      />
                    </li>
                  ) : (
                    <li key={c.data.id} {...openHandlers(c.data.id, c.index)}>
                      <PublicCompanyCard
                        company={c.data}
                        searchKeyword={filters.q}
                        fit={fits.get(c.data.id)}
                      />
                    </li>
                  ),
                )}
              </ul>
            )}

            {/* Soft-wall after 30 results for guests: on their last page. */}
            {loginRequired && page >= totalPages && (
              <LoginToContinueBanner
                listing="companies"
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
              (guests, and candidates without it). Kept in view while the
              list scrolls on screens tall enough to hold both. */}
          {(!isAuthenticated || role === 'CANDIDATE') && (
            <div className={isAuthenticated ? 'hidden lg:block' : undefined}>
              <div className="space-y-4 lg:[@media(min-height:924px)]:sticky lg:[@media(min-height:924px)]:top-[calc(6rem+var(--launch-bar-h,0px))]">
                {!isAuthenticated && (
                  <SidebarSignupCard variant="companies" headline="Save companies you like" />
                )}
                <CandidatePremiumCard />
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

      <StickyMobileBottomCta />
    </div>
  );
}
