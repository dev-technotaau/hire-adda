import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { htmlToText } from '@/lib/html-text';
import PublicLayout from '@/components/layout/PublicLayout';
import JsonLd from '@/components/seo/JsonLd';
import {
  breadcrumbSchema,
  graph,
  webPageSchema,
  organizationSchema,
  employerAggregateRatingSchema,
  companySchema,
  companyVideoSchema,
  imageGallerySchema,
} from '@/lib/json-ld';
import { videoEmbedOf } from '@/lib/video-embed';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
// Helper + type live in a non-'use client' module so this server
// component can import them directly. Importing from CompanyDetailTabs
// (which carries `'use client'`) raises a "client function from server"
// error at SSR time under Next.js 16.
import {
  deriveAvailableCompanyTabs,
  type CompanyTabKey,
} from '@/components/company-search/company-tabs-helpers';
// The page itself (cover, header, tabs, panels, rail, breadcrumbs): shared
// with the employer's own "Preview as candidate"
import CompanyPublicView from '@/components/company-search/CompanyPublicView';
import { fetchCompanyBySlug } from '@/lib/company-fetch';
import { fetchCompanyJobsTab, fetchCompanyListPage } from '@/lib/company-list';
import { companyJobsQuery } from '@/lib/company-jobs-tab';
import { companyPageLinks, fetchCompanyLandingLinks } from '@/lib/site-lists';

export const revalidate = 300;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const data = await fetchCompanyBySlug(slug);
  if (!data?.company) {
    return buildMetadata({ title: 'Company not found', url: `/companies/${slug}` });
  }
  const c = data.company;
  const facts = [
    c.isVerified ? 'Verified employer' : null,
    c.industry ? `${c.industry} industry` : null,
    c.companySize ? `${c.companySize} employees` : null,
  ].filter(Boolean);
  return buildMetadata({
    title: data.unclaimed
      ? `${c.companyName} — ${data.reviewsOpen === false ? 'Jobs' : 'Jobs and reviews'}`
      : `${c.companyName} — Jobs, culture, and reviews`,
    description:
      c.tagline ||
      htmlToText(c.description).slice(0, 160) ||
      `Browse ${data.openJobsCount} open jobs at ${c.companyName} on Hire Adda.${facts.length ? ` ${facts.join(', ')}.` : ''}`,
    url: `/companies/${slug}`,
    // An unclaimed profile is indexed like any company page until the employer
    // opts out (external-jobs-free-routes-scope.md §3.8, task 1.20).
    noindex: Boolean(data.noindex),
  });
}

export default async function CompanyDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const data = await fetchCompanyBySlug(slug);
  // A company merged into another lives at its new address now.
  if (data?.redirectTo?.slug) permanentRedirect(`/companies/${data.redirectTo.slug}`);
  if (!data?.company) notFound();
  const { company } = data;
  const averageRating = data.averageRating ?? 0;
  const totalReviews = data.totalReviews ?? 0;

  // Tab availability derived from the data — auto-hides empty tabs.
  const availableTabs = deriveAvailableCompanyTabs(company);
  const requested = (sp?.tab as CompanyTabKey | undefined) ?? 'overview';
  const activeTab: CompanyTabKey = availableTabs.has(requested) ? requested : 'overview';

  // Its industry's and place's company pages, its jobs page, and more
  // companies of its industry (5 Dec 2026): the page linked none of them.
  // The Jobs tab's view, read on the server too: its jobs in the HTML
  const jobsQuery = activeTab === 'jobs' ? companyJobsQuery(sp) : null;
  const [landings, sameIndustry, jobsView] = await Promise.all([
    fetchCompanyLandingLinks(),
    company.industry ? fetchCompanyListPage({ industry: company.industry }, 1) : null,
    jobsQuery ? fetchCompanyJobsTab(slug, jobsQuery) : null,
  ]);
  const links = companyPageLinks({
    slug,
    name: company.companyName,
    industry: company.industry,
    city: company.city,
    state: company.state,
    openJobs: data.openJobsCount ?? 0,
    landings,
    sameIndustry: sameIndustry?.items ?? [],
  });

  // The employer's Organization, with its city and state when it has them.
  // Never LocalBusiness: that's a shop or office customers walk into, and an
  // employer isn't one (lib/json-ld.ts companySchema).
  const companyEntity = companySchema({
    url: `/companies/${slug}`,
    name: company.companyName,
    description: company.tagline ?? company.description ?? undefined,
    logo: company.logo ?? undefined,
    industry: company.industry ?? undefined,
    website: company.website ?? undefined,
    ...(company.city && company.state
      ? {
          address: {
            addressLocality: company.city as string,
            addressRegion: company.state as string,
            addressCountry: (company as { country?: string | null }).country ?? 'IN',
          },
        }
      : {}),
  });

  // The office photos, on the Gallery tab that shows them (13 Nov 2026).
  // ImageGallery is a page type, so it describes that view, at its own
  // address; the other tabs don't show the photos and don't carry it.
  const officePhotos =
    activeTab === 'gallery' && Array.isArray(company.officePhotos)
      ? (
          company.officePhotos as Array<{ url?: string; caption?: string; location?: string }>
        ).filter((p): p is { url: string; caption?: string; location?: string } => Boolean(p?.url))
      : [];

  // The company's video, on the tabs that show it: the Overview's photos and
  // video card, and the Gallery (4 Dec 2026)
  const video = videoEmbedOf(company.companyVideoUrl);
  const videoJsonLd =
    (activeTab === 'overview' || activeTab === 'gallery') && video && video.kind !== 'link'
      ? companyVideoSchema({
          url: `/companies/${slug}`,
          companyName: company.companyName,
          tagline: company.tagline,
          video,
          picture: data.videoPicture,
          uploadDate: company.createdAt,
        })
      : null;

  const jsonLd = graph(
    organizationSchema(),
    companyEntity,
    ...(videoJsonLd ? [videoJsonLd] : []),
    ...(officePhotos.length > 0
      ? [
          imageGallerySchema({
            url: `/companies/${slug}?tab=gallery`,
            name: `${company.companyName} office photos`,
            // Each caption as the page shows it: caption · location
            images: officePhotos.map((p) => ({
              url: p.url,
              caption: [p.caption, p.location].filter(Boolean).join(' · ') || undefined,
            })),
          }),
        ]
      : []),
    webPageSchema({
      url: `/companies/${slug}`,
      name: `${company.companyName} — Hire Adda`,
      description: company.tagline ?? `Open jobs at ${company.companyName} on Hire Adda`,
      // Speakable: voice assistants read company name + tagline.
      speakableCssSelectors: ['h1', '[data-speakable]'],
    }),
    breadcrumbSchema([
      { name: 'Home', url: '/' },
      { name: 'Companies', url: '/companies' },
      { name: company.companyName, url: `/companies/${slug}` },
    ]),
    // The employer's rating from its employees' reviews, the type Google
    // shows beside its jobs: only with real reviews (never fake the schema).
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
  );

  return (
    <PublicLayout>
      <JsonLd id="jsonld-company-detail" data={jsonLd} />
      <CompanyPublicView
        data={data}
        slug={slug}
        activeTab={activeTab}
        availableTabs={availableTabs}
        links={links}
        initialJobs={jobsQuery && jobsView ? { query: jobsQuery, result: jobsView } : undefined}
      />
    </PublicLayout>
  );
}
