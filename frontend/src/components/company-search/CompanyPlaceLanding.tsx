import PublicLayout from '@/components/layout/PublicLayout';
import PublicCompanyListingShell from '@/components/company-search/PublicCompanyListingShell';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import { breadcrumbSchema, collectionPageSchema, graph } from '@/lib/json-ld';
import { companyLandingItemList } from '@/lib/company-landing-list';

/**
 * A company landing page for a kind of company in a place: an industry, a
 * category or a collection in a city, a district or a state
 * (/companies/industry/{ind}/in/{place} and the like). The sitemap lists the
 * ones with 5 companies or more (backend listCompanyLandings).
 */
export default async function CompanyPlaceLanding({
  id,
  heading,
  subtitle,
  intro,
  url,
  filters,
  crumbs,
}: {
  id: string;
  heading: string;
  subtitle: string;
  intro: string;
  url: string;
  filters: Record<string, string>;
  /** After Home and Companies */
  crumbs: Array<{ name: string; url: string }>;
}) {
  const jsonLd = graph(
    collectionPageSchema({
      url,
      name: `${heading} — Hire Adda`,
      description: `${subtitle}.`,
      speakableCssSelectors: ['h1', '.hero-subtitle', '[data-speakable]'],
    }),
    breadcrumbSchema([
      { name: 'Home', url: '/' },
      { name: 'Companies', url: '/companies' },
      ...crumbs,
    ]),
    // The companies the page lists first (13 Nov 2026), as /companies names
    // its top ten: the same filters its listing opens with
    ...(await companyLandingItemList({ url, name: heading, filters })),
  );
  return (
    <PublicLayout>
      <JsonLd id={id} data={jsonLd} />
      <PublicCompanyListingShell
        initialFilters={filters}
        heroH1={heading}
        heroSubtitle={subtitle}
        seoIntro={intro}
      />
      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs
            items={[
              { name: 'Companies', href: '/companies' },
              ...crumbs.map((c, i) =>
                i === crumbs.length - 1 ? { name: c.name } : { name: c.name, href: c.url },
              ),
            ]}
            withSchema={false}
          />
        </div>
      </div>
    </PublicLayout>
  );
}
