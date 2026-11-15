import { companySlugTag } from '@/lib/cache-tags';
import type { PublicCompanyDetailResult } from '@/services/public-companies.service';
import { serverRenderHeaders } from '@/lib/server-api';

/**
 * The company, or null when the API says it doesn't exist (the page's 404).
 * Any other failure throws: an error page, which visitors and crawlers take
 * as temporary, rather than "not found" for a company that exists. The tag
 * shares the result between pods and drops it when the company or one of its
 * jobs changes (cache-handler.cjs).
 */
export async function fetchCompanyBySlug(slug: string): Promise<PublicCompanyDetailResult | null> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  const res = await fetch(`${apiBase}/public/companies/${encodeURIComponent(slug)}`, {
    headers: serverRenderHeaders(),
    next: { revalidate: 300, tags: [companySlugTag(slug)] },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Company "${slug}": the API answered ${res.status}`);
  const body = await res.json();
  return body?.data ?? null;
}
