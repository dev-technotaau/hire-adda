import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import CompanyLanding from '@/components/company-search/CompanyLanding';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import { industryForAddress } from '@/lib/company-landing-names';
import { fetchCompanyListView } from '@/lib/company-list';
import { landingWorthIndexing } from '@/lib/landing-index';
import { pagedListMeta } from '@/lib/list-address';
import { fetchCompanyTotal } from '@/lib/public-counts';

export const revalidate = 300;

type Params = {
  params: Promise<{ ind: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params, searchParams }: Params): Promise<Metadata> {
  const [{ ind }, sp] = await Promise.all([params, searchParams]);
  // The industry as companies give it: "oil-and-energy" is "Oil & Energy"
  const industry = await industryForAddress(ind);
  const label = industry.label;
  const url = `/companies/industry/${ind}`;
  const [total, view] = await Promise.all([
    fetchCompanyTotal({ industry: industry.filter }),
    fetchCompanyListView({ industry: industry.filter }, sp, url),
  ]);
  if (view.missing) notFound();
  return buildMetadata({
    ...pagedListMeta(view, {
      title: `${label} Industry Companies`,
      description: `Discover ${label} companies hiring in India. View their open roles and company profiles on Hire Adda.`,
    }),
    // Thin: out of the index and the sitemap, by the same rule.
    noindex: !landingWorthIndexing(total, null),
  });
}

export default async function CompanyByIndustryPage({ params, searchParams }: Params) {
  const [{ ind }, sp] = await Promise.all([params, searchParams]);
  const industry = await industryForAddress(ind);
  const label = industry.label;
  const url = `/companies/industry/${ind}`;
  return (
    <CompanyLanding
      id="jsonld-companies-industry"
      heading={`${label} Industry Companies`}
      subtitle={`${label} companies hiring across India`}
      intro={`Browse ${label} companies on Hire Adda. See each company's open jobs and profile, and apply for free. Filter by location and size to find the right fit.`}
      url={url}
      filters={{ industry: industry.filter }}
      crumbs={[{ name: label, url }]}
      query={sp}
      names={{ kind: `${label} companies` }}
    />
  );
}
