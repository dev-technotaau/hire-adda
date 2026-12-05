import type { Metadata } from 'next';
import CompanyJobsLanding, {
  companyJobsMetadata,
} from '@/components/job-search/CompanyJobsLanding';

export const revalidate = 300;

type Params = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** "{Company} Jobs": one company's open jobs across India. */
export async function generateMetadata({ params, searchParams }: Params): Promise<Metadata> {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  return companyJobsMetadata({ slug, role: null, place: null, query: sp });
}

export default async function CompanyJobsPage({ params, searchParams }: Params) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  return <CompanyJobsLanding slug={slug} role={null} place={null} query={sp} />;
}
