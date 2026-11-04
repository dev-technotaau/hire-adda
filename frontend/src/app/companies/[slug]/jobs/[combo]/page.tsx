import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import CompanyJobsLanding, {
  companyJobsMetadata,
} from '@/components/job-search/CompanyJobsLanding';
import { parseJobSearchSlug } from '@/lib/job-slug-resolver';

export const revalidate = 300;

type Params = {
  params: Promise<{ slug: string; combo: string }>;
  searchParams: Promise<{ page?: string }>;
};

const pageOf = (page?: string) => Math.max(1, Number(page ?? '1') || 1);

/**
 * A company's jobs in a role: "{Company} {Role} Jobs"
 * (/companies/tcs/jobs/software-engineer-jobs), and in a place too
 * (/companies/tcs/jobs/software-engineer-jobs-in-pune). The last word reads as
 * a /jobs role or role-in-place address; anything else isn't a page.
 */
function roleAndPlace(combo: string): { role: string; place: string | null } | null {
  const word = combo.toLowerCase();
  const match = parseJobSearchSlug([word]);
  // "fresher-jobs", "remote-jobs": a curated page's own address names its role too.
  if ((match.kind === 'role' || match.kind === 'curated') && word.endsWith('-jobs')) {
    return { role: word.replace(/-jobs$/, ''), place: null };
  }
  if (match.kind === 'role-city' && !match.modifier && /-jobs-in-/.test(word)) {
    return { role: match.role, place: match.city };
  }
  return null;
}

export async function generateMetadata({ params, searchParams }: Params): Promise<Metadata> {
  const [{ slug, combo }, sp] = await Promise.all([params, searchParams]);
  const found = roleAndPlace(combo);
  if (!found) return { robots: { index: false, follow: false } };
  return companyJobsMetadata({ slug, ...found, pageNum: pageOf(sp?.page) });
}

export default async function CompanyRoleJobsPage({ params, searchParams }: Params) {
  const [{ slug, combo }, sp] = await Promise.all([params, searchParams]);
  const found = roleAndPlace(combo);
  if (!found) notFound();
  return <CompanyJobsLanding slug={slug} {...found} pageNum={pageOf(sp?.page)} />;
}
