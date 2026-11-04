import { serverRenderHeaders } from '@/lib/server-api';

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
