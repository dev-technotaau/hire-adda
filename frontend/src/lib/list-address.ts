/**
 * The public lists' addresses (5 Dec 2026): the filters a list reads from its
 * query, its page, and the address search engines should credit for it. One
 * place for the browser's lists (PublicJobListingShell,
 * PublicCompanyListingShell) and the server pages that render their first
 * view, so both read an address the same way.
 *
 * No 'use client': server pages import it.
 */

/** A page's query, as the server or the browser has it */
export type ListQuery =
  | URLSearchParams
  | Record<string, string | string[] | undefined>
  | null
  | undefined;

/** The job lists' filters, in their address (?q=, ?location=, …) */
export const JOB_FILTER_KEYS = [
  'q',
  // What a landing page shows (its address says so; these only arrive here from old links)
  'curated',
  'role',
  'title',
  'location',
  // The location box's picked places, aligned with `location` (lib/places.ts)
  'place',
  // A city's or state's search with the India-wide jobs too (the chip)
  'panIndia',
  'cities',
  'skills',
  'designation',
  'experienceMin',
  'experienceMax',
  'experienceLevel',
  'workMode',
  'jobType',
  'industry',
  'department',
  'category',
  'qualification',
  'shiftType',
  'companyType',
  // The Company filter: a company's id (a job card's logo or name sets it too)
  'employer',
  'educationRequired',
  'salaryMin',
  'salaryMax',
  'salaryBucket',
  'postedAfter',
  'easyApply',
  // What jobs offer (28 Nov 2026)
  'benefits',
  'latitude',
  'longitude',
  'radiusKm',
  'sortBy',
] as const;

/** Jobs on a page of a job list */
export const JOB_PAGE_SIZE = 20;

/** The company lists' filters, in their address */
export const COMPANY_FILTER_KEYS = [
  'q',
  // What a landing page shows (its address says so; this only arrives here from old links)
  'curated',
  'industry',
  'location',
  // The location box's picked places, aligned with `location` (lib/places.ts)
  'place',
  'city',
  'cities',
  'size',
  'category',
  'companyType',
  'isVerified',
  'hasOpenJobs',
  // What companies offer (28 Nov 2026, D6)
  'benefits',
  'featured',
  'sortBy',
] as const;

/** Companies on a page of a company list */
export const COMPANY_PAGE_SIZE = 20;

/** One of a query's values: the first, when it has several */
export function queryValue(query: ListQuery, key: string): string | undefined {
  if (!query) return undefined;
  if (query instanceof URLSearchParams) return query.get(key) ?? undefined;
  const value = query[key];
  return Array.isArray(value) ? value[0] : value;
}

/** The filters a query holds, of the keys a list reads */
export function filtersFromQuery(
  query: ListQuery,
  keys: readonly string[],
): Record<string, string> {
  const filters: Record<string, string> = {};
  for (const key of keys) {
    const value = queryValue(query, key);
    if (value) filters[key] = value;
  }
  return filters;
}

/** The page a query asks for: 1 for none, or anything that isn't a page number */
export function pageFromQuery(query: ListQuery): number {
  const page = Math.floor(Number(queryValue(query, 'page') ?? '1'));
  return Number.isFinite(page) && page > 1 ? page : 1;
}

/**
 * The address search engines should credit for a list's page: its own page,
 * the page number on from page 2 (each page of a list shows other jobs, so it
 * is a page of its own), and the list itself for a filtered or searched view
 * (one of the visitor's choices, not a page to index).
 */
export function listCanonical(base: string, query: ListQuery, keys: readonly string[]): string {
  if (hasListFilters(query, keys)) return base;
  return listPageHref(base, pageFromQuery(query));
}

/** The address of a list's page: its first without a page number */
export function listPageHref(base: string, page: number): string {
  return page > 1 ? `${base}?page=${page}` : base;
}

/** What a list's answer says of its pages (the jobs and companies APIs alike) */
export interface ListPages {
  total: number;
  /** The last page a page number reaches (the search engine's result window) */
  maxPage?: number;
  /** Set when a page past `maxPage` was asked for */
  cursorRequired?: boolean;
}

/** A list's last page by number: 1 when it's empty, and never past `maxPage` */
export function lastListPage(pages: ListPages, pageSize: number): number {
  if (pages.cursorRequired) return Math.max(1, pages.maxPage ?? 1);
  const last = Math.max(1, Math.ceil(pages.total / pageSize));
  return pages.maxPage ? Math.min(last, Math.max(1, pages.maxPage)) : last;
}

/** Whether a query holds any of a list's filters (its address isn't the list's own then) */
export function hasListFilters(query: ListQuery, keys: readonly string[]): boolean {
  return Object.keys(filtersFromQuery(query, keys)).length > 0;
}

/** A list's page at an address, as its server page renders it */
export interface ListView<R> {
  /** What the list searches with: the page's own filters, then the address's */
  filters: Record<string, string>;
  /** The page asked for */
  page: number;
  /** The address holds the visitor's own filters: a view of the page, not a page of its own */
  filtered: boolean;
  /** This page of the list as the server fetched it; null for a search by words, or a failed fetch */
  list: R | null;
  /** The list's last page by number; null when it wasn't fetched */
  lastPage: number | null;
  /** The address search engines credit: its own from page 2 on, the page's for a filtered view */
  pageUrl: string;
  /** The page's own list asked past its last page: no such page */
  missing: boolean;
  /** Its first view for the list (the shells' `initialResults`), when it has one */
  initialResults?: { filters: Record<string, string>; page: number; result: R };
}

/**
 * A list at an address (5 Dec 2026): /jobs, /companies, a landing page, a
 * company's job pages. Each page of the page's own list is a page of its own
 * (its results differ from page 1's), with them in the HTML; a filtered view
 * credits the page. A search by words is left to the browser: a guest's
 * stops at 30 results, which a server render doesn't.
 */
export async function readListView<R extends { pagination: ListPages }>(input: {
  /** The page's own filters (a landing's) */
  preset: Record<string, string>;
  query: ListQuery;
  /** The filters the list reads from its address */
  keys: readonly string[];
  /** The page's own address */
  canonical: string;
  pageSize: number;
  /** The list's page as the browser's list would fetch it; null when it can't be read */
  fetchPage: (filters: Record<string, string>, page: number) => Promise<R | null>;
}): Promise<ListView<R>> {
  const chosen = filtersFromQuery(input.query, input.keys);
  // As the lists read it: the page's own filters, then the address's
  const filters = { ...input.preset, ...chosen };
  const page = pageFromQuery(input.query);
  const filtered = Object.keys(chosen).length > 0;
  const list = filters.q?.trim() ? null : await input.fetchPage(filters, page);
  const lastPage = list ? lastListPage(list.pagination, input.pageSize) : null;
  return {
    filters,
    page,
    filtered,
    list,
    lastPage,
    pageUrl: filtered ? input.canonical : listPageHref(input.canonical, page),
    missing: !filtered && lastPage !== null && page > lastPage,
    // Not a page past the end: the list goes to its last page itself
    ...(list && lastPage !== null && page <= lastPage
      ? { initialResults: { filters, page, result: list } }
      : {}),
  };
}

/**
 * A list page's title, description and address: page 2 on says which page it
 * is (each is a page of its own), and a filtered view credits the page.
 */
export function pagedListMeta(
  view: Pick<ListView<unknown>, 'page' | 'lastPage' | 'pageUrl' | 'filtered'>,
  meta: { title: string; description: string },
): { title: string; description: string; url: string } {
  if (view.page <= 1) return { ...meta, url: view.pageUrl };
  const of = view.lastPage ? ` of ${view.lastPage.toLocaleString('en-IN')}` : '';
  return {
    title: `${meta.title} — Page ${view.page}${of}`,
    description: `Page ${view.page}${of}: ${meta.description}`,
    url: view.pageUrl,
  };
}

/** Previous and next of a page's own list, for its link tags (none on a filtered view) */
export function listNeighbours(
  view: Pick<ListView<unknown>, 'filtered' | 'page' | 'lastPage'>,
  canonical: string,
): { prev?: string; next?: string } {
  if (view.filtered) return {};
  return {
    prev: view.page > 1 ? listPageHref(canonical, view.page - 1) : undefined,
    next:
      view.lastPage !== null && view.page < view.lastPage
        ? listPageHref(canonical, view.page + 1)
        : undefined,
  };
}

/** Whether two sets of filters are the same, whatever their order */
export function sameFilters(a: Record<string, string>, b: Record<string, string>): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}
