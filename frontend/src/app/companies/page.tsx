import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import PublicLayout from '@/components/layout/PublicLayout';
import { EMPLOYERS_SEARCH_TAG } from '@/lib/cache-tags';
import { serverRenderHeaders } from '@/lib/server-api';
import PublicCompanyListingShell from '@/components/company-search/PublicCompanyListingShell';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import {
  breadcrumbSchema,
  collectionPageSchema,
  datasetSchema,
  faqPageSchema,
  graph,
  PUBLIC_LISTS_SINCE,
  webPageSchema,
} from '@/lib/json-ld';
import { generateMetadata as buildMetadata, PaginationLinks } from '@/components/common/SEO';
import { getPublicCompaniesFaqs } from '@/data/faqs';
import FaqSection from '@/components/common/FaqSection';
import { fetchPublicCounts } from '@/lib/public-counts';
import { listChangedAt } from '@/lib/sitemap-shards';
import { fetchCompanyListView } from '@/lib/company-list';
import { listNeighbours } from '@/lib/list-address';
import { fetchBrowseCompanyGroups } from '@/lib/site-lists';
import LinkGroupsNav from '@/components/seo/LinkGroupsNav';

export const revalidate = 300;

type PageQuery = Record<string, string | string[] | undefined>;

/**
 * What an address of /companies shows (lib/company-list.ts, 5 Dec 2026): each
 * page of the whole list is a page of its own, with its companies in the
 * HTML; a filtered view credits /companies.
 */
const listView = (query: PageQuery) => fetchCompanyListView({}, query, '/companies');

interface PublicCompanyListItem {
  id: string;
  slug?: string | null;
  companyName: string;
}

interface PublicCompaniesResponse {
  items: PublicCompanyListItem[];
  total: number;
}

async function fetchPublicCompanies(page: number, limit = 10): Promise<PublicCompaniesResponse> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  try {
    // A server render: real totals and every page, not the guest cap. The tag
    // drops it from every pod's cache when a company is added or changes.
    const res = await fetch(`${apiBase}/public/companies?limit=${limit}&page=${page}`, {
      headers: serverRenderHeaders(),
      next: { revalidate: 300, tags: [EMPLOYERS_SEARCH_TAG] },
    });
    if (!res.ok) return { items: [], total: 0 };
    const body = await res.json();
    return {
      items: (body?.data?.items ?? []) as PublicCompanyListItem[],
      total: Number(body?.data?.pagination?.total ?? 0),
    };
  } catch {
    return { items: [], total: 0 };
  }
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<PageQuery>;
}): Promise<Metadata> {
  const view = await listView(await searchParams);
  if (view.missing) notFound();
  const { page: pageNum, lastPage } = view;
  const ofPages = lastPage ? ` of ${lastPage.toLocaleString('en-IN')}` : '';
  const about =
    'Discover top companies hiring on Hire Adda. Filter by industry, location, size, and verification status. View open jobs, company culture, benefits, and more.';

  return buildMetadata({
    title:
      pageNum > 1
        ? `Browse Companies — Page ${pageNum}${ofPages}`
        : 'Browse Companies — Verified Employers on Hire Adda',
    description: pageNum > 1 ? `Page ${pageNum}${ofPages}: ${about}` : about,
    // Its own page from page 2 on; a filtered view credits the list
    url: view.pageUrl,
    keywords: [
      'companies hiring',
      'top companies',
      'verified employers',
      'browse companies',
      'hire adda companies',
    ],
  });
}

export default async function CompaniesListingPage({
  searchParams,
}: {
  searchParams: Promise<PageQuery>;
}) {
  const view = await listView(await searchParams);
  if (view.missing) notFound();
  const { page: pageNum, filtered, list, pageUrl: canonical, initialResults } = view;
  // The whole list's own page, as the server fetched it
  const ownPage = !filtered && list ? list : null;

  const [first, faqs, counts, changedAt, browse] = await Promise.all([
    // Its first page has the featured ten already
    ownPage && pageNum === 1
      ? Promise.resolve({ items: ownPage.items.slice(0, 10), total: ownPage.pagination.total })
      : fetchPublicCompanies(1, 10),
    Promise.resolve(getPublicCompaniesFaqs('en', 6)),
    fetchPublicCounts(),
    listChangedAt('companies'),
    // "Browse companies" (5 Dec 2026): the biggest place and industry pages
    fetchBrowseCompanyGroups({ places: 24, industries: 24, categories: 12, collections: 12 }),
  ]);
  const topCompanies: PublicCompanyListItem[] = first.items;
  const total = ownPage ? ownPage.pagination.total : first.total;
  // Previous and next of the whole list's pages (a filtered view is the list's)
  const { prev: prevHref, next: nextHref } = listNeighbours(view, '/companies');
  // What the page lists: its own companies, or the first ten on a view of the list's
  const listed: PublicCompanyListItem[] = ownPage ? ownPage.items : topCompanies;
  const name = pageNum > 1 ? `Browse Companies — Page ${pageNum}` : 'Browse Companies — Hire Adda';

  const jsonLd = graph(
    collectionPageSchema({
      url: canonical,
      name,
      description: 'Discover top companies hiring on Hire Adda — verified employers across India.',
      numberOfItems: total,
      speakableCssSelectors: ['h1', '.hero-subtitle', '[data-speakable]'],
    }),
    webPageSchema({
      url: canonical,
      name,
      description: 'Discover top companies hiring on Hire Adda — verified employers across India.',
      speakableCssSelectors: ['h1', '.hero-subtitle', '[data-speakable]'],
    }),
    breadcrumbSchema([
      { name: 'Home', url: '/' },
      { name: 'Companies', url: '/companies' },
      ...(pageNum > 1 && !filtered ? [{ name: `Page ${pageNum}`, url: canonical }] : []),
    ]),
    // ItemList of the companies this page lists — fed to Google's
    // organisation knowledge panel + carousel.
    {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      itemListElement: listed.map((c, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        url: c.slug
          ? `${process.env.NEXT_PUBLIC_APP_URL || 'https://hireadda.in'}/companies/${c.slug}`
          : `${process.env.NEXT_PUBLIC_APP_URL || 'https://hireadda.in'}/companies`,
        name: c.companyName,
      })),
    },
    // The list's own page only: its questions and the index as a dataset are
    // described once, not on each of its pages (5 Dec 2026)
    ...(canonical === '/companies'
      ? [
          // FAQPage — relevant employer/general entries, which the page also
          // shows (FaqSection below).
          faqPageSchema(faqs.map((f) => ({ question: f.question, answer: f.answer }))),
          // Dataset — registers the verified-employer index with Google
          // Dataset Search and AI engines.
          // When the list last changed, and its real start (PUBLIC_LISTS_SINCE, 5 Dec 2026)
          datasetSchema({
            url: '/companies',
            name: 'Hire Adda — Verified Employer Index (India)',
            description:
              'Continuously-updated dataset of GST-verified employers hiring across India. Includes company name, industry, size, city, verification status, and active job count.',
            ...(changedAt ? { dateModified: changedAt } : {}),
            datePublished: PUBLIC_LISTS_SINCE,
            spatialCoverage: 'India',
            temporalCoverage: `${PUBLIC_LISTS_SINCE}/..`,
            keywords: [
              'companies',
              'employers',
              'verified employers',
              'India companies',
              'recruiters',
              'hire adda',
              'organisation index',
            ],
            variables: [
              'Company name',
              'Industry',
              'Company size',
              'City',
              'Verification status',
              'Open jobs',
            ],
          }),
        ]
      : []),
  );
  return (
    <PublicLayout>
      <JsonLd id="jsonld-companies" data={jsonLd} />
      <PaginationLinks prev={prevHref} next={nextHref} />
      <PublicCompanyListingShell
        heroH1="Browse Companies"
        heroSubtitle={
          counts?.companies
            ? `${counts.companies.toLocaleString('en-IN')} companies across India — view jobs, culture, benefits`
            : 'Companies across India — view jobs, culture, benefits'
        }
        seoIntro="Hire Adda lists companies across IT, sales, marketing, fintech, healthcare, manufacturing, and more. Search by name, industry, or location; filter by company size, type, and verification status. Each company has a public profile with open jobs, culture, benefits, and tech stack."
        initialResults={initialResults}
      />

      {/* ── Server-rendered company links ──
          Same fix as /jobs: `topCompanies` was fetched above but reached ONLY
          the JSON-LD, so this page shipped zero crawlable links to any company
          profile. Rendered as real anchors here, on every page of the list
          (its own cards are in the HTML too since 5 Dec 2026: `initialResults`).

          Deliberately NOT wrapped in <Suspense> — a boundary would stream this
          into `<div hidden>` and re-hide it from non-JS crawlers. Guarded on
          length so a failed fetch renders nothing rather than an empty
          indexable section. */}
      {topCompanies.length > 0 && (
        <nav aria-label="Featured companies" className="border-t border-[var(--border)] bg-white">
          <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
            <h2 className="text-lg font-semibold text-[var(--text)]">Featured companies</h2>
            <ul className="mt-4 grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
              {topCompanies
                .filter((c) => c.slug)
                .map((c) => (
                  <li key={c.id} className="text-sm">
                    <Link
                      href={`/companies/${c.slug}`}
                      className="text-primary hover:underline focus-visible:underline"
                    >
                      {c.companyName}
                    </Link>
                  </li>
                ))}
            </ul>
          </div>
        </nav>
      )}

      {/* ── Browse companies ── by place and by industry (5 Dec 2026): links
          from the list to the company pages under it */}
      <LinkGroupsNav label="Browse companies" groups={browse} />

      {/* ── FAQ ── the questions the FAQPage JSON-LD above lists, shown
          (13 Nov 2026). Server-rendered, every answer in the HTML. */}
      <FaqSection faqs={faqs} />

      {/* Breadcrumbs — bottom placement. Schema already in JsonLd. */}
      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs
            items={
              pageNum > 1 && !filtered
                ? [{ name: 'Companies', href: '/companies' }, { name: `Page ${pageNum}` }]
                : [{ name: 'Companies' }]
            }
            withSchema={false}
          />
        </div>
      </div>
    </PublicLayout>
  );
}
