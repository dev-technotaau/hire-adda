import type { Metadata } from 'next';
import CompanyJobsLanding, {
  companyJobsMetadata,
} from '@/components/job-search/CompanyJobsLanding';

export const revalidate = 300;

type Params = {
  params: Promise<{ slug: string; place: string }>;
  searchParams: Promise<{ page?: string }>;
};

const pageOf = (page?: string) => Math.max(1, Number(page ?? '1') || 1);

/** "{Company} Jobs in {place}": a town or city, a district ("pune-district") or a state. */
export async function generateMetadata({ params, searchParams }: Params): Promise<Metadata> {
  const [{ slug, place }, sp] = await Promise.all([params, searchParams]);
  return companyJobsMetadata({
    slug,
    role: null,
    place: place.toLowerCase(),
    pageNum: pageOf(sp?.page),
  });
}

export default async function CompanyJobsInPlacePage({ params, searchParams }: Params) {
  const [{ slug, place }, sp] = await Promise.all([params, searchParams]);
  return (
    <CompanyJobsLanding
      slug={slug}
      role={null}
      place={place.toLowerCase()}
      pageNum={pageOf(sp?.page)}
    />
  );
}
