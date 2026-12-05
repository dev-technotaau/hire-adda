import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import CompanyLanding from '@/components/company-search/CompanyLanding';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import { displayName } from '@/lib/job-slug-resolver';
import { fetchCompanyListView } from '@/lib/company-list';
import { landingWorthIndexing } from '@/lib/landing-index';
import { pagedListMeta } from '@/lib/list-address';
import { fetchCuratedCounts, fetchCuratedListing } from '@/services/curated.service';

export const revalidate = 300;

type Params = {
  params: Promise<{ cat: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** The page's listing in the database, by its address. */
const listingSlug = (cat: string) => `companies-${cat.toLowerCase()}`;

/** The heading: the listing's own where it has one, else one from the address. */
async function pageHeading(cat: string): Promise<string> {
  const row = await fetchCuratedListing(listingSlug(cat));
  return row?.heroH1 || `${displayName(cat)} Companies`;
}

export async function generateMetadata({ params, searchParams }: Params): Promise<Metadata> {
  const [{ cat }, sp] = await Promise.all([params, searchParams]);
  const slug = listingSlug(cat);
  const url = `/companies/category/${cat}`;
  const [heading, { counts, allCompanies }, view] = await Promise.all([
    pageHeading(cat),
    fetchCuratedCounts([slug]),
    fetchCompanyListView({ curated: slug }, sp, url),
  ]);
  if (view.missing) notFound();
  return buildMetadata({
    ...pagedListMeta(view, {
      title: heading,
      description: `Browse ${heading} hiring in India on Hire Adda, with their open roles and company profiles.`,
    }),
    // Thin, or nearly every company under another name: out of the index and the sitemap.
    noindex: !landingWorthIndexing(counts[slug] ?? null, allCompanies),
  });
}

export default async function CompanyCategoryPage({ params, searchParams }: Params) {
  const [{ cat }, sp] = await Promise.all([params, searchParams]);
  const heading = await pageHeading(cat);
  const url = `/companies/category/${cat}`;
  return (
    <CompanyLanding
      id="jsonld-companies-category"
      heading={heading}
      subtitle="Companies hiring across India"
      description={`${heading} hiring in India.`}
      intro={`Hire Adda lists ${heading} hiring across India. Browse their open jobs and company profiles, and apply for free. Filter by location and company size to narrow the results.`}
      url={url}
      filters={{ curated: listingSlug(cat) }}
      crumbs={[{ name: heading, url }]}
      query={sp}
      names={{ kind: heading }}
    />
  );
}
