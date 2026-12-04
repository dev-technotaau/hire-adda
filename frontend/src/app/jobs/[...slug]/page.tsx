import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import { jobSlugTag } from '@/lib/cache-tags';
import { htmlToText } from '@/lib/html-text';
import PublicLayout from '@/components/layout/PublicLayout';
import PublicJobListingShell, {
  type PresetChip,
} from '@/components/job-search/PublicJobListingShell';
import PublicJobDetailView from '@/components/job-search/PublicJobDetailView';
import JsonLd from '@/components/seo/JsonLd';
import {
  breadcrumbSchema,
  collectionPageSchema,
  companySchema,
  faqPageSchema,
  graph,
  jobPostingListSchema,
  webPageSchema,
  jobPostingSchema,
} from '@/lib/json-ld';
import { jobPostingInputFor } from '@/lib/job-posting-markup';
import { generateMetadata as buildMetadata, PaginationLinks } from '@/components/common/SEO';

const LISTING_PAGE_SIZE = 20;
import {
  parseJobSearchSlug,
  presetFromSlug,
  defaultHeroFromSlug,
  curatedSlugCandidates,
  indiaRedirect,
  placeName,
  roleLabel,
  type JobSearchSlugMatch,
} from '@/lib/job-slug-resolver';
import { curatedHref } from '@/lib/curated-href';
import { landingWorthIndexing } from '@/lib/landing-index';
import { fetchRelatedLandings, pageFacts, relatedLandings } from '@/lib/job-landings';
import { fetchTopJobsForPreset, fetchTotalForPreset } from '@/lib/landing-search';
import { fetchCuratedListing, type CuratedListing } from '@/services/curated.service';
import { getPublicJobsFaqs } from '@/data/faqs';
import FaqSection from '@/components/common/FaqSection';
import type { PublicJobDetailResult } from '@/services/public-jobs.service';
import type { ExternalJobInfo } from '@/types/job';
import { serverRenderHeaders } from '@/lib/server-api';

export const revalidate = 300;

/**
 * The job, or null when the API says it doesn't exist or no longer takes
 * applications (a 404); any other failure throws (an error page, not "not
 * found" for a live job).
 */
async function fetchJobBySlug(slug: string): Promise<PublicJobDetailResult | null> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  const res = await fetch(`${apiBase}/public/jobs/${encodeURIComponent(slug)}`, {
    headers: serverRenderHeaders(),
    // A job its source closed should leave quickly (task 1.18): the tag drops
    // it within seconds of the change, as the backend's own cache is
    // (cache-handler.cjs); the minute is the fallback without the shared cache.
    next: { revalidate: 60, tags: [jobSlugTag(slug)] },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Job "${slug}": the API answered ${res.status}`);
  const body = await res.json();
  return body?.data ?? null;
}

/**
 * Whether search engines may index a job page. A job from another source
 * follows its SEO mode (NOINDEX when it failed the quality gate, or waits
 * for a place in the day's quota of new indexable pages).
 * A soft-hidden job keeps its page, its index state and its sitemap entry
 * (it is usually back within hours); it only loses its JobPosting markup.
 */
function jobIndexable(external: ExternalJobInfo | null | undefined): boolean {
  return !external || external.seoMode !== 'NOINDEX';
}

/**
 * A role page's role as a removable chip (the listing shows it): without it,
 * every job of the page's place, or of its years of experience, or all jobs.
 */
function rolePresetChips(match: JobSearchSlugMatch): PresetChip[] {
  switch (match.kind) {
    case 'role':
      return [{ key: 'role', label: roleLabel(match.role), without: '/jobs' }];
    case 'role-city':
      return [{ key: 'role', label: roleLabel(match.role), without: `/jobs/in/${match.city}` }];
    case 'role-experience':
      return [
        {
          key: 'role',
          label: roleLabel(match.role),
          without: `/jobs/jobs-for-${match.experienceYears}-years-experience${
            match.city ? `-in-${match.city}` : ''
          }`,
        },
      ];
    default:
      return [];
  }
}

/** The curated listing behind a landing page, when it has one. */
async function curatedListingFor(match: JobSearchSlugMatch): Promise<CuratedListing | null> {
  for (const slug of curatedSlugCandidates(match)) {
    const row = await fetchCuratedListing(slug);
    if (row) return row;
  }
  return null;
}

/** The page's heading: the listing's own where it has one, else one from its address. */
function landingHero(match: JobSearchSlugMatch, row: CuratedListing | null) {
  const fallback = defaultHeroFromSlug(match);
  return {
    h1: row?.heroH1 || fallback.h1,
    subtitle: row?.heroSubtitle || fallback.subtitle,
  };
}

/**
 * The address search engines should credit. A listing's own page (or the page
 * it says shows the same jobs); every role+city alias collapses to the
 * gold-standard `{role}-jobs-in-{city}` form; everything else its own URL.
 */
function landingCanonical(
  match: JobSearchSlugMatch,
  segments: string[],
  row: CuratedListing | null,
): string {
  if (match.kind === 'role-city') return `/jobs/${match.role}-jobs-in-${match.city}`;
  const at = (city?: string) => (city ? `-in-${city}` : '');
  if (match.kind === 'role-experience') {
    return `/jobs/${match.role}-jobs-for-${match.experienceYears}-years-experience${at(match.city)}`;
  }
  if (match.kind === 'experience') {
    return `/jobs/jobs-for-${match.experienceYears}-years-experience${at(match.city)}`;
  }
  if (match.kind === 'district' || match.kind === 'state') return `/jobs/in/${match.city}`;
  if (row) {
    const named = row.filterPreset?.canonical;
    return typeof named === 'string' ? named : curatedHref(row);
  }
  return `/jobs/${segments.join('/')}`;
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const { slug } = await params;
  const sp = await searchParams;
  const segments = slug ?? [];
  const match = parseJobSearchSlug(segments);
  // "...in India" is the page without a place (the page redirects there).
  const india = indiaRedirect(match);
  if (india) return buildMetadata({ title: 'Jobs in India', url: india });

  if (match.kind === 'detail') {
    const data = await fetchJobBySlug(match.fullSlug);
    if (!data?.job) {
      return buildMetadata({ title: 'Job not found', url: `/jobs/${segments.join('/')}` });
    }
    const j = data.job;
    const external = j.external ?? null;
    const metadata = buildMetadata({
      title: `${j.title} at ${j.company?.companyName ?? 'Hire Adda'}`,
      // The job summary when it has one (D8), else the description's start
      description:
        (j.summary?.trim() ? j.summary.replace(/\s+/g, ' ').trim().slice(0, 160) : undefined) ??
        (j.description != null ? htmlToText(j.description).slice(0, 160) : undefined) ??
        (external
          ? `${j.title} at ${j.company?.companyName ?? 'the employer'}. Apply on the employer's site.`
          : `Apply for ${j.title} at ${j.company?.companyName ?? 'Hire Adda'}${j.company?.isVerified ? ' — verified employer' : ''}.`),
      url: `/jobs/${match.fullSlug}`,
      noindex: !jobIndexable(external),
    });
    // CANONICAL_SOURCE: search engines credit the posting at its source.
    if (external?.seoMode === 'CANONICAL_SOURCE' && external.canonicalUrl) {
      metadata.alternates = { canonical: external.canonicalUrl };
    }
    return metadata;
  }

  const row = await curatedListingFor(match);
  const hero = landingHero(match, row);
  const canonical = landingCanonical(match, segments, row);

  // Pagination link tags for the listing variants — same canonical
  // points to page 1 to avoid duplicate-content; prev/next encode the
  // adjacent pages so Bing/Yandex/screen-readers can navigate.
  const pageNum = Math.max(1, Number(sp?.page ?? '1') || 1);
  const preset = presetFromSlug(match);
  const [total, landingTotal, everyJob] = await Promise.all([
    fetchTotalForPreset(preset),
    fetchTotalForPreset(preset, 'landingCounts'),
    fetchTotalForPreset({}, 'landingCounts'),
  ]);
  const totalPages = Math.max(1, Math.ceil((total ?? 0) / LISTING_PAGE_SIZE));
  const prev =
    pageNum > 1 ? (pageNum === 2 ? canonical : `${canonical}?page=${pageNum - 1}`) : undefined;
  const next = pageNum < totalPages ? `${canonical}?page=${pageNum + 1}` : undefined;

  return buildMetadata({
    title: pageNum > 1 ? `${hero.h1} — Page ${pageNum} of ${totalPages}` : hero.h1,
    description: `${hero.h1}. ${hero.subtitle}. Search, save and set job alerts on Hire Adda.`,
    url: canonical,
    pagination: { prev, next },
    // Empty landings, and ones listing nearly every job (the main list under
    // another name), stay out of the index and the sitemap (task 1.20). A
    // district's or a state's page is indexed even when it shows the same jobs
    // as a place in it (owner decision, 5 Nov 2026).
    noindex: !landingWorthIndexing(landingTotal, everyJob),
  });
}

export default async function JobsCatchAllPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const pageNum = Math.max(1, Number(sp?.page ?? '1') || 1);
  const segments = slug ?? [];
  const match = parseJobSearchSlug(segments);

  if (match.kind === 'unknown' && segments.length === 0) {
    notFound();
  }
  // India is every job: "...in India" is the page without a place.
  const india = indiaRedirect(match);
  if (india) permanentRedirect(india);

  // Job detail page — slug ends in 8-char shortid.
  if (match.kind === 'detail') {
    const data = await fetchJobBySlug(match.fullSlug);
    if (!data?.job) notFound();
    // JobPosting markup (lib/job-posting-markup.ts): every native job; a job
    // from another source only when its page shows the whole posting.
    const posting = jobPostingInputFor(data.job, `/jobs/${match.fullSlug}`);
    const jsonLd = graph(
      // Speakable on the detail page → voice answer query is "tell me about
      // <job title> at <company>". Read H1 + intro + the job-summary card.
      webPageSchema({
        url: `/jobs/${match.fullSlug}`,
        name: `${data.job.title} at ${data.job.company?.companyName ?? 'Hire Adda'}`,
        description:
          (data.job.summary?.trim()
            ? data.job.summary.replace(/\s+/g, ' ').trim().slice(0, 160)
            : undefined) ??
          (data.job.description != null
            ? htmlToText(data.job.description).slice(0, 160)
            : undefined) ??
          `Apply for ${data.job.title} on Hire Adda`,
        speakableCssSelectors: ['h1', '[data-speakable]'],
      }),
      ...(posting ? [jobPostingSchema(posting)] : []),
      // Standalone Organization payload for the hiring company —
      // §8.2 of the master plan calls for both JobPosting (with inline
      // hiringOrganization) AND a top-level Organization so Google
      // can link the job to the company's knowledge-graph entry.
      ...(data.job.company?.companyName
        ? [
            companySchema({
              // Not a hidden company's page (its owner hid it, or it's under review)
              url:
                data.job.company.slug && data.job.company.publicSearchable !== false
                  ? `/companies/${data.job.company.slug}`
                  : `/jobs/${match.fullSlug}`,
              name: data.job.company.companyName,
              logo: data.job.company.logo ?? undefined,
            }),
          ]
        : []),
      breadcrumbSchema([
        { name: 'Home', url: '/' },
        { name: 'Jobs', url: '/jobs' },
        { name: data.job.title, url: `/jobs/${match.fullSlug}` },
      ]),
    );
    return (
      <PublicLayout inAppForLoggedIn>
        <JsonLd id="jsonld-job-detail" data={jsonLd} />
        <PublicJobDetailView data={data} />
      </PublicLayout>
    );
  }

  // Listing variant — apply preset filters + custom H1/SEO copy.
  const preset = presetFromSlug(match);
  const row = await curatedListingFor(match);
  const hero = landingHero(match, row);
  const seoIntro = composeSeoIntro(match, hero.h1);
  const canonical = landingCanonical(match, segments, row);

  // Concurrent fetch — top 10 results for ItemList JSON-LD + total
  // count for pagination prev/next link tags.
  const [topJobs, faqs, total, neighbours] = await Promise.all([
    fetchTopJobsForPreset(preset, 10),
    Promise.resolve(getPublicJobsFaqs('en', 6)),
    fetchTotalForPreset(preset),
    fetchRelatedLandings(canonical, pageFacts(match)),
  ]);
  // The same role in other cities, other roles here: only pages worth indexing.
  const related = relatedLandings(match, neighbours.landings, canonical);
  const totalPages = Math.max(1, Math.ceil((total ?? 0) / LISTING_PAGE_SIZE));
  const prevHref =
    pageNum > 1 ? (pageNum === 2 ? canonical : `${canonical}?page=${pageNum - 1}`) : undefined;
  const nextHref = pageNum < totalPages ? `${canonical}?page=${pageNum + 1}` : undefined;

  // Curated landings (category, department, qualification, collection,
  // curated, role, city) get CollectionPage; role+city + role+exp variants
  // are tightly-scoped search-result pages. Use WebPage for both — Google
  // maps both shapes equally well.
  const usesCollectionPage =
    match.kind === 'category' ||
    match.kind === 'department' ||
    match.kind === 'qualification' ||
    match.kind === 'collection' ||
    match.kind === 'curated' ||
    match.kind === 'city' ||
    match.kind === 'district' ||
    match.kind === 'state';

  const pageSchemaInput = {
    url: canonical,
    name: `${hero.h1} — Hire Adda`,
    description: `${hero.h1}. ${hero.subtitle}.`,
    speakableCssSelectors: ['h1', '.hero-subtitle', '[data-speakable]'],
  };

  const jsonLd = graph(
    usesCollectionPage
      ? collectionPageSchema({ ...pageSchemaInput, numberOfItems: topJobs.length })
      : webPageSchema(pageSchemaInput),
    breadcrumbSchema([
      { name: 'Home', url: '/' },
      { name: 'Jobs', url: '/jobs' },
      { name: hero.h1, url: canonical },
    ]),
    // ItemList of top results — Google extracts this for the
    // jobs-rich-result SERP carousel.
    jobPostingListSchema(
      canonical,
      topJobs
        .filter((j) => j.seoMode !== 'NOINDEX')
        .map((j) => ({
          url: j.slug ? `/jobs/${j.slug}` : `/jobs`,
          title: j.title,
          hiringOrganizationName: j.company?.companyName ?? 'Hire Adda',
        })),
    ),
    // FAQPage on every listing variant, the same questions the page shows
    // (FaqSection at the end).
    faqPageSchema(faqs.map((f) => ({ question: f.question, answer: f.answer }))),
  );

  return (
    <PublicLayout>
      <JsonLd id="jsonld-jobs-listing" data={jsonLd} />
      <PaginationLinks prev={prevHref} next={nextHref} />
      <PublicJobListingShell
        initialFilters={preset}
        presetChips={rolePresetChips(match)}
        heroH1={hero.h1}
        heroSubtitle={hero.subtitle}
        seoIntro={seoIntro}
      />

      {/* ── Server-rendered job links ──
          Same fix as /jobs. `topJobs` was already fetched above but reached
          ONLY the ItemList JSON-LD, so all ~648 programmatic listing pages
          shipped zero crawlable links to any job.

          These are PRESET-FILTERED (`fetchTopJobsForPreset(preset, 10)`), so
          each role/city page gets its own set. That also gives these pages
          genuine differentiation — they were otherwise near-identical to one
          another, which is its own indexing problem.

          Deliberately NOT wrapped in <Suspense>: a boundary would stream this
          into `<div hidden>` and hide it from non-JS crawlers again, which is
          the bug this change exists to remove. Guarded on length so a failed
          fetch renders nothing rather than an empty indexable section. */}
      {topJobs.length > 0 && (
        <nav aria-label={`Latest ${hero.h1}`} className="border-t border-[var(--border)] bg-white">
          <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
            <h2 className="text-lg font-semibold text-[var(--text)]">Latest {hero.h1}</h2>
            <ul className="mt-4 grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
              {topJobs
                .filter((j) => j.slug)
                .map((j) => (
                  <li key={j.id} className="text-sm">
                    <Link
                      href={`/jobs/${j.slug}`}
                      className="text-primary hover:underline focus-visible:underline"
                    >
                      {j.title}
                    </Link>
                    {j.company?.companyName ? (
                      <span className="text-[var(--text-muted)]"> — {j.company.companyName}</span>
                    ) : null}
                  </li>
                ))}
            </ul>
          </div>
        </nav>
      )}

      {/* ── Related searches ──
          Links to the landing pages next to this one (lib/job-landings.ts), so
          every page in the sitemap is also reached from the site. Server-rendered
          and outside <Suspense> for the same reason as the list above. */}
      {related.length > 0 && (
        <nav aria-label="Related job searches" className="border-t border-[var(--border)] bg-white">
          <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
            {related.map((group) => (
              <div key={group.heading}>
                <h2 className="text-lg font-semibold text-[var(--text)]">{group.heading}</h2>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {group.links.map((link) => (
                    <li key={link.href}>
                      <Link
                        href={link.href}
                        className="inline-flex rounded-full border border-[var(--border)] px-3 py-1 text-sm text-[var(--text-secondary)] transition-colors hover:border-[var(--primary)] hover:text-[var(--primary)] focus-visible:border-[var(--primary)] focus-visible:text-[var(--primary)]"
                      >
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </nav>
      )}

      {/* ── FAQ ── the questions the FAQPage JSON-LD above lists, shown
          (13 Nov 2026). Server-rendered, every answer in the HTML. */}
      <FaqSection faqs={faqs} />
    </PublicLayout>
  );
}

/**
 * Compose a 40–60-word answer-friendly intro paragraph for AEO. Search
 * engines + AI crawlers extract this as the direct answer to queries
 * like "web developer jobs in noida".
 */
function composeSeoIntro(match: JobSearchSlugMatch, heading: string): string {
  // Each branch must produce a 40–60 word, answer-friendly paragraph.
  // Voice assistants + AI search engines extract this as the direct
  // answer to user queries. Use plain prose, name the surface
  // explicitly, and end with the value-prop.
  switch (match.kind) {
    case 'role-city':
      return `Browse the latest ${heading} on Hire Adda, with salary ranges in Indian rupees. Filter by experience, work mode, salary and shift to find your match, save the jobs you like, and set alerts for new openings. Free for candidates.`;
    case 'role-experience':
      return `Looking for ${heading}? Hire Adda lists openings ${match.city ? `in ${placeName(match.city)}` : 'across India'} that match your seniority. Filter by salary, work mode and shift, save the search, and get alerts when new openings arrive. Free for candidates.`;
    case 'experience':
      return `Browse ${heading} on Hire Adda: openings ${match.city ? `in ${placeName(match.city)}` : 'across India'} for people with this much experience, across IT, sales, finance, operations and more. Filter by salary and work mode, save jobs, and set alerts for new openings. Free for candidates.`;
    case 'city':
      return `Find the latest ${heading} on Hire Adda, across IT, sales, marketing, finance, healthcare, manufacturing and more. Filter by experience, salary and work mode, save jobs, and get email alerts for new openings. Free for candidates.`;
    case 'district':
      return `Find the latest ${heading} on Hire Adda, in every town of the district, across IT, sales, manufacturing, finance and more. Filter by experience, salary and work mode, save jobs, and get email alerts for new openings. Free for candidates.`;
    case 'state':
      return `Find the latest ${heading} on Hire Adda, in every city and town of the state, across IT, sales, manufacturing, finance, healthcare and more. Filter by city, experience and salary, save jobs, and get email alerts for new openings. Free for candidates.`;
    case 'role':
      return `Looking for ${heading}? Hire Adda lists these openings across India, from freshers to senior leadership. Filter by city, experience and salary to narrow the results, save the jobs you like, and set alerts for new openings. Free for candidates.`;
    case 'curated':
    case 'collection':
      return `Browse ${heading} on Hire Adda, with openings from employers across India. Filter by location, experience and salary, save searches, and set alerts for new openings. Free for candidates.`;
    case 'category':
      return `Explore ${heading} on Hire Adda, for freshers and experienced candidates alike. Filter by city, salary and work mode, save the jobs you like, and set alerts for new openings. Free for candidates.`;
    case 'department':
      return `Browse ${heading} on Hire Adda, at every level from junior roles to leadership. Filter by location, salary and work mode, save jobs, and set alerts for new openings. Free for candidates.`;
    case 'qualification':
      return `Find ${heading} on Hire Adda, across IT, finance, healthcare, sales and more. Filter by city, experience and salary, save the jobs you like, and set alerts for new openings. Free for candidates.`;
    default:
      return 'Browse the latest jobs on Hire Adda, India’s job portal. Search by job title, skills or company, and filter by location, experience, salary and work mode. Save jobs and set alerts for new openings. Free for all candidates.';
  }
}
