import JsonLd from '@/components/seo/JsonLd';
import { collectionPageSchema, graph, itemListSchema } from '@/lib/json-ld';
import VendorsDirectory from './VendorsDirectory';
import { serverRenderHeaders } from '@/lib/server-api';

/**
 * /vendors — the directory of recruitment partners.
 *
 * The directory itself is a client page (VendorsDirectory: search, filters,
 * leads). This server wrapper (13 Nov 2026) puts its structured data in the
 * page HTML: the page as a CollectionPage, and the vendors it opens on (the
 * first page, no search) as an ItemList, as /companies lists its companies.
 * Its BreadcrumbList comes from the directory's own breadcrumbs.
 */

/** The directory's first page size (`size` in VendorsDirectory) */
const FIRST_PAGE_SIZE = 30;

interface VendorListItem {
  slug?: string | null;
  businessName?: string | null;
}

/** The vendors the directory opens on, or none when they can't be read */
async function fetchFirstVendors(): Promise<{
  items: Array<{ slug: string; businessName: string }>;
  total: number | null;
}> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  try {
    const res = await fetch(`${apiBase}/vendors?page=1&limit=${FIRST_PAGE_SIZE}`, {
      headers: serverRenderHeaders(),
      next: { revalidate: 300 },
    });
    if (!res.ok) return { items: [], total: null };
    const data = (await res.json())?.data;
    const items: VendorListItem[] = Array.isArray(data?.items) ? data.items : [];
    const total = Number(data?.pagination?.total);
    return {
      items: items
        .filter((v): v is { slug: string; businessName: string } =>
          Boolean(v.slug && v.businessName),
        )
        .map((v) => ({ slug: v.slug, businessName: v.businessName })),
      total: Number.isFinite(total) ? total : null,
    };
  } catch {
    return { items: [], total: null };
  }
}

export default async function VendorsPage() {
  const { items, total } = await fetchFirstVendors();
  const jsonLd = graph(
    collectionPageSchema({
      url: '/vendors',
      name: 'Recruitment Partners — Hire Adda',
      description:
        'Find vetted staffing agencies and recruitment consultants by service, industry and location on Hire Adda.',
      ...(total != null ? { numberOfItems: total } : {}),
    }),
    ...(items.length > 0
      ? [
          itemListSchema({
            url: '/vendors',
            name: 'Recruitment partners on Hire Adda',
            items: items.map((v) => ({ url: `/vendors/${v.slug}`, name: v.businessName })),
          }),
        ]
      : []),
  );
  return (
    <>
      <JsonLd id="jsonld-vendors" data={jsonLd} />
      <VendorsDirectory />
    </>
  );
}
