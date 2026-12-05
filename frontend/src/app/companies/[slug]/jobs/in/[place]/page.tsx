import type { Metadata } from 'next';
import CompanyJobsLanding, {
  companyJobsMetadata,
} from '@/components/job-search/CompanyJobsLanding';

export const revalidate = 300;

type Params = {
  params: Promise<{ slug: string; place: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** "{Company} Jobs in {place}": a town or city, a district ("pune-district") or a state. */
export async function generateMetadata({ params, searchParams }: Params): Promise<Metadata> {
  const [{ slug, place }, sp] = await Promise.all([params, searchParams]);
  return companyJobsMetadata({
    slug,
    role: null,
    place: place.toLowerCase(),
    query: sp,
  });
}

export default async function CompanyJobsInPlacePage({ params, searchParams }: Params) {
  const [{ slug, place }, sp] = await Promise.all([params, searchParams]);
  return <CompanyJobsLanding slug={slug} role={null} place={place.toLowerCase()} query={sp} />;
}
