import { serverRenderHeaders } from '@/lib/server-api';
import type { VendorPublicCard, VendorReview } from '@/services/vendor.service';
import type { PlaceSearchSummary } from '@/types/search';

/**
 * The recruitment partners' public pages, read on the server (5 Dec 2026):
 * the directory's list and a vendor's profile and reviews, so they're in the
 * pages' HTML, where search engines read them (the browser's own fetches go
 * through /api/, which robots.txt keeps them out of). Each page's list
 * refreshes them in the background, as it fetched them before.
 */

const apiBase = () =>
  process.env.BACKEND_INTERNAL_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:5000/api/v1';

/** The directory's list as the API answers it */
export interface VendorListResult {
  items: VendorPublicCard[];
  pagination: { total: number; page: number; limit: number; pages: number };
  /** What the location box was read as (with a location) */
  places?: PlaceSearchSummary;
}

/** What the directory's address asks for (VendorsDirectory's own address state) */
export interface VendorListQuery {
  q: string;
  service: string;
  location: string;
  page: number;
  limit: number;
}

/** The directory's page sizes (hooks/use-url-state useUrlPageSize, and its default) */
const VENDOR_PAGE_SIZES = [10, 20, 50, 100, 30];
export const VENDOR_PAGE_SIZE = 30;

const one = (value: string | string[] | undefined) =>
  (Array.isArray(value) ? value[0] : value) ?? '';

/** The directory's address read as its list reads it (useUrlSearch, useUrlNumber, useUrlPageSize) */
export function vendorListQuery(
  query: Record<string, string | string[] | undefined>,
): VendorListQuery {
  const page = Number(one(query.page) || NaN);
  const size = Number(one(query.size) || NaN);
  return {
    q: one(query.q),
    service: one(query.service),
    location: one(query.location),
    page: Number.isSafeInteger(page) && page >= 1 ? page : 1,
    limit: VENDOR_PAGE_SIZES.includes(size) ? size : VENDOR_PAGE_SIZE,
  };
}

/** A vendor as its card and page show it: never its contact details (they load in the browser) */
function publicCard(v: VendorPublicCard): VendorPublicCard {
  const card: VendorPublicCard = {
    id: v.id,
    slug: v.slug,
    businessName: v.businessName,
    description: v.description ?? null,
    logo: v.logo ?? null,
    website: v.website ?? null,
    services: Array.isArray(v.services) ? v.services : [],
    industries: Array.isArray(v.industries) ? v.industries : [],
    locations: Array.isArray(v.locations) ? v.locations : [],
    yearsInBusiness: v.yearsInBusiness ?? null,
    teamSize: v.teamSize ?? null,
    isVerified: Boolean(v.isVerified),
    avgRating: v.avgRating ?? null,
    reviewCount: v.reviewCount ?? 0,
    placements: v.placements ?? 0,
  };
  return card;
}

/** The directory's page for its address; null when it can't be read */
export async function fetchVendorList(q: VendorListQuery): Promise<VendorListResult | null> {
  const qs = new URLSearchParams({
    ...(q.q ? { q: q.q } : {}),
    ...(q.service ? { service: q.service } : {}),
    ...(q.location ? { location: q.location } : {}),
    page: String(q.page),
    limit: String(q.limit),
  });
  try {
    const res = await fetch(`${apiBase()}/vendors?${qs.toString()}`, {
      headers: serverRenderHeaders(),
      next: { revalidate: 300 },
    });
    if (!res.ok) return null;
    const data = (await res.json())?.data as VendorListResult | undefined;
    if (!data || !Array.isArray(data.items) || !data.pagination) return null;
    return { ...data, items: data.items.map(publicCard) };
  } catch {
    return null;
  }
}

/** A vendor's profile, without its contact details: null when it doesn't exist, undefined when unread */
export async function fetchVendorProfile(
  slug: string,
): Promise<VendorPublicCard | null | undefined> {
  try {
    const res = await fetch(`${apiBase()}/vendors/${encodeURIComponent(slug)}`, {
      headers: serverRenderHeaders(),
      next: { revalidate: 300 },
    });
    if (res.status === 404) return null;
    if (!res.ok) return undefined;
    const vendor = (await res.json())?.data as VendorPublicCard | undefined;
    return vendor?.businessName ? publicCard(vendor) : null;
  } catch {
    return undefined;
  }
}

/** A review as a vendor's page shows it */
export type VendorReviewView = Pick<
  VendorReview,
  'id' | 'rating' | 'text' | 'verified' | 'hired' | 'createdAt' | 'reviewer'
>;

/** A vendor's reviews as its page lists them (the first 10) */
export interface VendorReviewsResult {
  items: VendorReviewView[];
  pagination: { total: number; page: number; limit: number; pages: number };
  avgRating: number | null;
  reviewCount: number;
}

/** The first page of a vendor's reviews; null when it can't be read */
export async function fetchVendorReviews(slug: string): Promise<VendorReviewsResult | null> {
  try {
    const res = await fetch(
      `${apiBase()}/vendors/${encodeURIComponent(slug)}/reviews?page=1&limit=10`,
      { headers: serverRenderHeaders(), next: { revalidate: 300 } },
    );
    if (!res.ok) return null;
    const data = (await res.json())?.data as VendorReviewsResult | undefined;
    if (!data || !Array.isArray(data.items)) return null;
    return {
      ...data,
      // What a review shows: never who wrote it beyond the name it shows
      items: data.items.map(
        (r): VendorReviewView => ({
          id: r.id,
          rating: r.rating,
          text: r.text ?? null,
          verified: Boolean(r.verified),
          hired: r.hired,
          createdAt: r.createdAt,
          reviewer: r.reviewer
            ? {
                firstName: r.reviewer.firstName ?? null,
                lastName: r.reviewer.lastName ?? null,
                // The page shows no picture
                avatar: null,
              }
            : undefined,
        }),
      ),
    };
  } catch {
    return null;
  }
}
