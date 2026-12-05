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
  params: Promise<{ coll: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** The heading: the listing's own where it has one, else one from the address. */
async function pageHeading(coll: string): Promise<string> {
  const row = await fetchCuratedListing(coll.toLowerCase());
  return row?.heroH1 || displayName(coll);
}

export async function generateMetadata({ params, searchParams }: Params): Promise<Metadata> {
  const [{ coll }, sp] = await Promise.all([params, searchParams]);
  const slug = coll.toLowerCase();
  const url = `/companies/collection/${coll}`;
  const [heading, { counts, allCompanies }, view] = await Promise.all([
    pageHeading(coll),
    fetchCuratedCounts([slug]),
    fetchCompanyListView({ curated: slug }, sp, url),
  ]);
  if (view.missing) notFound();
  return buildMetadata({
    ...pagedListMeta(view, {
      title: heading,
      description: `${heading} on Hire Adda: see their open jobs and company profiles, and apply for free.`,
    }),
    // Thin, or nearly every company under another name: out of the index and the sitemap.
    noindex: !landingWorthIndexing(counts[slug] ?? null, allCompanies),
  });
}

export default async function CompanyByCollectionPage({ params, searchParams }: Params) {
  const [{ coll }, sp] = await Promise.all([params, searchParams]);
  const heading = await pageHeading(coll);
  const url = `/companies/collection/${coll}`;
  return (
    <CompanyLanding
      id="jsonld-companies-collection"
      heading={heading}
      subtitle="Companies on Hire Adda"
      description={`${heading} on Hire Adda.`}
      intro={`Browse ${heading} on Hire Adda. See each company's open jobs and profile, and apply for free. Filter by location and company size to narrow the results.`}
      url={url}
      filters={{ curated: coll.toLowerCase() }}
      crumbs={[{ name: heading, url }]}
      query={sp}
      names={{ kind: heading }}
    />
  );
}
