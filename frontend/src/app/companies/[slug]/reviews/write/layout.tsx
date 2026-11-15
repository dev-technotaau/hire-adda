import type { Metadata } from 'next';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import JsonLd from '@/components/seo/JsonLd';
import { companySlugTag } from '@/lib/cache-tags';
import { breadcrumbSchema, graph, webPageSchema } from '@/lib/json-ld';
import { serverRenderHeaders } from '@/lib/server-api';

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
    headers: serverRenderHeaders(),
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
  const { title, description } = pageText(data.company.companyName);
  return buildMetadata({
    title,
    description,
    url,
    image: data.company.logo || undefined,
    noindex: Boolean(data.noindex),
  });
}

/** The page's title and description for a company: its metadata and JSON-LD share them */
function pageText(name: string): { title: string; description: string } {
  return {
    title: `Write a Review of ${name}`,
    description: `Rate ${name} on salary, culture, work-life balance and growth, and help others decide where to work.`,
  };
}

/**
 * The page and the trail its breadcrumbs show (13 Nov 2026). Here, not in the
 * client page, so it is in the HTML crawlers read.
 */
function writeReviewJsonLd(slug: string, name: string) {
  const url = `/companies/${slug}/reviews/write`;
  const { title, description } = pageText(name);
  return graph(
    webPageSchema({ url, name: title, description }),
    breadcrumbSchema([
      { name: 'Home', url: '/' },
      { name: 'Companies', url: '/companies' },
      { name, url: `/companies/${slug}` },
      { name: 'Reviews', url: `/companies/${slug}/reviews` },
      { name: 'Write a review', url },
    ]),
  );
}

export default async function WriteCompanyReviewLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  // The same request as the metadata's above, so it is read once
  let data: CompanyLite | null = null;
  try {
    data = await fetchCompany(slug);
  } catch {
    // The form works without the company; it just goes without markup
  }
  // As the metadata: no markup for a missing company or switched-off reviews
  const name = data?.company && data.reviewsOpen !== false ? data.company.companyName : null;
  return (
    <>
      {name && <JsonLd id="jsonld-review-write" data={writeReviewJsonLd(slug, name)} />}
      {children}
    </>
  );
}
