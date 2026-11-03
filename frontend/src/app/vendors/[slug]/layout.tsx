import type { Metadata } from 'next';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';

/**
 * A vendor's page is a client page, so its title and canonical live here.
 * Without them it took the directory's (vendors/layout.tsx), and before that
 * the homepage's, so search engines read every vendor as a copy of one page.
 */

interface VendorLite {
  businessName: string;
  description?: string | null;
  logo?: string | null;
}

async function fetchVendor(slug: string): Promise<VendorLite | null> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  const res = await fetch(`${apiBase}/vendors/${encodeURIComponent(slug)}`, {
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

export default function VendorLayout({ children }: { children: React.ReactNode }) {
  return children;
}
