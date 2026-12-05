import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import CompanyLanding from '@/components/company-search/CompanyLanding';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import { placeForAddress } from '@/lib/company-landing-names';
import { fetchCompanyListView } from '@/lib/company-list';
import { isIndia } from '@/lib/job-slug-resolver';
import { landingWorthIndexing } from '@/lib/landing-index';
import { pagedListMeta } from '@/lib/list-address';
import { fetchCompanyTotal } from '@/lib/public-counts';

export const revalidate = 300;

type Params = {
  params: Promise<{ city: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params, searchParams }: Params): Promise<Metadata> {
  const [{ city }, sp] = await Promise.all([params, searchParams]);
  if (isIndia(city)) return buildMetadata({ title: 'Companies', url: '/companies' });
  // A city, a district ("pune-district") or a state: the API reads the name,
  // as companies give it ("bhubaneswar-odisha" is "Bhubaneswar, Odisha").
  const place = await placeForAddress(city);
  const label = place.label;
  const url = `/companies/in/${city}`;
  const [total, view] = await Promise.all([
    fetchCompanyTotal({ location: place.filter }),
    fetchCompanyListView({ location: place.filter }, sp, url),
  ]);
  if (view.missing) notFound();
  return buildMetadata({
    ...pagedListMeta(view, {
      title: `Companies in ${label}`,
      description: `Browse companies hiring in ${label}. Filter by industry and size, and view open roles and company profiles on Hire Adda.`,
    }),
    // Thin: out of the index and the sitemap, by the same rule.
    noindex: !landingWorthIndexing(total, null),
  });
}

export default async function CompanyByCityPage({ params, searchParams }: Params) {
  const [{ city }, sp] = await Promise.all([params, searchParams]);
  // India is every company: the directory itself.
  if (isIndia(city)) permanentRedirect('/companies');
  const place = await placeForAddress(city);
  const label = place.label;
  const url = `/companies/in/${city}`;
  return (
    <CompanyLanding
      id="jsonld-companies-city"
      heading={`Companies in ${label}`}
      subtitle={`Companies hiring in ${label}`}
      intro={`Hire Adda lists companies hiring in ${label} across IT, sales, marketing, finance, healthcare, manufacturing and more. See each company's open jobs and profile, and apply for free.`}
      url={url}
      filters={{ location: place.filter }}
      crumbs={[{ name: label, url }]}
      query={sp}
      names={{ place: label }}
    />
  );
}
