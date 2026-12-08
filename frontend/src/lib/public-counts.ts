import { readPublicCounts, type PublicCounts } from '@/lib/public-count-text';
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
 * The site's counts (`GET /public/stats`, kept for 10 minutes): live jobs, every company the
 * directory lists (verified, unverified or unclaimed), and the cities and job roles with open
 * jobs. The homepage's hero and impact band, About's numbers and the job, company and community
 * pages' lines read them here. Null when they can't be read, and a count missing from the
 * answer is left out (lib/public-count-text.ts), so that a page can say its line without a
 * number rather than say 0.
 */
export async function fetchPublicCounts(): Promise<PublicCounts | null> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  try {
    const res = await fetch(`${apiBase}/public/stats`, {
      // With the server-render pass, as every page render's call has (lib/server-api.ts):
      // without it the API counted these calls against the pod's address like a visitor's,
      // and a refused one left the line without its number (8 Dec 2026)
      headers: serverRenderHeaders(),
      next: { revalidate: 600 },
    });
    if (!res.ok) return null;
    return readPublicCounts((await res.json())?.data);
  } catch {
    return null;
  }
}
