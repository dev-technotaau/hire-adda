import type { Metadata } from 'next';
import Link from 'next/link';
import { permanentRedirect } from 'next/navigation';
import PublicLayout from '@/components/layout/PublicLayout';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import { breadcrumbSchema, collectionPageSchema, graph } from '@/lib/json-ld';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import { isIndia, placeName } from '@/lib/job-slug-resolver';
import { landingWorthIndexing } from '@/lib/landing-index';
import type { VendorPublicCard } from '@/services/vendor.service';
import { serverRenderHeaders } from '@/lib/server-api';
import LinkGroupsNav from '@/components/seo/LinkGroupsNav';
import { withLongTail } from '@/lib/long-tail';
import { fetchVendorPlaceLinks } from '@/lib/site-lists';

export const revalidate = 300;

type Params = { params: Promise<{ place: string }> };

/** The most vendors the page lists; the directory pages through the rest. */
const PAGE_LIMIT = 50;

/**
 * Recruitment partners covering a place: a city, a district ("pune-district")
 * or a state, as the vendors name the places they cover (backend
 * vendor.service listPublicVendors). "Pan India" vendors are on the directory
 * itself. The sitemap lists every place with a vendor or more (owner decision,
 * 4 Nov 2026).
 */
async function fetchVendorsIn(
  where: string,
): Promise<{ items: VendorPublicCard[]; total: number | null }> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  const qs = new URLSearchParams({ location: where, limit: String(PAGE_LIMIT), page: '1' });
  try {
    const res = await fetch(`${apiBase}/vendors?${qs.toString()}`, {
      headers: serverRenderHeaders(),
      next: { revalidate: 300 },
    });
    if (!res.ok) return { items: [], total: null };
    const data = (await res.json())?.data;
    const total = Number(data?.pagination?.total);
    return {
      items: (data?.items ?? []) as VendorPublicCard[],
      total: Number.isFinite(total) ? total : null,
    };
  } catch {
    return { items: [], total: null };
  }
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { place } = await params;
  if (isIndia(place)) return buildMetadata({ title: 'Recruitment Partners', url: '/vendors' });
  const where = placeName(place);
  const { total } = await fetchVendorsIn(where);
  return buildMetadata({
    title: `Recruitment Agencies in ${where}`,
    description: `Staffing agencies and recruitment consultants covering ${where}, by service and industry, on Hire Adda.`,
    url: `/vendors/in/${place}`,
    // Thin: out of the index and the sitemap, by the same rule.
    noindex: !landingWorthIndexing(total, null),
  });
}

export default async function VendorsInPlacePage({ params }: Params) {
  const { place } = await params;
  // India is every vendor: the directory itself.
  if (isIndia(place)) permanentRedirect('/vendors');
  const where = placeName(place);
  const url = `/vendors/in/${place}`;
  const [{ items, total }, placeLinks] = await Promise.all([
    fetchVendorsIn(where),
    fetchVendorPlaceLinks(),
  ]);
  const heading = `Recruitment Agencies in ${where}`;
  // The other places recruitment partners cover (5 Dec 2026): these pages
  // were linked from nowhere on the site
  const otherPlaces = withLongTail(
    (placeLinks ?? []).filter((l) => l.href !== url),
    24,
    url,
  ).map(({ href, label }) => ({ href, label }));

  const jsonLd = graph(
    collectionPageSchema({
      url,
      name: `${heading} — Hire Adda`,
      description: `Recruitment partners covering ${where}.`,
      numberOfItems: items.length,
      speakableCssSelectors: ['h1', '[data-speakable]'],
    }),
    breadcrumbSchema([
      { name: 'Home', url: '/' },
      { name: 'Recruitment Partners', url: '/vendors' },
      { name: where, url },
    ]),
  );

  return (
    <PublicLayout>
      <JsonLd id="jsonld-vendors-place" data={jsonLd} />
      <div className="bg-white">
        <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
          <h1 className="text-2xl font-bold text-[var(--text)] sm:text-3xl">{heading}</h1>
          <p data-speakable className="mt-2 max-w-3xl text-[var(--text-secondary)]">
            Staffing agencies and recruitment consultants that cover {where}, with the services and
            industries they work in. Send a requirement to the ones that fit, or search the whole
            directory.
          </p>

          {items.length === 0 ? (
            <p className="mt-8 text-[var(--text-secondary)]">
              No recruitment partner names {where} yet.{' '}
              <Link
                href="/vendors"
                className="text-primary hover:underline focus-visible:underline"
              >
                Browse every recruitment partner
              </Link>
              .
            </p>
          ) : (
            <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((vendor) => (
                <li
                  key={vendor.id}
                  className="rounded-lg border border-[var(--border)] p-4 transition-colors hover:border-[var(--primary)]"
                >
                  <Link
                    href={`/vendors/${vendor.slug}`}
                    className="font-semibold text-[var(--text)] hover:text-[var(--primary)] focus-visible:text-[var(--primary)]"
                  >
                    {vendor.businessName}
                  </Link>
                  {vendor.isVerified ? (
                    <span className="ml-2 text-xs text-[var(--text-muted)]">Verified</span>
                  ) : null}
                  {vendor.services.length > 0 ? (
                    <p className="mt-1 text-sm text-[var(--text-secondary)]">
                      {vendor.services.slice(0, 4).join(' · ')}
                    </p>
                  ) : null}
                  {vendor.locations.length > 0 ? (
                    <p className="mt-1 text-xs text-[var(--text-muted)]">
                      {vendor.locations.slice(0, 4).join(', ')}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}

          {total !== null && total > items.length ? (
            <p className="mt-6 text-sm">
              <Link
                href={`/vendors?location=${encodeURIComponent(where)}`}
                className="text-primary hover:underline focus-visible:underline"
              >
                See all {total} recruitment partners in {where}
              </Link>
            </p>
          ) : null}
        </div>
      </div>
      <LinkGroupsNav
        label="Recruitment agencies in other places"
        groups={[{ heading: 'Recruitment agencies in other places', links: otherPlaces }]}
      />
      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs
            items={[{ name: 'Recruitment Partners', href: '/vendors' }, { name: where }]}
            withSchema={false}
          />
        </div>
      </div>
    </PublicLayout>
  );
}
