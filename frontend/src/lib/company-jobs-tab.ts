import { pageFromQuery, queryValue, type ListQuery } from '@/lib/list-address';

/**
 * A company page's Jobs tab address (5 Dec 2026): its pills, page and page
 * size, read the same way by the company page's server render and by the tab
 * (CompanyJobsTab), so the server's first view is the tab's. No 'use client':
 * the server page imports it.
 */

/** The tab's pill groups, in its address */
export const COMPANY_JOBS_FILTERS = [
  'jobType',
  'workMode',
  'location',
  'experienceLevel',
  'department',
] as const;

export type CompanyJobsFilter = (typeof COMPANY_JOBS_FILTERS)[number];

/** Jobs a page of the tab shows, unless its address asks for another size */
export const COMPANY_JOBS_PAGE_SIZE = 10;

export interface CompanyJobsQuery {
  filters: Record<CompanyJobsFilter, string | undefined>;
  page: number;
  pageSize: number;
}

export function companyJobsQuery(
  query: ListQuery,
  defaultSize: number = COMPANY_JOBS_PAGE_SIZE,
): CompanyJobsQuery {
  const filters = Object.fromEntries(
    COMPANY_JOBS_FILTERS.map((key) => [key, queryValue(query, key) || undefined]),
  ) as Record<CompanyJobsFilter, string | undefined>;
  const size = Math.floor(Number(queryValue(query, 'limit') ?? ''));
  return {
    filters,
    page: pageFromQuery(query),
    pageSize: Number.isFinite(size) && size >= 1 ? size : defaultSize,
  };
}

/** Whether two reads of the tab's address are the same view */
export function sameCompanyJobsQuery(a: CompanyJobsQuery, b: CompanyJobsQuery): boolean {
  return (
    a.page === b.page &&
    a.pageSize === b.pageSize &&
    COMPANY_JOBS_FILTERS.every((key) => (a.filters[key] ?? '') === (b.filters[key] ?? ''))
  );
}

/** The tab's request for a view: only what's set */
export function companyJobsParams(q: CompanyJobsQuery): Record<string, string> {
  const params: Record<string, string> = {};
  for (const key of COMPANY_JOBS_FILTERS) {
    const value = q.filters[key];
    if (value) params[key] = value;
  }
  params.page = String(q.page);
  params.limit = String(q.pageSize);
  return params;
}
