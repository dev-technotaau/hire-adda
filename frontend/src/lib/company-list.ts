import { companySlugTag, EMPLOYERS_SEARCH_TAG } from '@/lib/cache-tags';
import { companyJobsParams, type CompanyJobsQuery } from '@/lib/company-jobs-tab';
import { serverRenderHeaders } from '@/lib/server-api';
import {
  COMPANY_FILTER_KEYS,
  COMPANY_PAGE_SIZE,
  readListView,
  type ListQuery,
  type ListView,
} from '@/lib/list-address';
import type {
  CompanyJobsResult,
  PublicCompanySearchResult,
} from '@/services/public-companies.service';

/**
 * The company lists' server side (5 Dec 2026): a page of /companies or of a
 * company landing as the browser's list (PublicCompanyListingShell) fetches
 * it, so the list shows it first and its companies are in the page's HTML,
 * where search engines read them: the browser's own fetch goes through
 * /api/, which robots.txt keeps them out of.
 */

/**
 * The order a company list asks the directory for: relevance is the
 * directory's own default, sent as none (one shared cache entry), and "Best
 * fit for you" is a signed-in candidate's own search, which no page renders.
 */
export function companySearchSort(sortBy: string | undefined): string | undefined {
  return !sortBy || sortBy === 'relevance' || sortBy === 'fit' ? undefined : sortBy;
}

/** A page of a company list, or null when it couldn't be read (the list then fetches it itself) */
export async function fetchCompanyListPage(
  filters: Record<string, string>,
  page: number,
): Promise<PublicCompanySearchResult | null> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  const { sortBy, ...rest } = filters;
  const sort = companySearchSort(sortBy);
  const qs = new URLSearchParams({
    ...rest,
    ...(sort ? { sortBy: sort } : {}),
    page: String(page),
    limit: String(COMPANY_PAGE_SIZE),
  });
  try {
    // A server render: not held to the guest cap. The tag drops it from every
    // pod's cache when a company is added or changes.
    const res = await fetch(`${apiBase}/public/companies?${qs.toString()}`, {
      headers: serverRenderHeaders(),
      next: { revalidate: 300, tags: [EMPLOYERS_SEARCH_TAG] },
    });
    if (!res.ok) return null;
    const body = await res.json();
    const result = body?.data as PublicCompanySearchResult | undefined;
    return result && Array.isArray(result.items) && result.pagination ? result : null;
  } catch {
    return null;
  }
}

/**
 * A company page's Jobs tab view (5 Dec 2026), as the tab fetches it
 * (CompanyJobsTab): its jobs are in the page's HTML. Dropped with the
 * company's own cache entry when its jobs change. Null when it can't be read:
 * the tab fetches its own.
 */
export async function fetchCompanyJobsTab(
  slug: string,
  q: CompanyJobsQuery,
): Promise<CompanyJobsResult | null> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  const qs = new URLSearchParams(companyJobsParams(q));
  try {
    const res = await fetch(`${apiBase}/public/companies/${encodeURIComponent(slug)}/jobs?${qs}`, {
      headers: serverRenderHeaders(),
      next: { revalidate: 300, tags: [companySlugTag(slug)] },
    });
    if (!res.ok) return null;
    const result = (await res.json())?.data as CompanyJobsResult | undefined;
    return result && Array.isArray(result.items) && result.pagination ? result : null;
  } catch {
    return null;
  }
}

/** A company list's page at an address, as its server page renders it */
export type CompanyListView = ListView<PublicCompanySearchResult>;

/** A company list at an address (lib/list-address.ts `readListView`) */
export function fetchCompanyListView(
  preset: Record<string, string>,
  query: ListQuery,
  canonical: string,
): Promise<CompanyListView> {
  return readListView({
    preset,
    query,
    keys: COMPANY_FILTER_KEYS,
    canonical,
    pageSize: COMPANY_PAGE_SIZE,
    fetchPage: fetchCompanyListPage,
  });
}
