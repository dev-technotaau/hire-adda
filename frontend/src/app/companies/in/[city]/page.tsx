import type { Metadata } from 'next';
import { permanentRedirect } from 'next/navigation';
import PublicLayout from '@/components/layout/PublicLayout';
import PublicCompanyListingShell from '@/components/company-search/PublicCompanyListingShell';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import { breadcrumbSchema, collectionPageSchema, graph } from '@/lib/json-ld';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import { placeForAddress } from '@/lib/company-landing-names';
import { isIndia } from '@/lib/job-slug-resolver';
import { landingWorthIndexing } from '@/lib/landing-index';
import { fetchCompanyTotal } from '@/lib/public-counts';
import { companyLandingItemList } from '@/lib/company-landing-list';

export const revalidate = 300;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ city: string }>;
}): Promise<Metadata> {
  const { city } = await params;
  if (isIndia(city)) return buildMetadata({ title: 'Companies', url: '/companies' });
  // A city, a district ("pune-district") or a state: the API reads the name,
  // as companies give it ("bhubaneswar-odisha" is "Bhubaneswar, Odisha").
  const place = await placeForAddress(city);
  const label = place.label;
  const total = await fetchCompanyTotal({ location: place.filter });
  return buildMetadata({
    title: `Companies in ${label}`,
    description: `Browse companies hiring in ${label}. Filter by industry and size, and view open roles and company profiles on Hire Adda.`,
    url: `/companies/in/${city}`,
    // Thin: out of the index and the sitemap, by the same rule.
    noindex: !landingWorthIndexing(total, null),
  });
}

export default async function CompanyByCityPage({ params }: { params: Promise<{ city: string }> }) {
  const { city } = await params;
  // India is every company: the directory itself.
  if (isIndia(city)) permanentRedirect('/companies');
  const place = await placeForAddress(city);
  const label = place.label;
  // One set of filters for the listing and the ItemList of what it lists first
  const filters = { location: place.filter };

  const jsonLd = graph(
    collectionPageSchema({
      url: `/companies/in/${city}`,
      name: `Companies in ${label} — Hire Adda`,
      description: `Companies hiring in ${label}.`,
      speakableCssSelectors: ['h1', '.hero-subtitle', '[data-speakable]'],
    }),
    breadcrumbSchema([
      { name: 'Home', url: '/' },
      { name: 'Companies', url: '/companies' },
      { name: label, url: `/companies/in/${city}` },
    ]),
    // The companies the page lists first, as /companies names its top ten
    ...(await companyLandingItemList({
      url: `/companies/in/${city}`,
      name: `Companies in ${label}`,
      filters,
    })),
  );

  return (
    <PublicLayout>
      <JsonLd id="jsonld-companies-city" data={jsonLd} />
      <PublicCompanyListingShell
        initialFilters={filters}
        heroH1={`Companies in ${label}`}
        heroSubtitle={`Companies hiring in ${label}`}
        seoIntro={`Hire Adda lists companies hiring in ${label} across IT, sales, marketing, finance, healthcare, manufacturing and more. See each company's open jobs and profile, and apply for free.`}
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
