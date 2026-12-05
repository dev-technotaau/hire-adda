/**
 * /companies/[slug]/reviews — dedicated reviews page.
 *
 * Server component that:
 *   1. Fetches company + initial stats + first page of reviews on the
 *      server — feeds JSON-LD + metadata for SEO.
 *   2. Renders a client component for the interactive layer (filters,
 *      pagination, voting, share, modal).
 */
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import PublicLayout from '@/components/layout/PublicLayout';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import {
  breadcrumbSchema,
  faqPageSchema,
  graph,
  webPageSchema,
  reviewSchema,
  employerAggregateRatingSchema,
} from '@/lib/json-ld';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import FaqSection from '@/components/common/FaqSection';
import { companySlugTag } from '@/lib/cache-tags';
import ReviewsClient from './ReviewsClient';
import { serverRenderHeaders } from '@/lib/server-api';
import { PaginationLinks } from '@/components/common/SEO';
import { listPageHref, type ListQuery } from '@/lib/list-address';
import { reviewListParams, reviewListQuery, type ReviewListQuery } from '@/lib/review-address';
import type { Review, ReviewListResponse } from '@/types/review';

export const revalidate = 300;

/**
 * Questions about reviews. One list for both the FAQ the page shows and its
 * FAQPage JSON-LD (13 Nov 2026), so the two can't drift apart.
 */
const REVIEW_FAQS: ReadonlyArray<{ question: string; answer: string }> = [
  {
    question: 'Is reviewing on Hire Adda anonymous?',
    answer:
      'Yes. Your name and account are never shown with your review, to visitors or to the company. Our moderation team can see who posted it, to deal with abuse.',
  },
  {
    question: 'Who can submit a company review?',
    answer:
      "Anyone who works or has worked at the company, signed in or not. You can't review your own company, and each account can have one review per company.",
  },
  {
    question: 'How is the overall rating calculated?',
    answer:
      'Average of all approved review overall scores (1–5). Reviews flagged or removed by moderation are excluded.',
  },
  {
    question: 'Can I delete my review later?',
    answer:
      "Yes, if you posted it from a candidate account: open My reviews in your dashboard and delete it there. Reviews posted without signing in can't be deleted.",
  },
];

interface CompanyDetailLite {
  company: {
    id: string;
    slug: string | null;
    companyName: string;
    logo: string | null;
    industry: string | null;
    /** The employer's own website */
    website?: string | null;
  };
  averageRating?: number;
  totalReviews?: number;
  /** False on an unclaimed profile while its reviews are switched off */
  reviewsOpen?: boolean;
  /** The company page is kept out of search engines */
  noindex?: boolean;
}

/**
 * The company, or null when the API says it doesn't exist (a 404); any other
 * failure throws (an error page, not "not found"). Same fetch and tag as the
 * company page, so both read one shared entry (cache-handler.cjs).
 */
async function fetchCompanyBySlug(slug: string): Promise<CompanyDetailLite | null> {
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

interface InitialStats {
  totalReviews: number;
  averageOverall: number;
  averageWorkLifeBalance: number;
  averageSalary: number;
  averagePromotions: number;
  averageJobSecurity: number;
  averageSkillDev: number;
  averageWorkSatisfaction: number;
  averageCompanyCulture: number;
  distribution: { star: number; count: number; percent: number }[];
  men: { count: number; average: number | null; percent: number };
  women: { count: number; average: number | null; percent: number };
  industry: { name: string | null; average: number | null; diff: number | null };
  topJobProfiles: { designation: string; avgRating: number; count: number }[];
}

async function fetchStats(slug: string): Promise<InitialStats | null> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  try {
    const res = await fetch(
      `${apiBase}/public/companies/${encodeURIComponent(slug)}/reviews/stats`,
      // Dropped when a review is published, moderated, flagged or deleted
      { headers: serverRenderHeaders(), next: { revalidate: 300, tags: [companySlugTag(slug)] } },
    );
    if (!res.ok) return null;
    const body = await res.json();
    return body?.data ?? null;
  } catch {
    return null;
  }
}

/**
 * The reviews the page's address asks for, as its list fetches them (5 Dec
 * 2026): the list shows them first, so they're in the page's HTML, and its
 * Review markup names the very reviews readers see (it named the ten most
 * helpful before, which the page loaded only in the browser, out of search
 * engines' sight). Null when they can't be read: the list fetches its own.
 */
async function fetchReviewList(
  slug: string,
  q: ReviewListQuery,
): Promise<ReviewListResponse<Review> | null> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  const qs = new URLSearchParams(reviewListParams(q));
  try {
    const res = await fetch(
      `${apiBase}/public/companies/${encodeURIComponent(slug)}/reviews?${qs.toString()}`,
      // Dropped when a review is published, moderated, flagged or deleted;
      // helpful votes reorder it within the five minutes
      { headers: serverRenderHeaders(), next: { revalidate: 300, tags: [companySlugTag(slug)] } },
    );
    if (!res.ok) return null;
    const list = (await res.json())?.data as ReviewListResponse<Review> | undefined;
    return list && Array.isArray(list.items) && list.pagination ? list : null;
  } catch {
    return null;
  }
}

/**
 * The page at an address: its list's view, and the address search engines
 * credit: each page of the reviews is a page of its own; a chip, an order or
 * a job title is a view of the page
 */
async function reviewsView(slug: string, query: ListQuery) {
  const q = reviewListQuery(query);
  const list = await fetchReviewList(slug, q);
  const base = `/companies/${slug}/reviews`;
  const lastPage = list ? Math.max(1, list.pagination.totalPages) : null;
  return {
    q,
    list,
    lastPage,
    pageUrl: q.filtered ? base : listPageHref(base, q.page),
    // The reviews past their last page: no such page
    missing: !q.filtered && lastPage !== null && q.page > lastPage,
  };
}

type PageQuery = Record<string, string | string[] | undefined>;

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<PageQuery>;
}): Promise<Metadata> {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const data = await fetchCompanyBySlug(slug);
  if (!data?.company || data.reviewsOpen === false) {
    return buildMetadata({
      title: 'Company reviews not found',
      url: `/companies/${slug}/reviews`,
      noindex: true,
    });
  }
  const view = await reviewsView(slug, query);
  if (view.missing) notFound();
  const c = data.company;
  const avg = data.averageRating ?? 0;
  const total = data.totalReviews ?? 0;
  const about =
    total > 0
      ? `Read ${total} verified employee reviews of ${c.companyName} on Hire Adda. Overall rating ${avg.toFixed(1)}/5.`
      : `Be the first to share an honest review of ${c.companyName} on Hire Adda.`;
  const page = view.q.page;
  const ofPages = view.lastPage ? ` of ${view.lastPage}` : '';
  return buildMetadata({
    title:
      page > 1 && !view.q.filtered
        ? `${c.companyName} reviews — Page ${page}${ofPages}`
        : `${c.companyName} reviews — ratings, salaries, culture`,
    description: page > 1 && !view.q.filtered ? `Page ${page}${ofPages}: ${about}` : about,
    // Each page of the reviews is its own; a chip, an order or a job title credits the page
    url: view.pageUrl,
    image: c.logo || undefined,
    // Indexed when the company page is.
    noindex: Boolean(data.noindex),
  });
}

export default async function CompanyReviewsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<PageQuery>;
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const [data, stats, view] = await Promise.all([
    fetchCompanyBySlug(slug),
    fetchStats(slug),
    reviewsView(slug, query),
  ]);
  // An unclaimed company's reviews are open unless the setting turns them off.
  if (!data?.company || data.reviewsOpen === false) notFound();
  if (view.missing) notFound();
  const { q, list, lastPage } = view;
  const laterPage = q.page > 1 && !q.filtered;

  const company = data.company;
  const totalReviews = stats?.totalReviews ?? 0;
  const averageRating = stats?.averageOverall ?? 0;

  const appOrigin = process.env.NEXT_PUBLIC_APP_URL || 'https://hireadda.com';
  const canonical = `${appOrigin}/companies/${slug}/reviews`;
  const pageUrl = `${appOrigin}${view.pageUrl}`;

  // The reviews the page shows (its list's first view), at most ten
  const reviewsForLd = (list?.items ?? []).slice(0, 10);
  const base = `/companies/${slug}/reviews`;
  const prev = laterPage ? listPageHref(base, q.page - 1) : undefined;
  const next =
    !q.filtered && lastPage !== null && q.page < lastPage
      ? listPageHref(base, q.page + 1)
      : undefined;

  const schemas = [
    breadcrumbSchema([
      { name: 'Home', url: appOrigin },
      { name: 'Companies', url: `${appOrigin}/companies` },
      { name: company.companyName, url: `${appOrigin}/companies/${slug}` },
      { name: 'Reviews', url: canonical },
      ...(laterPage ? [{ name: `Page ${q.page}`, url: pageUrl }] : []),
    ]),
    webPageSchema({
      name: laterPage
        ? `${company.companyName} reviews — Page ${q.page}`
        : `${company.companyName} reviews`,
      url: pageUrl,
      description:
        totalReviews > 0
          ? `${totalReviews} reviews · overall rating ${averageRating.toFixed(1)}/5`
          : `Be the first to review ${company.companyName}`,
    }),
    // The employer's rating from its employees' reviews, the type Google
    // shows beside its jobs: only with real reviews.
    ...(totalReviews > 0
      ? [
          employerAggregateRatingSchema({
            employerName: company.companyName,
            companyUrl: `/companies/${slug}`,
            website: company.website ?? undefined,
            ratingValue: averageRating,
            ratingCount: totalReviews,
          }),
        ]
      : []),
    ...reviewsForLd.map((r) =>
      reviewSchema({
        itemName: company.companyName,
        itemType: 'Organization',
        authorName: 'Anonymous employee',
        reviewBody:
          [r.likes, r.dislikes, r.workDetails]
            .filter((s): s is string => !!s)
            .join('\n\n')
            .slice(0, 500) || `${r.designation} review`,
        ratingValue: r.overallRating,
        datePublished: new Date(r.createdAt).toISOString().slice(0, 10),
      }),
    ),
    // The FAQ the page shows (FaqSection below), built from the same list:
    // described once, on the reviews' own page, not again on each later page
    ...(laterPage ? [] : [faqPageSchema(REVIEW_FAQS)]),
  ];

  return (
    <PublicLayout>
      <JsonLd data={graph(...schemas)} />
      <PaginationLinks prev={prev} next={next} />
      <div className="under-public-header mx-auto max-w-6xl px-4 py-6 sm:py-10">
        <ReviewsClient
          slug={slug}
          companyName={company.companyName}
          companyLogo={company.logo}
          initialStats={stats as InitialStats | null}
          appOrigin={appOrigin}
          initialList={list ? { query: q, result: list } : undefined}
        />

        {/* FAQ — the questions the FAQPage JSON-LD above lists, shown
            (13 Nov 2026). Server-rendered, every answer in the HTML. */}
        <FaqSection
          variant="plain"
          faqs={REVIEW_FAQS}
          className="mt-10 border-t border-[var(--border)] pt-8"
        />

        {/* Breadcrumbs — bottom placement. Schema is part of the
            page's combined `breadcrumbSchema()` JSON-LD graph above. */}
        <div className="mt-10 border-t border-[var(--border)] pt-4">
          <Breadcrumbs
            items={[
              { name: 'Companies', href: '/companies' },
              { name: company.companyName, href: `/companies/${slug}` },
              ...(laterPage
                ? [{ name: 'Reviews', href: base }, { name: `Page ${q.page}` }]
                : [{ name: 'Reviews' }]),
            ]}
            withSchema={false}
          />
        </div>
      </div>
    </PublicLayout>
  );
}
