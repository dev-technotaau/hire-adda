import type { Metadata } from 'next';
import CompanyJobsLanding, {
  companyJobsMetadata,
} from '@/components/job-search/CompanyJobsLanding';

export const revalidate = 300;

type Params = { params: Promise<{ slug: string }>; searchParams: Promise<{ page?: string }> };

const pageOf = (page?: string) => Math.max(1, Number(page ?? '1') || 1);

/** "{Company} Jobs": one company's open jobs across India. */
export async function generateMetadata({ params, searchParams }: Params): Promise<Metadata> {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  return companyJobsMetadata({ slug, role: null, place: null, pageNum: pageOf(sp?.page) });
}

export default async function CompanyJobsPage({ params, searchParams }: Params) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  return <CompanyJobsLanding slug={slug} role={null} place={null} pageNum={pageOf(sp?.page)} />;
}
