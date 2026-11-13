import { EMPLOYERS_SEARCH_TAG } from '@/lib/cache-tags';
import { itemListSchema } from '@/lib/json-ld';
import { serverRenderHeaders } from '@/lib/server-api';

/**
 * The companies a company landing page lists first, as an ItemList for its
 * JSON-LD (13 Nov 2026), the way /companies lists its top ten. The landing's
 * list itself loads in the browser (PublicCompanyListingShell); this asks the
 * same directory search with the same filters, server-side, so the markup is in
 * the page HTML.
 */

/** How many companies the ItemList names: the first ten, as on /companies */
const LIST_SIZE = 10;

/**
 * The first companies a directory search finds, in the directory's order. None
 * when they can't be read, so a page goes without the list rather than fail.
 */
export async function fetchFirstCompanies(
  filters: Record<string, string>,
  limit = LIST_SIZE,
): Promise<Array<{ slug: string; companyName: string }>> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  const qs = new URLSearchParams({ ...filters, limit: String(limit), page: '1' });
  try {
    // A server render, as /companies: the guest cap doesn't apply. The tag
    // drops it from every pod's cache when a company is added or changes.
    const res = await fetch(`${apiBase}/public/companies?${qs.toString()}`, {
      headers: serverRenderHeaders(),
      next: { revalidate: 300, tags: [EMPLOYERS_SEARCH_TAG] },
    });
    if (!res.ok) return [];
    const items: unknown = (await res.json())?.data?.items;
    if (!Array.isArray(items)) return [];
    return items
      .filter(
        (c): c is { slug: string; companyName: string } =>
          typeof c?.slug === 'string' && c.slug !== '' && typeof c?.companyName === 'string',
      )
      .map((c) => ({ slug: c.slug, companyName: c.companyName }));
  } catch {
    return [];
  }
}

/**
 * The landing's ItemList, ready to spread into its `graph(...)`: one entry,
 * or none when the search finds no company (a thin page names nothing).
 */
export async function companyLandingItemList(input: {
  /** The landing page's own path */
  url: string;
  /** The list's name: the page's heading */
  name: string;
  /** The same filters the page gives its listing (`initialFilters`) */
  filters: Record<string, string>;
}): Promise<Array<ReturnType<typeof itemListSchema>>> {
  const companies = await fetchFirstCompanies(input.filters);
  if (companies.length === 0) return [];
  return [
    itemListSchema({
      url: input.url,
      name: input.name,
      items: companies.map((c) => ({ url: `/companies/${c.slug}`, name: c.companyName })),
    }),
  ];
}
