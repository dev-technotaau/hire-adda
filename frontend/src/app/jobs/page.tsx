import type { Metadata } from 'next';
import IntentLink from '@/components/common/IntentLink';
import { notFound } from 'next/navigation';
import PublicLayout from '@/components/layout/PublicLayout';
import { serverRenderHeaders } from '@/lib/server-api';
import PublicJobListingShell from '@/components/job-search/PublicJobListingShell';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import {
  breadcrumbSchema,
  collectionPageSchema,
  datasetSchema,
  faqPageSchema,
  graph,
  jobPostingListSchema,
  PUBLIC_LISTS_SINCE,
  webPageSchema,
} from '@/lib/json-ld';
import { generateMetadata as buildMetadata, PaginationLinks } from '@/components/common/SEO';
import { getPublicJobsFaqs } from '@/data/faqs';
import FaqSection from '@/components/common/FaqSection';
import { fetchPublicCounts } from '@/lib/public-counts';
import { listChangedAt } from '@/lib/sitemap-shards';
import { fetchJobListView } from '@/lib/landing-search';
import { listNeighbours } from '@/lib/list-address';
import { fetchBrowseJobGroups } from '@/lib/site-lists';
import LinkGroupsNav from '@/components/seo/LinkGroupsNav';

export const revalidate = 300;

interface PublicJobListItem {
  id: string;
  slug?: string | null;
  title: string;
  company?: { companyName?: string | null } | null;
  /** NOINDEX: an external job search engines may not index yet */
  seoMode?: string | null;
}

interface PublicJobsResponse {
  items: PublicJobListItem[];
  total: number;
}

type PageQuery = Record<string, string | string[] | undefined>;

async function fetchPublicJobs(page: number, limit = 10): Promise<PublicJobsResponse> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  try {
    // A server render: real totals and every page, not the guest cap.
    const res = await fetch(`${apiBase}/public/jobs?limit=${limit}&page=${page}`, {
      headers: serverRenderHeaders(),
      next: { revalidate: 300 },
    });
    if (!res.ok) return { items: [], total: 0 };
    const body = await res.json();
    return {
      items: (body?.data?.items ?? []) as PublicJobListItem[],
      total: Number(body?.data?.pagination?.total ?? 0),
    };
  } catch {
    return { items: [], total: 0 };
  }
}

/**
 * What an address of /jobs shows (lib/landing-search.ts, 5 Dec 2026): each
 * page of the whole list is a page of its own, with its jobs in the HTML; a
 * filtered view credits /jobs.
 */
const listView = (query: PageQuery) => fetchJobListView({}, query, '/jobs');

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<PageQuery>;
}): Promise<Metadata> {
  const view = await listView(await searchParams);
  if (view.missing) notFound();
  const { page, lastPage, pageUrl: canonical } = view;
  const ofPages = lastPage ? ` of ${lastPage.toLocaleString('en-IN')}` : '';

  return buildMetadata({
    title:
      page > 1
        ? `Find Jobs in India — Page ${page}${ofPages}`
        : 'Find Jobs in India — Latest openings',
    description:
      page > 1
        ? `Page ${page}${ofPages} of the latest jobs in India on Hire Adda. Filter by role, location, experience and skills, save jobs and set alerts for new openings.`
        : 'Browse the latest jobs in India on Hire Adda. Filter by role, location, experience and skills, save jobs and set alerts for new openings.',
    // Its own page from page 2 on; a filtered view credits the list
    url: canonical,
    keywords: ['jobs in India', 'job search', 'latest jobs', 'find jobs', 'hire adda jobs'],
  });
}

export default async function JobsListingPage({
  searchParams,
}: {
  searchParams: Promise<PageQuery>;
}) {
  const view = await listView(await searchParams);
  if (view.missing) notFound();
  const { page, filtered, list, pageUrl: canonical, initialResults } = view;
  // The whole list's own page, as the server fetched it
  const ownPage = !filtered && list ? list : null;

  const [latest, faqs, counts, changedAt, browse] = await Promise.all([
    // Its first page is the latest jobs already
    ownPage && page === 1
      ? Promise.resolve({ items: ownPage.items.slice(0, 10), total: ownPage.pagination.total })
      : fetchPublicJobs(1, 10),
    Promise.resolve(getPublicJobsFaqs('en', 8)),
    fetchPublicCounts(),
    listChangedAt('jobs'),
    // "Browse jobs" (5 Dec 2026): the biggest pages of each sort, linked from the list
    fetchBrowseJobGroups({
      cities: 24,
      states: 12,
      categories: 24,
      roles: 24,
      types: 12,
      popular: 16,
    }),
  ]);
  const topJobs: PublicJobListItem[] = latest.items;
  const total = ownPage ? ownPage.pagination.total : latest.total;
  // Previous and next of the whole list's pages (a filtered view is the list's)
  const { prev: prevHref, next: nextHref } = listNeighbours(view, '/jobs');
  // What the page lists: its own jobs, or the latest on a view of the list's
  const listed: PublicJobListItem[] = ownPage ? ownPage.items : topJobs;
  const name = page > 1 ? `Find Jobs in India — Page ${page}` : 'Find Jobs in India — Hire Adda';

  const jsonLd = graph(
    // CollectionPage — explicit type tells Google this is a listing,
    // not a single article. Pairs with the WebPage fallback below.
    collectionPageSchema({
      url: canonical,
      name,
      description: 'Browse the latest jobs in India on Hire Adda, updated daily.',
      numberOfItems: total,
      speakableCssSelectors: ['h1', '.hero-subtitle', '[data-speakable]'],
    }),
    webPageSchema({
      url: canonical,
      name,
      description: 'Browse the latest jobs in India on Hire Adda, updated daily.',
      speakableCssSelectors: ['h1', '.hero-subtitle', '[data-speakable]'],
    }),
    breadcrumbSchema([
      { name: 'Home', url: '/' },
      { name: 'Jobs', url: '/jobs' },
      ...(page > 1 && !filtered ? [{ name: `Page ${page}`, url: canonical }] : []),
    ]),
    // ItemList of the jobs this page shows — Google extracts this for the
    // rich "Jobs" SERP carousel (jobs-list rich result).
    jobPostingListSchema(
      canonical,
      listed
        .filter((j) => j.seoMode !== 'NOINDEX')
        .map((j) => ({
          url: j.slug ? `/jobs/${j.slug}` : `/jobs`,
          title: j.title,
          hiringOrganizationName: j.company?.companyName ?? 'Hire Adda',
        })),
    ),
    // The list's own page only: its questions and the board as a dataset are
    // described once, not on each of its pages (5 Dec 2026)
    ...(canonical === '/jobs'
      ? [
          // FAQPage — the 8 most-relevant candidate FAQs, which the page also
          // shows (FaqSection below). Same corpus the help center uses.
          faqPageSchema(faqs.map((f) => ({ question: f.question, answer: f.answer }))),
          // Dataset — registers the public job board with Google Dataset
          // Search and structured-data-aware AI engines (Perplexity, GPT
          // search). Hires + recruiters search Dataset Search for live
          // labour-market signals; this surfaces our index there.
          // Only what's true of it (5 Dec 2026): pay where the employer shares it,
          // when the list last changed, and its real start (PUBLIC_LISTS_SINCE)
          datasetSchema({
            url: '/jobs',
            name: 'Hire Adda — Public Job Board (India)',
            description:
              'Continuously-updated dataset of job postings across India. Every active listing has its role, company, location, employment type and posted date, and its salary range where the employer shares it.',
            ...(changedAt ? { dateModified: changedAt } : {}),
            datePublished: PUBLIC_LISTS_SINCE,
            spatialCoverage: 'India',
            temporalCoverage: `${PUBLIC_LISTS_SINCE}/..`,
            keywords: [
              'jobs',
              'employment',
              'recruitment',
              'India jobs',
              'job board',
              'job postings',
              'hire adda',
              'salary data',
            ],
            variables: [
              'Job title',
              'Company',
              'Location',
              'Employment type',
              'Salary range',
              'Date posted',
            ],
          }),
        ]
      : []),
  );

  return (
    <PublicLayout>
      <JsonLd id="jsonld-jobs" data={jsonLd} />
      <PaginationLinks prev={prevHref} next={nextHref} />
      <PublicJobListingShell
        heroH1="Find Your Next Job"
        heroSubtitle={
          counts?.activeJobs
            ? `Browse ${counts.activeJobs.toLocaleString('en-IN')} live jobs across India, updated daily`
            : 'Browse the latest openings across India, updated daily'
        }
        seoIntro="Hire Adda lists jobs across every Indian city and state, from freshers to senior roles. Search by job title, skills, or company; filter by location, experience, salary, work mode, shift, and more. Save jobs for later, and set alerts so the right roles find you."
        initialResults={initialResults}
      />

      {/* ── Server-rendered job links ──
          The latest jobs as plain links, on every page of the list (its own
          cards are in the HTML too since 5 Dec 2026: `initialResults`).

          Deliberately NOT wrapped in <Suspense>: a boundary here would stream
          this into `<div hidden>` and hide it from non-JS crawlers again,
          which is the bug this change exists to remove. `topJobs` is awaited
          at page level, so React blocks and emits it inline.

          Guarded on length so a failed fetch (the catch returns `items: []`)
          renders nothing rather than an empty, indexable section. */}
      {topJobs.length > 0 && (
        <nav aria-label="Latest jobs" className="border-t border-[var(--border)] bg-white">
          <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
            <h2 className="text-lg font-semibold text-[var(--text)]">Latest jobs</h2>
            <ul className="mt-4 grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
              {topJobs
                .filter((j) => j.slug)
                .map((j) => (
                  <li key={j.id} className="text-sm">
                    <IntentLink
                      href={`/jobs/${j.slug}`}
                      className="text-primary hover:underline focus-visible:underline"
                    >
                      {j.title}
                    </IntentLink>
                    {j.company?.companyName ? (
                      <span className="text-[var(--text-muted)]"> — {j.company.companyName}</span>
                    ) : null}
                  </li>
                ))}
            </ul>
          </div>
        </nav>
      )}

      {/* ── Browse jobs ── the biggest city, state and role pages, and popular
          searches (5 Dec 2026): links from the list to the pages under it */}
      <LinkGroupsNav label="Browse jobs" groups={browse} />

      {/* ── FAQ ── the questions the FAQPage JSON-LD above lists, shown
          (13 Nov 2026). Server-rendered, every answer in the HTML. */}
      <FaqSection faqs={faqs} />

      {/* Breadcrumbs — bottom placement. Schema is already in the
          page's combined `breadcrumbSchema()` JSON-LD above. */}
      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs
            items={
              page > 1 && !filtered
                ? [{ name: 'Jobs', href: '/jobs' }, { name: `Page ${page}` }]
                : [{ name: 'Jobs' }]
            }
            withSchema={false}
          />
        </div>
      </div>
    </PublicLayout>
  );
}
