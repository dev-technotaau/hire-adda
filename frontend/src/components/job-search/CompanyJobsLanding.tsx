import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import PublicLayout from '@/components/layout/PublicLayout';
import PublicJobListingShell, {
  type PresetChip,
} from '@/components/job-search/PublicJobListingShell';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import { generateMetadata as buildMetadata, PaginationLinks } from '@/components/common/SEO';
import LinkGroupsNav from '@/components/seo/LinkGroupsNav';
import { breadcrumbSchema, collectionPageSchema, graph, jobPostingListSchema } from '@/lib/json-ld';
import { fetchCompanyBySlug } from '@/lib/company-fetch';
import { isIndia, placeName, roleLabel } from '@/lib/job-slug-resolver';
import { landingWorthIndexing } from '@/lib/landing-index';
import {
  fetchJobListView,
  fetchTopJobsForPreset,
  fetchTotalForPreset,
  type PublicJobListItem,
} from '@/lib/landing-search';
import { listNeighbours, type ListQuery } from '@/lib/list-address';
import { companyJobsLabel, fetchRelatedLandings, relatedCompanyLandings } from '@/lib/job-landings';

/**
 * One company's open jobs: "{Company} Jobs", "{Company} Jobs in {place}",
 * "{Company} {Role} Jobs" and "{Company} {Role} Jobs in {place}", across India
 * or in a city or town, a district, a state or Delhi NCR. The landing
 * catalogue lists them wherever one job or more is (landing-catalogue.service.ts);
 * each has its own title and canonical. The company's profile stays at
 * /companies/{slug}, its jobs tab included.
 */
export interface CompanyJobsPage {
  slug: string;
  /** A role, as /jobs addresses name it ("software-engineer", "it", "dept-finance") */
  role: string | null;
  /** A place's address word ("pune", "pune-district", "maharashtra") */
  place: string | null;
  /** The address's query: its page, and any filters the visitor chose */
  query: ListQuery;
}

/** The page's address. */
export function companyJobsPath(slug: string, role: string | null, place: string | null): string {
  const base = `/companies/${slug}/jobs`;
  if (role) return `${base}/${role}-jobs${place ? `-in-${place}` : ''}`;
  return place ? `${base}/in/${place}` : base;
}

const presetOf = ({ slug, role, place }: CompanyJobsPage): Record<string, string> => ({
  company: slug,
  ...(role ? { role } : {}),
  ...(place ? { location: placeName(place) } : {}),
});

/** The job search's page for a role and a place, any company: "/jobs/logistics-jobs-in-pune". */
function jobsPagePath(role: string | null, place: string | null): string {
  if (role) return `/jobs/${role}-jobs${place ? `-in-${place}` : ''}`;
  return place ? `/jobs/in/${place}` : '/jobs';
}

/**
 * The page's company and role as removable chips (the listing shows them):
 * without the company, the same role and place at any company; without the
 * role, every job of the company there.
 */
function presetChipsOf(name: string, { slug, role, place }: CompanyJobsPage): PresetChip[] {
  return [
    { key: 'company', label: name, without: jobsPagePath(role, place) },
    ...(role
      ? [
          {
            key: 'role' as const,
            label: roleLabel(role),
            without: companyJobsPath(slug, null, place),
          },
        ]
      : []),
  ];
}

export async function companyJobsMetadata(page: CompanyJobsPage): Promise<Metadata> {
  const { slug, role, place, query } = page;
  const url = companyJobsPath(slug, role, place);
  if (place && isIndia(place)) {
    return buildMetadata({ title: 'Jobs', url: companyJobsPath(slug, role, null) });
  }
  const data = await fetchCompanyBySlug(slug);
  if (!data?.company) return buildMetadata({ title: 'Company not found', url, noindex: true });
  if (data.redirectTo?.slug) {
    return buildMetadata({
      title: 'Jobs',
      url: companyJobsPath(data.redirectTo.slug, role, place),
    });
  }
  const name = data.company.companyName;
  const heading = companyJobsLabel(name, role, place);
  const preset = presetOf(page);
  // Each page of the company's list is a page of its own (5 Dec 2026)
  const [view, total, landingTotal, everyJob] = await Promise.all([
    fetchJobListView(preset, query, url),
    fetchTotalForPreset(preset),
    fetchTotalForPreset(preset, 'landingCounts'),
    fetchTotalForPreset({}, 'landingCounts'),
  ]);
  if (view.missing) notFound();
  const { page: pageNum, lastPage } = view;
  const ofPages = lastPage ? ` of ${lastPage.toLocaleString('en-IN')}` : '';
  const what = role ? `${roleLabel(role)} jobs` : 'jobs';
  const where = place ? ` in ${placeName(place)}` : ' across India';
  const about = `${total ?? 'All'} open ${what} at ${name}${where}. Search by experience, salary and work mode, and apply on Hire Adda.`;
  return buildMetadata({
    title: pageNum > 1 ? `${heading} — Page ${pageNum}${ofPages}` : heading,
    description: pageNum > 1 ? `Page ${pageNum}${ofPages}: ${about}` : about,
    url: view.pageUrl,
    // An empty page: out of the index and the sitemap, by the catalogue's rules.
    noindex: !landingWorthIndexing(landingTotal, everyJob),
  });
}

export default async function CompanyJobsLanding(page: CompanyJobsPage) {
  const { slug, role, place, query } = page;
  // India is every job: the company's page without a place.
  if (place && isIndia(place)) permanentRedirect(companyJobsPath(slug, role, null));
  const data = await fetchCompanyBySlug(slug);
  if (data?.redirectTo?.slug) {
    permanentRedirect(companyJobsPath(data.redirectTo.slug, role, place));
  }
  if (!data?.company) notFound();

  const name = data.company.companyName;
  const url = companyJobsPath(slug, role, place);
  const heading = companyJobsLabel(name, role, place);
  const where = place ? placeName(place) : null;
  const what = role ? `${roleLabel(role)} ` : '';
  const preset = presetOf(page);
  const [view, neighbours] = await Promise.all([
    fetchJobListView(preset, query, url),
    fetchRelatedLandings(url, { company: slug, role, city: place }),
  ]);
  if (view.missing) notFound();
  const { page: pageNum, filtered, list, pageUrl, initialResults } = view;
  // The company's own list, as the server fetched this page of it
  const ownPage = !filtered && list ? list : null;
  // Its latest 10: its first page has them already
  const topJobs: PublicJobListItem[] =
    ownPage && pageNum === 1 ? ownPage.items.slice(0, 10) : await fetchTopJobsForPreset(preset, 10);
  // What the page's markup lists: its own jobs, or the latest on a view of the page's
  const listed: PublicJobListItem[] = ownPage ? ownPage.items : topJobs;
  const related = relatedCompanyLandings(slug, name, role, place, neighbours.landings, url);
  const { prev: prevHref, next: nextHref } = listNeighbours(view, url);
  const laterPage = pageNum > 1 && !filtered;

  const crumbs = [
    { name: 'Home', url: '/' },
    { name: 'Companies', url: '/companies' },
    { name, url: `/companies/${slug}` },
    { name: `${name} Jobs`, url: companyJobsPath(slug, null, null) },
    ...(role
      ? [{ name: companyJobsLabel(name, role, null), url: companyJobsPath(slug, role, null) }]
      : []),
    ...(place && where ? [{ name: `In ${where}`, url }] : []),
    ...(laterPage ? [{ name: `Page ${pageNum}`, url: pageUrl }] : []),
  ];
  const jsonLd = graph(
    collectionPageSchema({
      url: pageUrl,
      name: laterPage ? `${heading} — Page ${pageNum}` : `${heading} — Hire Adda`,
      description: `Open ${what}jobs at ${name}${where ? ` in ${where}` : ''} on Hire Adda.`,
      numberOfItems: listed.length,
      speakableCssSelectors: ['h1', '.hero-subtitle', '[data-speakable]'],
    }),
    breadcrumbSchema(crumbs),
    jobPostingListSchema(
      pageUrl,
      listed
        .filter((j) => j.seoMode !== 'NOINDEX')
        .map((j) => ({
          url: j.slug ? `/jobs/${j.slug}` : '/jobs',
          title: j.title,
          hiringOrganizationName: j.company?.companyName ?? name,
        })),
    ),
  );

  return (
    <PublicLayout>
      <JsonLd id="jsonld-company-jobs" data={jsonLd} />
      <PaginationLinks prev={prevHref} next={nextHref} />
      <PublicJobListingShell
        initialFilters={preset}
        presetChips={presetChipsOf(name, page)}
        heroH1={heading}
        heroSubtitle={
          where
            ? `${name}'s open ${what}roles in ${where}`
            : `${name}'s open ${what}roles across India`
        }
        seoIntro={`Browse every open ${what}job at ${name}${where ? ` in ${where}` : ' across India'} on Hire Adda. Filter by experience, salary and work mode, save the jobs you like, and set alerts for new openings at ${name}. Free for candidates.`}
        initialResults={initialResults}
      />

      {/* Server-rendered, outside <Suspense>: crawlable links to the jobs
          and to the company's other pages, as on every landing page (the
          list's own cards are in the HTML too since 5 Dec 2026). */}
      {topJobs.length > 0 && (
        <nav aria-label={`Latest ${heading}`} className="border-t border-[var(--border)] bg-white">
          <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
            <h2 className="text-lg font-semibold text-[var(--text)]">Latest {heading}</h2>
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
                  </li>
                ))}
            </ul>
            <p className="mt-6 text-sm">
              <Link
                href={`/companies/${slug}`}
                className="text-primary hover:underline focus-visible:underline"
              >
                About {name}: profile, reviews and more
              </Link>
            </p>
          </div>
        </nav>
      )}

      <LinkGroupsNav label="Related job searches" groups={related} />

      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs
            items={crumbs
              .slice(1)
              .map((c, i, all) =>
                i === all.length - 1 ? { name: c.name } : { name: c.name, href: c.url },
              )}
            withSchema={false}
          />
        </div>
      </div>
    </PublicLayout>
  );
}
