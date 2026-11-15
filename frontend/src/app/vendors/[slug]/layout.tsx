import type { Metadata } from 'next';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import JsonLd from '@/components/seo/JsonLd';
import { aggregateRatingSchema, breadcrumbSchema, companySchema, graph } from '@/lib/json-ld';
import { serverRenderHeaders } from '@/lib/server-api';

/**
 * A vendor's page is a client page, so its title and canonical live here.
 * Without them it took the directory's (vendors/layout.tsx), and before that
 * the homepage's, so search engines read every vendor as a copy of one page.
 *
 * Its structured data lives here too (13 Nov 2026): the page loads the
 * profile in the browser, so anything it rendered itself was missing from the
 * HTML crawlers read.
 */

interface VendorLite {
  businessName: string;
  description?: string | null;
  logo?: string | null;
  /** The vendor's own site, linked on the page */
  website?: string | null;
  /** Its reviews' average and count, the figures the page shows */
  avgRating?: number | null;
  reviewCount?: number;
}

async function fetchVendor(slug: string): Promise<VendorLite | null> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  const res = await fetch(`${apiBase}/vendors/${encodeURIComponent(slug)}`, {
    headers: serverRenderHeaders(),
    next: { revalidate: 300 },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Vendor "${slug}": the API answered ${res.status}`);
  const body = await res.json();
  return body?.data ?? null;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const url = `/vendors/${slug}`;
  let vendor: VendorLite | null;
  try {
    vendor = await fetchVendor(slug);
  } catch {
    // The page still loads the profile itself: a plain title for now.
    return buildMetadata({ title: 'Recruitment Partner', url });
  }
  if (!vendor?.businessName) {
    return buildMetadata({ title: 'Recruitment Partner Not Found', url, noindex: true });
  }
  return buildMetadata({
    title: `${vendor.businessName} — Recruitment Partner`,
    description:
      vendor.description?.slice(0, 160) ||
      `${vendor.businessName} on Hire Adda: services, industries and locations, and how to get in touch.`,
    url,
    image: vendor.logo || undefined,
  });
}

/**
 * The vendor as an Organization, its rating (only when it has reviews, as the
 * page shows it: one decimal) and the trail the page's breadcrumbs show.
 * Reviews here are employers' reviews of a third-party agency, the kind review
 * snippets allow (not a business rating itself). Never its contact details.
 */
function vendorJsonLd(slug: string, vendor: VendorLite) {
  const url = `/vendors/${slug}`;
  const organization = companySchema({
    url,
    name: vendor.businessName,
    description: vendor.description || undefined,
    logo: vendor.logo || undefined,
    website: vendor.website || undefined,
  });
  const reviewCount = vendor.reviewCount ?? 0;
  const rated = reviewCount > 0 && vendor.avgRating != null;
  return graph(
    organization,
    ...(rated
      ? [
          aggregateRatingSchema({
            itemName: vendor.businessName,
            itemType: 'Organization',
            itemId: organization['@id'] as string,
            ratingValue: Math.round((vendor.avgRating as number) * 10) / 10,
            reviewCount,
          }),
        ]
      : []),
    breadcrumbSchema([
      { name: 'Home', url: '/' },
      { name: 'Vendors', url: '/vendors' },
      { name: vendor.businessName, url },
    ]),
  );
}

export default async function VendorLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  // The same request as the title's above, so it is read once
  let vendor: VendorLite | null = null;
  try {
    vendor = await fetchVendor(slug);
  } catch {
    // The page still loads the profile itself; it just goes without markup
  }
  return (
    <>
      {vendor?.businessName && <JsonLd id="jsonld-vendor" data={vendorJsonLd(slug, vendor)} />}
      {children}
    </>
  );
}
