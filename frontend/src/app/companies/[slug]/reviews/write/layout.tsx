import type { Metadata } from 'next';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import { companySlugTag } from '@/lib/cache-tags';

/**
 * The write-a-review page is a client form, so its title and canonical live
 * here. Without them it inherited the root layout's canonical, the homepage,
 * which tells search engines the page is a copy of it.
 *
 * Indexed when the company's reviews page is, reviews or not (owner decision,
 * 3 Nov 2026), and listed in the sitemap beside it.
 */

interface CompanyLite {
  company: { companyName: string; logo: string | null };
  /** False on an unclaimed profile while its reviews are switched off */
  reviewsOpen?: boolean;
  /** The company page is kept out of search engines */
  noindex?: boolean;
}

/** The same request and tag as the company and reviews pages, so all three share one entry. */
async function fetchCompany(slug: string): Promise<CompanyLite | null> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  const res = await fetch(`${apiBase}/public/companies/${encodeURIComponent(slug)}`, {
    next: { revalidate: 300, tags: [companySlugTag(slug)] },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Company "${slug}": the API answered ${res.status}`);
  const body = await res.json();
  return body?.data ?? null;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const url = `/companies/${slug}/reviews/write`;
  let data: CompanyLite | null;
  try {
    data = await fetchCompany(slug);
  } catch {
    // The form still works without the company's name: a plain title for now.
    return buildMetadata({ title: 'Write a Company Review', url });
  }
  // As the reviews page: no such company, or its reviews are switched off.
  if (!data?.company || data.reviewsOpen === false) {
    return buildMetadata({ title: 'Write a Company Review', url, noindex: true });
  }
  const name = data.company.companyName;
  return buildMetadata({
    title: `Write a Review of ${name}`,
    description: `Rate ${name} on salary, culture, work-life balance and growth, and help others decide where to work.`,
    url,
    image: data.company.logo || undefined,
    noindex: Boolean(data.noindex),
  });
}

export default function WriteCompanyReviewLayout({ children }: { children: React.ReactNode }) {
  return children;
}
