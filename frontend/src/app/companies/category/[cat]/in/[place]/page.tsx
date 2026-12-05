import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import CompanyLanding from '@/components/company-search/CompanyLanding';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import { placeForAddress } from '@/lib/company-landing-names';
import { fetchCompanyListView } from '@/lib/company-list';
import { displayName, isIndia } from '@/lib/job-slug-resolver';
import { landingWorthIndexing } from '@/lib/landing-index';
import { pagedListMeta } from '@/lib/list-address';
import { fetchCompanyTotal } from '@/lib/public-counts';

export const revalidate = 300;

type Params = {
  params: Promise<{ cat: string; place: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** The page's listing in the database, by its address. */
const listingSlug = (cat: string) => `companies-${cat.toLowerCase()}`;

/** A company category's companies in a city, a district ("pune-district") or a state. */
export async function generateMetadata({ params, searchParams }: Params): Promise<Metadata> {
  const [{ cat, place }, sp] = await Promise.all([params, searchParams]);
  if (isIndia(place)) {
    return buildMetadata({
      title: `${displayName(cat)} Companies`,
      url: `/companies/category/${cat}`,
    });
  }
  // The place as companies give it: "bhubaneswar-odisha" is "Bhubaneswar, Odisha"
  const at = await placeForAddress(place);
  const heading = `${displayName(cat)} Companies in ${at.label}`;
  const filters = { curated: listingSlug(cat), location: at.filter };
  const [total, view] = await Promise.all([
    fetchCompanyTotal(filters),
    fetchCompanyListView(filters, sp, `/companies/category/${cat}/in/${place}`),
  ]);
  if (view.missing) notFound();
  return buildMetadata({
    ...pagedListMeta(view, {
      title: heading,
      description: `Browse ${heading} on Hire Adda, with their open roles and company profiles.`,
    }),
    // Thin: out of the index and the sitemap, by the same rule.
    noindex: !landingWorthIndexing(total, null),
  });
}

export default async function CategoryCompaniesInPlacePage({ params, searchParams }: Params) {
  const [{ cat, place }, sp] = await Promise.all([params, searchParams]);
  // India is every company: the category's own page.
  if (isIndia(place)) permanentRedirect(`/companies/category/${cat}`);
  const at = await placeForAddress(place);
  const where = at.label;
  const heading = `${displayName(cat)} Companies in ${where}`;
  return (
    <CompanyLanding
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
      query={sp}
      names={{ kind: `${displayName(cat)} companies`, place: where }}
    />
  );
}
