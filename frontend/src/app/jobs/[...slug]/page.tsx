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
import LinkGroupsNav from '@/components/seo/LinkGroupsNav';
import { listNeighbours, pageFromQuery } from '@/lib/list-address';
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
import {
  fetchRelatedLandings,
  jobPageLinks,
  landingTrail,
  pageFacts,
  relatedLandings,
} from '@/lib/job-landings';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import {
  fetchJobListView,
  fetchTopJobsForPreset,
  fetchTotalForPreset,
  type PublicJobListItem,
} from '@/lib/landing-search';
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

  // Each page of the landing's own list is a page of its own (5 Dec 2026):
  // its jobs differ from page 1's, so it credits itself, not page 1
  const preset = presetFromSlug(match);
  const [view, landingTotal, everyJob] = await Promise.all([
    fetchJobListView(preset, sp, canonical),
    fetchTotalForPreset(preset, 'landingCounts'),
    fetchTotalForPreset({}, 'landingCounts'),
  ]);
  if (view.missing) notFound();
  const { page, lastPage } = view;
  const ofPages = lastPage ? ` of ${lastPage.toLocaleString('en-IN')}` : '';
  const about = `${hero.h1}. ${hero.subtitle}. Search, save and set job alerts on Hire Adda.`;

  return buildMetadata({
    title: page > 1 ? `${hero.h1} — Page ${page}${ofPages}` : hero.h1,
    description: page > 1 ? `Page ${page}${ofPages}: ${about}` : about,
    url: view.pageUrl,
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
  const pageNum = pageFromQuery(sp);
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
    // The landing pages it's on (5 Dec 2026): its breadcrumbs' place and role, and its links
    const links = jobPageLinks(data.landings, data.job.company?.companyName);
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
        ...links.trail.map((crumb) => ({ name: crumb.name, url: crumb.href })),
        { name: data.job.title, url: `/jobs/${match.fullSlug}` },
      ]),
    );
    return (
      <PublicLayout inAppForLoggedIn>
        <JsonLd id="jsonld-job-detail" data={jsonLd} />
        <PublicJobDetailView data={data} links={links} />
      </PublicLayout>
    );
  }

  // Listing variant — apply preset filters + custom H1/SEO copy.
  const preset = presetFromSlug(match);
  const row = await curatedListingFor(match);
  const hero = landingHero(match, row);
  const seoIntro = composeSeoIntro(match, hero.h1);
  const canonical = landingCanonical(match, segments, row);

  // The page of jobs the address asks for (its own HTML), the related pages
  // and the questions, fetched together
  const [view, faqs, neighbours] = await Promise.all([
    fetchJobListView(preset, sp, canonical),
    Promise.resolve(getPublicJobsFaqs('en', 6)),
    fetchRelatedLandings(canonical, pageFacts(match)),
  ]);
  if (view.missing) notFound();
  const { filtered, list, pageUrl, initialResults } = view;
  // The landing's own list, as the server fetched this page of it
  const ownPage = !filtered && list ? list : null;
  // Its latest 10: its first page has them already
  const topJobs: PublicJobListItem[] =
    ownPage && pageNum === 1 ? ownPage.items.slice(0, 10) : await fetchTopJobsForPreset(preset, 10);
  // What the page's markup lists: its own jobs, or the latest on a view of the landing's
  const listed: PublicJobListItem[] = ownPage ? ownPage.items : topJobs;
  // The same role in other cities, other roles here, the places above and
  // inside this one: only pages worth indexing.
  const related = relatedLandings(match, neighbours.landings, canonical, 12, neighbours);
  // Its place's pages above it, for its breadcrumbs (5 Dec 2026)
  const trail = landingTrail(match, neighbours.landings, neighbours.parents, canonical);
  const laterPage = pageNum > 1 && !filtered;
  // Previous and next of the landing's own pages (a filtered view is the landing's)
  const { prev: prevHref, next: nextHref } = listNeighbours(view, canonical);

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
    url: pageUrl,
    name: pageNum > 1 && !filtered ? `${hero.h1} — Page ${pageNum}` : `${hero.h1} — Hire Adda`,
    description: `${hero.h1}. ${hero.subtitle}.`,
    speakableCssSelectors: ['h1', '.hero-subtitle', '[data-speakable]'],
  };

  const jsonLd = graph(
    usesCollectionPage
      ? collectionPageSchema({ ...pageSchemaInput, numberOfItems: listed.length })
      : webPageSchema(pageSchemaInput),
    breadcrumbSchema([
      { name: 'Home', url: '/' },
      { name: 'Jobs', url: '/jobs' },
      ...trail.map((crumb) => ({ name: crumb.name, url: crumb.href })),
      { name: hero.h1, url: canonical },
      ...(laterPage ? [{ name: `Page ${pageNum}`, url: pageUrl }] : []),
    ]),
    // ItemList of the jobs this page shows — Google extracts this for the
    // jobs-rich-result SERP carousel.
    jobPostingListSchema(
      pageUrl,
      listed
        .filter((j) => j.seoMode !== 'NOINDEX')
        .map((j) => ({
          url: j.slug ? `/jobs/${j.slug}` : `/jobs`,
          title: j.title,
          hiringOrganizationName: j.company?.companyName ?? 'Hire Adda',
        })),
    ),
    // FAQPage on every landing's own page, the same questions the page shows
    // (FaqSection at the end); not again on each of its later pages
    ...(pageUrl === canonical
      ? [faqPageSchema(faqs.map((f) => ({ question: f.question, answer: f.answer })))]
      : []),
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
        initialResults={initialResults}
      />

      {/* ── Server-rendered job links ──
          Same fix as /jobs. `topJobs` was already fetched above but reached
          ONLY the ItemList JSON-LD, so all ~648 programmatic listing pages
          shipped zero crawlable links to any job. (The list's own cards are
          in the HTML too since 5 Dec 2026: `initialResults`.)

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
      <LinkGroupsNav label="Related job searches" groups={related} />

      {/* ── FAQ ── the questions the FAQPage JSON-LD above lists, shown
          (13 Nov 2026). Server-rendered, every answer in the HTML. */}
      <FaqSection faqs={faqs} />

      {/* Breadcrumbs — bottom placement, as on /jobs (5 Dec 2026: the page
          had them only in its markup). Their schema is in the JSON-LD above. */}
      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs
            items={[
              { name: 'Jobs', href: '/jobs' },
              ...trail,
              ...(laterPage
                ? [{ name: hero.h1, href: canonical }, { name: `Page ${pageNum}` }]
                : [{ name: hero.h1 }]),
            ]}
            withSchema={false}
          />
        </div>
      </div>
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
