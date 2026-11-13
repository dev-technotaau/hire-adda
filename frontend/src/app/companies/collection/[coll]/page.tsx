import type { Metadata } from 'next';
import PublicLayout from '@/components/layout/PublicLayout';
import PublicCompanyListingShell from '@/components/company-search/PublicCompanyListingShell';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import { breadcrumbSchema, collectionPageSchema, graph } from '@/lib/json-ld';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import { displayName } from '@/lib/job-slug-resolver';
import { landingWorthIndexing } from '@/lib/landing-index';
import { fetchCuratedCounts, fetchCuratedListing } from '@/services/curated.service';
import { companyLandingItemList } from '@/lib/company-landing-list';

export const revalidate = 300;

/** The heading: the listing's own where it has one, else one from the address. */
async function pageHeading(coll: string): Promise<string> {
  const row = await fetchCuratedListing(coll.toLowerCase());
  return row?.heroH1 || displayName(coll);
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ coll: string }>;
}): Promise<Metadata> {
  const { coll } = await params;
  const slug = coll.toLowerCase();
  const [heading, { counts, allCompanies }] = await Promise.all([
    pageHeading(coll),
    fetchCuratedCounts([slug]),
  ]);
  return buildMetadata({
    title: heading,
    description: `${heading} on Hire Adda: see their open jobs and company profiles, and apply for free.`,
    url: `/companies/collection/${coll}`,
    // Thin, or nearly every company under another name: out of the index and the sitemap.
    noindex: !landingWorthIndexing(counts[slug] ?? null, allCompanies),
  });
}

export default async function CompanyByCollectionPage({
  params,
}: {
  params: Promise<{ coll: string }>;
}) {
  const { coll } = await params;
  const heading = await pageHeading(coll);
  // One set of filters for the listing and the ItemList of what it lists first
  const filters = { curated: coll.toLowerCase() };

  const jsonLd = graph(
    collectionPageSchema({
      url: `/companies/collection/${coll}`,
      name: `${heading} — Hire Adda`,
      description: `${heading} on Hire Adda.`,
      speakableCssSelectors: ['h1', '.hero-subtitle', '[data-speakable]'],
    }),
    breadcrumbSchema([
      { name: 'Home', url: '/' },
      { name: 'Companies', url: '/companies' },
      { name: heading, url: `/companies/collection/${coll}` },
    ]),
    // The companies the page lists first, as /companies names its top ten
    ...(await companyLandingItemList({
      url: `/companies/collection/${coll}`,
      name: heading,
      filters,
    })),
  );

  return (
    <PublicLayout>
      <JsonLd id="jsonld-companies-collection" data={jsonLd} />
      <PublicCompanyListingShell
        initialFilters={filters}
        heroH1={heading}
        heroSubtitle="Companies on Hire Adda"
        seoIntro={`Browse ${heading} on Hire Adda. See each company's open jobs and profile, and apply for free. Filter by location and company size to narrow the results.`}
      />

      {/* Breadcrumbs — bottom placement. Schema already in JsonLd. */}
      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs
            items={[{ name: 'Companies', href: '/companies' }, { name: heading }]}
            withSchema={false}
          />
        </div>
      </div>
    </PublicLayout>
  );
}
