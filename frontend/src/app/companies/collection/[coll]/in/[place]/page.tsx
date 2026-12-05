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
  params: Promise<{ coll: string; place: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** A company collection ("MNC companies") in a city, a district ("pune-district") or a state. */
export async function generateMetadata({ params, searchParams }: Params): Promise<Metadata> {
  const [{ coll, place }, sp] = await Promise.all([params, searchParams]);
  if (isIndia(place)) {
    return buildMetadata({ title: displayName(coll), url: `/companies/collection/${coll}` });
  }
  // The place as companies give it: "bhubaneswar-odisha" is "Bhubaneswar, Odisha"
  const at = await placeForAddress(place);
  const heading = `${displayName(coll)} in ${at.label}`;
  const filters = { curated: coll.toLowerCase(), location: at.filter };
  const [total, view] = await Promise.all([
    fetchCompanyTotal(filters),
    fetchCompanyListView(filters, sp, `/companies/collection/${coll}/in/${place}`),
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

export default async function CollectionCompaniesInPlacePage({ params, searchParams }: Params) {
  const [{ coll, place }, sp] = await Promise.all([params, searchParams]);
  // India is every company: the collection's own page.
  if (isIndia(place)) permanentRedirect(`/companies/collection/${coll}`);
  const at = await placeForAddress(place);
  const where = at.label;
  const heading = `${displayName(coll)} in ${where}`;
  return (
    <CompanyLanding
      id="jsonld-companies-collection-place"
      heading={heading}
      subtitle={`${displayName(coll)} hiring in ${where}`}
      intro={`Hire Adda lists ${heading} hiring now. Browse their open jobs and company profiles, and apply for free. Filter by industry and company size to narrow the results.`}
      url={`/companies/collection/${coll}/in/${place}`}
      filters={{ curated: coll.toLowerCase(), location: at.filter }}
      crumbs={[
        { name: displayName(coll), url: `/companies/collection/${coll}` },
        { name: where, url: `/companies/collection/${coll}/in/${place}` },
      ]}
      query={sp}
      names={{ kind: displayName(coll), place: where }}
    />
  );
}
