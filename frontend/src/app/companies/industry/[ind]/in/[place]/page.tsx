import type { Metadata } from 'next';
import { permanentRedirect } from 'next/navigation';
import CompanyPlaceLanding from '@/components/company-search/CompanyPlaceLanding';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import { industryForAddress, placeForAddress } from '@/lib/company-landing-names';
import { isIndia } from '@/lib/job-slug-resolver';
import { landingWorthIndexing } from '@/lib/landing-index';
import { fetchCompanyTotal } from '@/lib/public-counts';

export const revalidate = 300;

type Params = { params: Promise<{ ind: string; place: string }> };

/** An industry's companies in a city, a district ("pune-district") or a state. */
export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { ind, place } = await params;
  // Each as companies give it: "oil-and-energy" is "Oil & Energy"
  const industry = await industryForAddress(ind);
  const label = industry.label;
  if (isIndia(place)) {
    return buildMetadata({
      title: `${label} Industry Companies`,
      url: `/companies/industry/${ind}`,
    });
  }
  const at = await placeForAddress(place);
  const where = at.label;
  const total = await fetchCompanyTotal({ industry: industry.filter, location: at.filter });
  return buildMetadata({
    title: `${label} Companies in ${where}`,
    description: `Browse ${label} companies hiring in ${where}. See their open jobs and company profiles on Hire Adda.`,
    url: `/companies/industry/${ind}/in/${place}`,
    // Thin: out of the index and the sitemap, by the same rule.
    noindex: !landingWorthIndexing(total, null),
  });
}

export default async function IndustryCompaniesInPlacePage({ params }: Params) {
  const { ind, place } = await params;
  // India is every company: the industry's own page.
  if (isIndia(place)) permanentRedirect(`/companies/industry/${ind}`);
  const [industry, at] = await Promise.all([industryForAddress(ind), placeForAddress(place)]);
  const label = industry.label;
  const where = at.label;
  return (
    <CompanyPlaceLanding
      id="jsonld-companies-industry-place"
      heading={`${label} Companies in ${where}`}
      subtitle={`${label} companies hiring in ${where}`}
      intro={`Hire Adda lists ${label} companies hiring in ${where}. See each company's open jobs and profile, and apply for free. Filter by company size and type to narrow the results.`}
      url={`/companies/industry/${ind}/in/${place}`}
      filters={{ industry: industry.filter, location: at.filter }}
      crumbs={[
        { name: `${label} Industry`, url: `/companies/industry/${ind}` },
        { name: where, url: `/companies/industry/${ind}/in/${place}` },
      ]}
    />
  );
}
