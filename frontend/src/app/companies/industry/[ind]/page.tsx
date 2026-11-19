import type { Metadata } from 'next';
import PublicLayout from '@/components/layout/PublicLayout';
import PublicCompanyListingShell from '@/components/company-search/PublicCompanyListingShell';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import { breadcrumbSchema, collectionPageSchema, graph } from '@/lib/json-ld';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import { industryForAddress } from '@/lib/company-landing-names';
import { landingWorthIndexing } from '@/lib/landing-index';
import { fetchCompanyTotal } from '@/lib/public-counts';
import { companyLandingItemList } from '@/lib/company-landing-list';

export const revalidate = 300;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ ind: string }>;
}): Promise<Metadata> {
  const { ind } = await params;
  // The industry as companies give it: "oil-and-energy" is "Oil & Energy"
  const industry = await industryForAddress(ind);
  const label = industry.label;
  const total = await fetchCompanyTotal({ industry: industry.filter });
  return buildMetadata({
    title: `${label} Industry Companies`,
    description: `Discover ${label} companies hiring in India. View their open roles and company profiles on Hire Adda.`,
    url: `/companies/industry/${ind}`,
    // Thin: out of the index and the sitemap, by the same rule.
    noindex: !landingWorthIndexing(total, null),
  });
}

export default async function CompanyByIndustryPage({
  params,
}: {
  params: Promise<{ ind: string }>;
}) {
  const { ind } = await params;
  const industry = await industryForAddress(ind);
  const label = industry.label;
  // One set of filters for the listing and the ItemList of what it lists first
  const filters = { industry: industry.filter };

  const jsonLd = graph(
    collectionPageSchema({
      url: `/companies/industry/${ind}`,
      name: `${label} Industry Companies — Hire Adda`,
      description: `${label} companies hiring across India.`,
      speakableCssSelectors: ['h1', '.hero-subtitle', '[data-speakable]'],
    }),
    breadcrumbSchema([
      { name: 'Home', url: '/' },
      { name: 'Companies', url: '/companies' },
      { name: label, url: `/companies/industry/${ind}` },
    ]),
    // The companies the page lists first, as /companies names its top ten
    ...(await companyLandingItemList({
      url: `/companies/industry/${ind}`,
      name: `${label} Industry Companies`,
      filters,
    })),
  );

  return (
    <PublicLayout>
      <JsonLd id="jsonld-companies-industry" data={jsonLd} />
      <PublicCompanyListingShell
        initialFilters={filters}
        heroH1={`${label} Industry Companies`}
        heroSubtitle={`${label} companies hiring across India`}
        seoIntro={`Browse ${label} companies on Hire Adda. See each company's open jobs and profile, and apply for free. Filter by location and size to find the right fit.`}
      />

      {/* Breadcrumbs — bottom placement. Schema already in JsonLd. */}
      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs
            items={[{ name: 'Companies', href: '/companies' }, { name: label }]}
            withSchema={false}
          />
        </div>
      </div>
    </PublicLayout>
  );
}
