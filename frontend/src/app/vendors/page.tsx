import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import JsonLd from '@/components/seo/JsonLd';
import { generateMetadata as buildMetadata, PaginationLinks } from '@/components/common/SEO';
import { collectionPageSchema, graph, itemListSchema } from '@/lib/json-ld';
import { listPageHref } from '@/lib/list-address';
import {
  fetchVendorList,
  vendorListQuery,
  type VendorListQuery,
  type VendorListResult,
} from '@/lib/vendor-public';
import VendorsDirectory from './VendorsDirectory';
import { fetchVendorPlaceLinks } from '@/lib/site-lists';

/**
 * /vendors — the directory of recruitment partners.
 *
 * The directory itself is a client page (VendorsDirectory: search, filters,
 * leads). This server wrapper puts its structured data in the page HTML (13
 * Nov 2026): the page as a CollectionPage, and the vendors it lists as an
 * ItemList, as /companies lists its companies. Since 5 Dec 2026 it reads the
 * list for its address too, which the directory shows first, so its vendors
 * and their links are in the HTML; each page of the list is a page of its
 * own, a search or a filter a view of the directory. Its BreadcrumbList comes
 * from the directory's own breadcrumbs.
 */

type PageQuery = Record<string, string | string[] | undefined>;

const ABOUT =
  'Find vetted staffing agencies and recruitment consultants by service, industry and location on Hire Adda.';

/** The directory at an address: its list, and the address search engines credit */
async function directoryView(query: PageQuery) {
  const q = vendorListQuery(query);
  const list = await fetchVendorList(q);
  // A search, a service, a place or a page size: a view of the directory
  const filtered = Boolean(q.q || q.service || q.location || query.size);
  const lastPage = list ? Math.max(1, list.pagination.pages) : null;
  return {
    q,
    list,
    filtered,
    lastPage,
    pageUrl: filtered ? '/vendors' : listPageHref('/vendors', q.page),
    // The directory past its last page: no such page
    missing: !filtered && lastPage !== null && q.page > lastPage,
  };
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<PageQuery>;
}): Promise<Metadata> {
  const view = await directoryView(await searchParams);
  if (view.missing) notFound();
  const page = view.q.page;
  const later = page > 1 && !view.filtered;
  const ofPages = view.lastPage ? ` of ${view.lastPage}` : '';
  return buildMetadata({
    title: later ? `Recruitment Partners — Page ${page}${ofPages}` : 'Recruitment Partners',
    description: later ? `Page ${page}${ofPages}: ${ABOUT}` : ABOUT,
    url: view.pageUrl,
  });
}

export default async function VendorsPage({ searchParams }: { searchParams: Promise<PageQuery> }) {
  const [view, placeLinks] = await Promise.all([
    directoryView(await searchParams),
    // The places recruitment partners cover, each a page (5 Dec 2026: linked from nowhere)
    fetchVendorPlaceLinks(),
  ]);
  if (view.missing) notFound();
  const { q, list, filtered, lastPage, pageUrl } = view;
  const items = (list?.items ?? []).filter((v) => v.slug && v.businessName);
  const prev = !filtered && q.page > 1 ? listPageHref('/vendors', q.page - 1) : undefined;
  const next =
    !filtered && lastPage !== null && q.page < lastPage
      ? listPageHref('/vendors', q.page + 1)
      : undefined;
  const jsonLd = graph(
    collectionPageSchema({
      url: pageUrl,
      name: 'Recruitment Partners — Hire Adda',
      description: ABOUT,
      ...(list ? { numberOfItems: list.pagination.total } : {}),
    }),
    ...(items.length > 0
      ? [
          itemListSchema({
            url: pageUrl,
            name: 'Recruitment partners on Hire Adda',
            items: items.map((v) => ({ url: `/vendors/${v.slug}`, name: v.businessName })),
          }),
        ]
      : []),
  );
  const initial: { query: VendorListQuery; result: VendorListResult } | undefined =
    list && (lastPage === null || q.page <= lastPage) ? { query: q, result: list } : undefined;
  return (
    <>
      <JsonLd id="jsonld-vendors" data={jsonLd} />
      <PaginationLinks prev={prev} next={next} />
      <VendorsDirectory
        initial={initial}
        placeLinks={(placeLinks ?? []).slice(0, 36).map(({ href, label }) => ({ href, label }))}
      />
    </>
  );
}
