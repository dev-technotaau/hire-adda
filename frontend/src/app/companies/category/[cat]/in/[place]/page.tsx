import type { Metadata } from 'next';
import { permanentRedirect } from 'next/navigation';
import CompanyPlaceLanding from '@/components/company-search/CompanyPlaceLanding';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import { placeForAddress } from '@/lib/company-landing-names';
import { displayName, isIndia } from '@/lib/job-slug-resolver';
import { landingWorthIndexing } from '@/lib/landing-index';
import { fetchCompanyTotal } from '@/lib/public-counts';

export const revalidate = 300;

type Params = { params: Promise<{ cat: string; place: string }> };

/** The page's listing in the database, by its address. */
const listingSlug = (cat: string) => `companies-${cat.toLowerCase()}`;

/** A company category's companies in a city, a district ("pune-district") or a state. */
export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { cat, place } = await params;
  if (isIndia(place)) {
    return buildMetadata({
      title: `${displayName(cat)} Companies`,
      url: `/companies/category/${cat}`,
    });
  }
  // The place as companies give it: "bhubaneswar-odisha" is "Bhubaneswar, Odisha"
  const at = await placeForAddress(place);
  const heading = `${displayName(cat)} Companies in ${at.label}`;
  const total = await fetchCompanyTotal({ curated: listingSlug(cat), location: at.filter });
  return buildMetadata({
    title: heading,
    description: `Browse ${heading} on Hire Adda, with their open roles and company profiles.`,
    url: `/companies/category/${cat}/in/${place}`,
    // Thin: out of the index and the sitemap, by the same rule.
    noindex: !landingWorthIndexing(total, null),
  });
}

export default async function CategoryCompaniesInPlacePage({ params }: Params) {
  const { cat, place } = await params;
  // India is every company: the category's own page.
  if (isIndia(place)) permanentRedirect(`/companies/category/${cat}`);
  const at = await placeForAddress(place);
  const where = at.label;
  const heading = `${displayName(cat)} Companies in ${where}`;
  return (
    <CompanyPlaceLanding
      id="jsonld-companies-category-place"
      heading={heading}
      subtitle={`${displayName(cat)} companies hiring in ${where}`}
      intro={`Hire Adda lists ${heading} hiring now. Browse their open jobs and company profiles, and apply for free. Filter by company size to narrow the results.`}
      url={`/companies/category/${cat}/in/${place}`}
      filters={{ curated: listingSlug(cat), location: at.filter }}
      crumbs={[
        { name: `${displayName(cat)} Companies`, url: `/companies/category/${cat}` },
        { name: where, url: `/companies/category/${cat}/in/${place}` },
      ]}
    />
  );
}
