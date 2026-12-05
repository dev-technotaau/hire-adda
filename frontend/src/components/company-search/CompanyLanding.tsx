import { notFound } from 'next/navigation';
import PublicLayout from '@/components/layout/PublicLayout';
import PublicCompanyListingShell from '@/components/company-search/PublicCompanyListingShell';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import { PaginationLinks } from '@/components/common/SEO';
import LinkGroupsNav from '@/components/seo/LinkGroupsNav';
import { breadcrumbSchema, collectionPageSchema, graph, itemListSchema } from '@/lib/json-ld';
import { companyLandingItemList } from '@/lib/company-landing-list';
import { fetchCompanyListView, type CompanyListView } from '@/lib/company-list';
import { listNeighbours, type ListQuery } from '@/lib/list-address';
import { fetchRelatedLandings } from '@/lib/job-landings';
import {
  companyLandingNeighbours,
  fetchCompanyLandingLinks,
  type LinkGroup,
} from '@/lib/site-lists';

/**
 * A company landing page (5 Dec 2026, from CompanyPlaceLanding): the
 * companies in a city, a district or a state (/companies/in/{place}), of an
 * industry, a category or a collection (/companies/industry/{ind} and the
 * like), and of those in a place (/companies/industry/{ind}/in/{place}). The
 * sitemap lists the ones worth indexing (backend listCompanyLandings).
 *
 * The list's page is in the HTML (its companies, each a link to its page);
 * each page of the landing's own list is a page of its own, a filtered view
 * the landing's (lib/list-address.ts).
 */
export default async function CompanyLanding({
  id,
  heading,
  subtitle,
  description,
  intro,
  url,
  filters,
  crumbs,
  query,
  view: given,
  names = {},
}: {
  /** Its JSON-LD's id */
  id: string;
  heading: string;
  subtitle: string;
  /** Its JSON-LD's description: the subtitle when not given */
  description?: string;
  intro: string;
  /** The landing's own address */
  url: string;
  /** The landing's own filters */
  filters: Record<string, string>;
  /** After Home and Companies */
  crumbs: Array<{ name: string; url: string }>;
  /** The address's query: its page, and any filters the visitor chose */
  query: ListQuery;
  /** The list's view, when the page read it already */
  view?: CompanyListView;
  /**
   * Its neighbours' headings (5 Dec 2026): what its companies are ("IT
   * Services companies") and where ("Pune"), as the page names them
   */
  names?: { kind?: string; place?: string };
}) {
  // The place's address word, on a page about a place ("pune" in /companies/in/pune)
  const placeWord = url.match(/\/in\/([^/]+)$/)?.[1] ?? null;
  const [view, landingLinks, placeJobs] = await Promise.all([
    given ?? fetchCompanyListView(filters, query, url),
    fetchCompanyLandingLinks(),
    // The jobs page of the same place, when it's one search engines index
    placeWord ? fetchRelatedLandings(`/jobs/in/${placeWord}`, { city: placeWord }) : null,
  ]);
  if (view.missing) notFound();
  // The pages next to this one: the same companies elsewhere, others here,
  // the pages above it (company landings linked none until 5 Dec 2026)
  const related: LinkGroup[] = landingLinks
    ? companyLandingNeighbours(url, landingLinks, names)
    : [];
  // The place's jobs, with the pages above this one ("Also browse")
  if (placeWord && placeJobs?.listed && names.place) {
    const jobs = { href: `/jobs/in/${placeWord}`, label: `Jobs in ${names.place}` };
    const also = related.find((group) => group.heading === 'Also browse');
    if (also) also.links.push(jobs);
    else related.push({ heading: 'Also browse', links: [jobs] });
  }
  const { filtered, list, page, pageUrl, initialResults } = view;
  const laterPage = page > 1 && !filtered;
  // The companies this page lists, from its own list; else (a filtered view, or
  // a fetch that failed) the landing's first, as /companies names its top ten
  const listed = !filtered && list ? list.items.filter((c) => c.slug) : null;
  const itemList = listed
    ? listed.length > 0
      ? [
          itemListSchema({
            url: pageUrl,
            name: heading,
            items: listed.map((c) => ({ url: `/companies/${c.slug}`, name: c.companyName })),
          }),
        ]
      : []
    : await companyLandingItemList({ url, name: heading, filters });
  const { prev, next } = listNeighbours(view, url);

  const jsonLd = graph(
    collectionPageSchema({
      url: pageUrl,
      name: laterPage ? `${heading} — Page ${page}` : `${heading} — Hire Adda`,
      description: description ?? `${subtitle}.`,
      speakableCssSelectors: ['h1', '.hero-subtitle', '[data-speakable]'],
    }),
    breadcrumbSchema([
      { name: 'Home', url: '/' },
      { name: 'Companies', url: '/companies' },
      ...crumbs,
      ...(laterPage ? [{ name: `Page ${page}`, url: pageUrl }] : []),
    ]),
    ...itemList,
  );
  const visibleCrumbs = [...crumbs, ...(laterPage ? [{ name: `Page ${page}`, url: pageUrl }] : [])];

  return (
    <PublicLayout>
      <JsonLd id={id} data={jsonLd} />
      <PaginationLinks prev={prev} next={next} />
      <PublicCompanyListingShell
        initialFilters={filters}
        heroH1={heading}
        heroSubtitle={subtitle}
        seoIntro={intro}
        initialResults={initialResults}
      />
      {/* Related company pages — server-rendered, outside <Suspense>, as a
          job landing's related searches */}
      <LinkGroupsNav label="Related company pages" groups={related} />
      {/* Breadcrumbs — bottom placement. Schema already in JsonLd. */}
      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs
            items={[
              { name: 'Companies', href: '/companies' },
              ...visibleCrumbs.map((c, i) =>
                i === visibleCrumbs.length - 1 ? { name: c.name } : { name: c.name, href: c.url },
              ),
            ]}
            withSchema={false}
          />
        </div>
      </div>
    </PublicLayout>
  );
}
