import { notFound } from 'next/navigation';
import VendorProfile from './VendorProfile';
import { fetchVendorProfile, fetchVendorReviews } from '@/lib/vendor-public';
import { fetchVendorPlaceLinks } from '@/lib/site-lists';

export const revalidate = 300;

/**
 * A recruitment partner's page (5 Dec 2026: read on the server). Its profile
 * and reviews are in the page's HTML, where search engines read them; the
 * page loaded them in the browser before, through /api/, which robots.txt
 * keeps search engines out of, so they saw a spinner. Its title, canonical and
 * structured data are the layout's ([slug]/layout.tsx). A vendor that doesn't
 * exist is a 404 (a page saying "Vendor not found" before); one that couldn't
 * be read loads in the browser, as before.
 */
export default async function VendorPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [vendor, reviews, placeLinks] = await Promise.all([
    fetchVendorProfile(slug),
    fetchVendorReviews(slug),
    fetchVendorPlaceLinks(),
  ]);
  if (vendor === null) notFound();
  // Each place it covers that has a page of its own (5 Dec 2026): its
  // locations were plain words, and those pages were linked from nowhere
  const placeHrefs: Record<string, string> = {};
  for (const link of placeLinks ?? []) {
    if (link.place) placeHrefs[link.place.trim().toLowerCase()] = link.href;
  }
  return (
    <VendorProfile
      slug={slug}
      initialVendor={vendor}
      initialReviews={vendor && reviews ? reviews : undefined}
      placeHrefs={placeHrefs}
    />
  );
}
