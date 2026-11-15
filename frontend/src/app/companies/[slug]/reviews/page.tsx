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

interface InitialList {
  items: Array<{
    id: string;
    overallRating: number;
    likes: string | null;
    dislikes: string | null;
    workDetails: string | null;
    designation: string;
    createdAt: string;
  }>;
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

async function fetchTopReviews(slug: string): Promise<InitialList | null> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  try {
    const res = await fetch(
      `${apiBase}/public/companies/${encodeURIComponent(slug)}/reviews?limit=10&sort=helpful`,
      // Dropped when a review is published, moderated, flagged or deleted;
      // helpful votes reorder it within the five minutes
      { headers: serverRenderHeaders(), next: { revalidate: 300, tags: [companySlugTag(slug)] } },
    );
    if (!res.ok) return null;
    const body = await res.json();
    return body?.data ?? null;
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const data = await fetchCompanyBySlug(slug);
  if (!data?.company || data.reviewsOpen === false) {
    return buildMetadata({
      title: 'Company reviews not found',
      url: `/companies/${slug}/reviews`,
      noindex: true,
    });
  }
  const c = data.company;
  const avg = data.averageRating ?? 0;
  const total = data.totalReviews ?? 0;
  return buildMetadata({
    title: `${c.companyName} reviews — ratings, salaries, culture`,
    description:
      total > 0
        ? `Read ${total} verified employee reviews of ${c.companyName} on Hire Adda. Overall rating ${avg.toFixed(1)}/5.`
        : `Be the first to share an honest review of ${c.companyName} on Hire Adda.`,
    url: `/companies/${slug}/reviews`,
    image: c.logo || undefined,
    // Indexed when the company page is.
    noindex: Boolean(data.noindex),
  });
}

export default async function CompanyReviewsPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const [data, stats, topList] = await Promise.all([
    fetchCompanyBySlug(slug),
    fetchStats(slug),
    fetchTopReviews(slug),
  ]);
  // An unclaimed company's reviews are open unless the setting turns them off.
  if (!data?.company || data.reviewsOpen === false) notFound();

  const company = data.company;
  const totalReviews = stats?.totalReviews ?? 0;
  const averageRating = stats?.averageOverall ?? 0;

  const appOrigin = process.env.NEXT_PUBLIC_APP_URL || 'https://hireadda.com';
  const canonical = `${appOrigin}/companies/${slug}/reviews`;

  const reviewsForLd = (topList?.items ?? []).slice(0, 10);

  const schemas = [
    breadcrumbSchema([
      { name: 'Home', url: appOrigin },
      { name: 'Companies', url: `${appOrigin}/companies` },
      { name: company.companyName, url: `${appOrigin}/companies/${slug}` },
      { name: 'Reviews', url: canonical },
    ]),
    webPageSchema({
      name: `${company.companyName} reviews`,
      url: canonical,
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
    // The FAQ the page shows (FaqSection below), built from the same list
    faqPageSchema(REVIEW_FAQS),
  ];

  return (
    <PublicLayout>
      <JsonLd data={graph(...schemas)} />
      <div className="under-public-header mx-auto max-w-6xl px-4 py-6 sm:py-10">
        <ReviewsClient
          slug={slug}
          companyName={company.companyName}
          companyLogo={company.logo}
          initialStats={stats as InitialStats | null}
          appOrigin={appOrigin}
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
              { name: 'Reviews' },
            ]}
            withSchema={false}
          />
        </div>
      </div>
    </PublicLayout>
  );
}
