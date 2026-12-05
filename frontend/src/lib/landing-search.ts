import { serverRenderHeaders } from '@/lib/server-api';
import {
  JOB_FILTER_KEYS,
  JOB_PAGE_SIZE,
  readListView,
  type ListQuery,
  type ListView,
} from '@/lib/list-address';
import type { PublicJobSearchResult } from '@/services/public-jobs.service';

/** A job as a landing page's server-rendered list shows it. */
export interface PublicJobListItem {
  id: string;
  slug?: string | null;
  title: string;
  company?: { companyName?: string | null } | null;
  /** NOINDEX: an external job search engines may not index yet */
  seoMode?: string | null;
}

const apiBase = () =>
  process.env.BACKEND_INTERNAL_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:5000/api/v1';

/** A landing page's first jobs, for its crawlable list and its ItemList markup. */
export async function fetchTopJobsForPreset(
  preset: Record<string, string>,
  limit = 10,
): Promise<PublicJobListItem[]> {
  const qs = new URLSearchParams({ limit: String(limit), page: '1', ...preset });
  try {
    // A server render: not held to the guest cap (lib/server-api.ts).
    const res = await fetch(`${apiBase()}/public/jobs?${qs.toString()}`, {
      headers: serverRenderHeaders(),
      next: { revalidate: 300 },
    });
    if (!res.ok) return [];
    const body = await res.json();
    return (body?.data?.items ?? []) as PublicJobListItem[];
  } catch {
    return [];
  }
}

/**
 * A page of a job list as the browser's list fetches it (5 Dec 2026): the
 * same filters and page size, so the list shows it as its first view
 * (PublicJobListingShell `initialResults`) and its jobs are in the page's
 * HTML. Null when it couldn't be read: the list then fetches it itself.
 */
export async function fetchJobListPage(
  filters: Record<string, string>,
  page: number,
): Promise<PublicJobSearchResult | null> {
  const qs = new URLSearchParams({
    ...filters,
    page: String(page),
    limit: String(JOB_PAGE_SIZE),
  });
  try {
    const res = await fetch(`${apiBase()}/public/jobs?${qs.toString()}`, {
      headers: serverRenderHeaders(),
      next: { revalidate: 300 },
    });
    if (!res.ok) return null;
    const body = await res.json();
    const result = body?.data as PublicJobSearchResult | undefined;
    return result && Array.isArray(result.items) && result.pagination ? result : null;
  } catch {
    return null;
  }
}

/** A job list's page at an address, as its server page renders it */
export type JobListView = ListView<PublicJobSearchResult>;

/**
 * A job list at an address (lib/list-address.ts `readListView`): /jobs, a
 * landing page, a company's job pages.
 */
export function fetchJobListView(
  preset: Record<string, string>,
  query: ListQuery,
  canonical: string,
): Promise<JobListView> {
  return readListView({
    preset,
    query,
    keys: JOB_FILTER_KEYS,
    canonical,
    pageSize: JOB_PAGE_SIZE,
    fetchPage: fetchJobListPage,
  });
}

/**
 * The preset's job count, or null when it couldn't be read. `landingCounts`
 * counts external jobs only where their source allows landing counts: the
 * number that decides whether the page is thin (and noindex).
 */
export async function fetchTotalForPreset(
  preset: Record<string, string>,
  surface?: 'landingCounts',
): Promise<number | null> {
  const qs = new URLSearchParams({
    limit: '1',
    page: '1',
    ...preset,
    ...(surface ? { surface } : {}),
  });
  try {
    // The real total: a guest's is capped at 30 (lib/server-api.ts).
    const res = await fetch(`${apiBase()}/public/jobs?${qs.toString()}`, {
      headers: serverRenderHeaders(),
      next: { revalidate: 300 },
    });
    if (!res.ok) return null;
    const body = await res.json();
    const total = Number(body?.data?.pagination?.total);
    return Number.isFinite(total) ? total : null;
  } catch {
    return null;
  }
}
