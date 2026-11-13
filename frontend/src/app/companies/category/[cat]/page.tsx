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

/** The page's listing in the database, by its address. */
const listingSlug = (cat: string) => `companies-${cat.toLowerCase()}`;

/** The heading: the listing's own where it has one, else one from the address. */
async function pageHeading(cat: string): Promise<string> {
  const row = await fetchCuratedListing(listingSlug(cat));
  return row?.heroH1 || `${displayName(cat)} Companies`;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ cat: string }>;
}): Promise<Metadata> {
  const { cat } = await params;
  const slug = listingSlug(cat);
  const [heading, { counts, allCompanies }] = await Promise.all([
    pageHeading(cat),
    fetchCuratedCounts([slug]),
  ]);
  return buildMetadata({
    title: heading,
    description: `Browse ${heading} hiring in India on Hire Adda, with their open roles and company profiles.`,
    url: `/companies/category/${cat}`,
    // Thin, or nearly every company under another name: out of the index and the sitemap.
    noindex: !landingWorthIndexing(counts[slug] ?? null, allCompanies),
  });
}

export default async function CompanyCategoryPage({
  params,
}: {
  params: Promise<{ cat: string }>;
}) {
  const { cat } = await params;
  const heading = await pageHeading(cat);
  // One set of filters for the listing and the ItemList of what it lists first
  const filters = { curated: listingSlug(cat) };

  const jsonLd = graph(
    collectionPageSchema({
      url: `/companies/category/${cat}`,
      name: `${heading} — Hire Adda`,
      description: `${heading} hiring in India.`,
      speakableCssSelectors: ['h1', '.hero-subtitle', '[data-speakable]'],
    }),
    breadcrumbSchema([
      { name: 'Home', url: '/' },
      { name: 'Companies', url: '/companies' },
      { name: heading, url: `/companies/category/${cat}` },
    ]),
    // The companies the page lists first, as /companies names its top ten
    ...(await companyLandingItemList({
      url: `/companies/category/${cat}`,
      name: heading,
      filters,
    })),
  );

  return (
    <PublicLayout>
      <JsonLd id="jsonld-companies-category" data={jsonLd} />
      <PublicCompanyListingShell
        initialFilters={filters}
        heroH1={heading}
        heroSubtitle="Companies hiring across India"
        seoIntro={`Hire Adda lists ${heading} hiring across India. Browse their open jobs and company profiles, and apply for free. Filter by location and company size to narrow the results.`}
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
