import { serverRenderHeaders } from '@/lib/server-api';

/**
 * How many companies a directory search finds, for a landing page's robots tag: the real
 * total, as a guest's is capped (lib/server-api.ts). Null when it can't be read.
 */
export async function fetchCompanyTotal(search: Record<string, string>): Promise<number | null> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  const qs = new URLSearchParams({ limit: '1', page: '1', ...search });
  try {
    const res = await fetch(`${apiBase}/public/companies?${qs.toString()}`, {
      headers: serverRenderHeaders(),
      next: { revalidate: 300 },
    });
    if (!res.ok) return null;
    const total = Number((await res.json())?.data?.pagination?.total);
    return Number.isFinite(total) ? total : null;
  } catch {
    return null;
  }
}

/**
 * The counts behind the homepage's impact section (`GET /public/stats`, kept for 10 minutes),
 * for other server-rendered pages: live jobs, and every company the directory lists, whether
 * verified, unverified or unclaimed. Null when they can't be read, so that a page can say its
 * line without a number rather than say 0.
 */
export async function fetchPublicCounts(): Promise<{
  activeJobs?: number;
  companies?: number;
} | null> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  try {
    const res = await fetch(`${apiBase}/public/stats`, { next: { revalidate: 600 } });
    if (!res.ok) return null;
    const body = await res.json();
    return body?.data ?? null;
  } catch {
    return null;
  }
}
