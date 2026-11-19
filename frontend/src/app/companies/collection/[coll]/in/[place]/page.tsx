import type { Metadata } from 'next';
import { permanentRedirect } from 'next/navigation';
import CompanyPlaceLanding from '@/components/company-search/CompanyPlaceLanding';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import { placeForAddress } from '@/lib/company-landing-names';
import { displayName, isIndia } from '@/lib/job-slug-resolver';
import { landingWorthIndexing } from '@/lib/landing-index';
import { fetchCompanyTotal } from '@/lib/public-counts';

export const revalidate = 300;

type Params = { params: Promise<{ coll: string; place: string }> };

/** A company collection ("MNC companies") in a city, a district ("pune-district") or a state. */
export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { coll, place } = await params;
  if (isIndia(place)) {
    return buildMetadata({ title: displayName(coll), url: `/companies/collection/${coll}` });
  }
  // The place as companies give it: "bhubaneswar-odisha" is "Bhubaneswar, Odisha"
  const at = await placeForAddress(place);
  const heading = `${displayName(coll)} in ${at.label}`;
  const total = await fetchCompanyTotal({
    curated: coll.toLowerCase(),
    location: at.filter,
  });
  return buildMetadata({
    title: heading,
    description: `Browse ${heading} on Hire Adda, with their open roles and company profiles.`,
    url: `/companies/collection/${coll}/in/${place}`,
    // Thin: out of the index and the sitemap, by the same rule.
    noindex: !landingWorthIndexing(total, null),
  });
}

export default async function CollectionCompaniesInPlacePage({ params }: Params) {
  const { coll, place } = await params;
  // India is every company: the collection's own page.
  if (isIndia(place)) permanentRedirect(`/companies/collection/${coll}`);
  const at = await placeForAddress(place);
  const where = at.label;
  const heading = `${displayName(coll)} in ${where}`;
  return (
    <CompanyPlaceLanding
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
    />
  );
}
