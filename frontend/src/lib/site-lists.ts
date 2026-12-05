import { curatedHref } from '@/lib/curated-href';
import { fetchLandingFeed, landingLabel, type JobLanding } from '@/lib/job-landings';
import { withLongTail } from '@/lib/long-tail';
import { nameToAddress } from '@/lib/company-landing-names';
import { displayName } from '@/lib/job-slug-resolver';
import { landingWorthIndexing } from '@/lib/landing-index';
import { serverRenderHeaders } from '@/lib/server-api';
import {
  fetchCuratedMenu,
  type CuratedListing,
  type CuratedType,
} from '@/services/curated.service';

/**
 * The company landing pages and the vendor place pages worth indexing, as
 * links (5 Dec 2026): the XML sitemap's feeds (app/sitemap.ts), read for the
 * pages that link them (/site-map, the company lists' "browse by" links).
 * Until then only the sitemap knew most of them. Each read is cached for 10
 * minutes; null when it can't be read, so a page goes without the links
 * rather than fail.
 */

export interface SiteLink {
  href: string;
  label: string;
  /** What the page lists, when the feed counts it */
  count?: number;
  /** The place it's about, as the feed names it ("Pune", "Pune District") */
  place?: string;
  /** The industry it's about, as the feed names it */
  industry?: string;
}

const apiBase = () =>
  process.env.BACKEND_INTERNAL_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:5000/api/v1';

/**
 * A name as a vendor place page's address, or null when the page couldn't
 * read it back. Company landing pages look their names up instead
 * (lib/company-landing-names.ts), so they take any name.
 */
export function vendorPlaceSlug(name: string): string | null {
  const slug = name.trim().toLowerCase().replace(/\s+/g, '-');
  return /^[a-z0-9-]+$/.test(slug) && displayName(slug).toLowerCase() === name.trim().toLowerCase()
    ? slug
    : null;
}

/** The company landings feed (backend listCompanyLandings) */
export interface CompanyLandingsFeed {
  cities: Array<{ name: string; count: number }>;
  industries: Array<{ name: string; count: number }>;
  /** Districts ("Pune District") and states */
  regions?: Array<{ name: string; count: number }>;
  industryPlaces?: Array<{ industry: string; place: string; count: number }>;
  listingPlaces?: Array<{ slug: string; type: string; place: string; count: number }>;
}

/** The company landing pages, by kind, biggest first */
export interface CompanyLandingLinks {
  /** Companies in a city, a district or a state */
  places: SiteLink[];
  /** An industry's companies */
  industries: SiteLink[];
  /** An industry's companies in a place */
  industryPlaces: SiteLink[];
  /** A category's or a collection's companies in a place */
  listingPlaces: SiteLink[];
}

const under = (base: string, name: string) => {
  const address = nameToAddress(name);
  return address ? `${base}/${address}` : null;
};

const biggestFirst = (a: SiteLink, b: SiteLink) => (b.count ?? 0) - (a.count ?? 0);

/** A company category's or collection's page, from its listing */
function listingPath(slug: string, type: string): string | null {
  return type === 'COMPANY_CATEGORY' || type === 'COMPANY_COLLECTION'
    ? curatedHref({ type: type as CuratedType, slug })
    : null;
}

/** A company category's or collection's name, as its page heads it */
function listingName(slug: string, type: string): string {
  return type === 'COMPANY_CATEGORY'
    ? `${displayName(slug.replace(/^companies-/, ''))} Companies`
    : displayName(slug);
}

/** The company landing pages worth indexing, as the sitemap lists them */
export async function fetchCompanyLandingLinks(): Promise<CompanyLandingLinks | null> {
  let data: CompanyLandingsFeed | undefined;
  try {
    const res = await fetch(`${apiBase()}/public/sitemap/company-landings`, {
      headers: serverRenderHeaders(),
      next: { revalidate: 600 },
    });
    if (!res.ok) return null;
    data = (await res.json())?.data as CompanyLandingsFeed | undefined;
  } catch {
    return null;
  }
  if (!data) return null;
  const link = (
    href: string | null,
    label: string,
    count: number,
    about: Pick<SiteLink, 'place' | 'industry'> = {},
  ): SiteLink[] =>
    href && landingWorthIndexing(count, null) ? [{ href, label, count, ...about }] : [];
  return {
    places: [...(data.cities ?? []), ...(data.regions ?? [])]
      .flatMap(({ name, count }) =>
        link(under('/companies/in', name), `Companies in ${name}`, count, { place: name }),
      )
      .sort(biggestFirst),
    industries: (data.industries ?? [])
      .flatMap(({ name, count }) =>
        link(under('/companies/industry', name), `${name} Companies`, count, { industry: name }),
      )
      .sort(biggestFirst),
    industryPlaces: (data.industryPlaces ?? [])
      .flatMap(({ industry, place, count }) => {
        const base = under('/companies/industry', industry);
        return link(
          base && under(`${base}/in`, place),
          `${industry} Companies in ${place}`,
          count,
          { industry, place },
        );
      })
      .sort(biggestFirst),
    listingPlaces: (data.listingPlaces ?? [])
      .flatMap(({ slug, type, place, count }) => {
        const base = listingPath(slug, type);
        return link(
          base && under(`${base}/in`, place),
          `${listingName(slug, type)} in ${place}`,
          count,
          { place },
        );
      })
      .sort(biggestFirst),
  };
}

/** The vendor directory's place pages with a vendor or more, biggest first */
export async function fetchVendorPlaceLinks(): Promise<SiteLink[] | null> {
  let places: Array<{ name: string; count: number }> | undefined;
  try {
    const res = await fetch(`${apiBase()}/public/sitemap/vendor-landings`, {
      headers: serverRenderHeaders(),
      next: { revalidate: 600 },
    });
    if (!res.ok) return null;
    places = (await res.json())?.data?.places;
  } catch {
    return null;
  }
  if (!Array.isArray(places)) return null;
  return places
    .flatMap(({ name, count }): SiteLink[] => {
      const slug = vendorPlaceSlug(name);
      return slug && landingWorthIndexing(count, null)
        ? [
            {
              href: `/vendors/in/${slug}`,
              label: `Recruitment Agencies in ${name}`,
              count,
              place: name,
            },
          ]
        : [];
    })
    .sort(biggestFirst);
}

/** A group of links under a heading, as the landing pages show their neighbours */
export interface LinkGroup {
  heading: string;
  links: Array<{ href: string; label: string }>;
}

/** What a company landing page is about, from its address */
interface CompanyLandingAddress {
  /** "/companies/industry/it-services", "/companies/category/mnc": the page without its place */
  kindBase: string | null;
  /** Its place's address word, when it's about a place */
  place: string | null;
}

function companyLandingAddress(url: string): CompanyLandingAddress | null {
  const parts = url.split('/').filter(Boolean);
  if (parts[0] !== 'companies') return null;
  if (parts[1] === 'in' && parts.length === 3) return { kindBase: null, place: parts[2] };
  if (['industry', 'category', 'collection'].includes(parts[1]) && parts.length >= 3) {
    const kindBase = `/companies/${parts[1]}/${parts[2]}`;
    if (parts.length === 3) return { kindBase, place: null };
    if (parts[3] === 'in' && parts.length === 5) return { kindBase, place: parts[4] };
  }
  return null;
}

/**
 * A company landing page's neighbours (5 Dec 2026): the same kind of company
 * in other places, other kinds in the same place, and the pages above it
 * (its place's, its kind's). Company landings linked none until then: dead
 * ends reached only from the sitemap. Only pages the sitemap lists, so every
 * link leads to a page worth indexing.
 */
export function companyLandingNeighbours(
  url: string,
  links: CompanyLandingLinks,
  names: { kind?: string; place?: string },
  perGroup = 16,
): LinkGroup[] {
  const at = companyLandingAddress(url);
  if (!at) return [];
  const all = [
    ...links.places,
    ...links.industries,
    ...links.industryPlaces,
    ...links.listingPlaces,
  ];
  const others = (list: SiteLink[]) => list.filter((l) => l.href !== url);
  const inPlace = (l: SiteLink) => at.place !== null && l.href.endsWith(`/in/${at.place}`);
  const ofKind = (l: SiteLink) => at.kindBase !== null && l.href.startsWith(`${at.kindBase}/in/`);
  const group = (heading: string, list: SiteLink[]): LinkGroup | null => {
    const picked = withLongTail(others(list), perGroup, url);
    return picked.length === 0
      ? null
      : { heading, links: picked.map(({ href, label }) => ({ href, label })) };
  };
  const placeName = names.place ?? 'this place';
  const kindName = names.kind ?? 'These companies';
  const groups: Array<LinkGroup | null> = [];
  if (at.kindBase === null && at.place) {
    // Companies in a place
    groups.push(
      group(`Industries in ${placeName}`, links.industryPlaces.filter(inPlace)),
      group(`Categories and collections in ${placeName}`, links.listingPlaces.filter(inPlace)),
      group('Companies in other places', links.places),
    );
  } else if (at.kindBase && !at.place) {
    // An industry's, a category's or a collection's companies
    groups.push(
      group(`${kindName} by place`, all.filter(ofKind)),
      at.kindBase.startsWith('/companies/industry/')
        ? group('Other industries', links.industries)
        : null,
    );
  } else if (at.kindBase && at.place) {
    // One of them in a place
    const parents = all.filter(
      (l) => l.href === `/companies/in/${at.place}` || l.href === at.kindBase,
    );
    groups.push(
      group(`${kindName} in other places`, all.filter(ofKind)),
      group(
        `More companies in ${placeName}`,
        all.filter((l) => inPlace(l) && !ofKind(l)),
      ),
      group('Also browse', parents),
    );
  }
  return groups.filter((g): g is LinkGroup => g !== null);
}

/**
 * "Browse jobs" (5 Dec 2026): the biggest job pages of each sort, for the job
 * list and the homepage: by city, by state, by role, and popular searches.
 * Each sort is left out when it can't be read.
 */
export async function fetchBrowseJobGroups(size: {
  cities?: number;
  states?: number;
  /** The curated category pages (IT jobs, Sales jobs…), in their own order */
  categories?: number;
  roles?: number;
  /** The curated job-type pages (fresher, remote, part-time, walk-in…) */
  types?: number;
  popular?: number;
}): Promise<LinkGroup[]> {
  const sorts: Array<{ heading: string; kinds: Array<JobLanding['kind']>; limit?: number }> = [
    { heading: 'Jobs by city', kinds: ['city'], limit: size.cities },
    { heading: 'Jobs by state', kinds: ['state'], limit: size.states },
    { heading: 'Jobs by role', kinds: ['role'], limit: size.roles },
    { heading: 'Popular job searches', kinds: ['role-city'], limit: size.popular },
  ];
  const [read, menu] = await Promise.all([
    Promise.all(
      sorts.map((sort) =>
        sort.limit
          ? fetchLandingFeed({ kinds: sort.kinds, offset: 0, limit: sort.limit })
          : Promise.resolve(null),
      ),
    ),
    size.categories || size.types ? fetchCuratedMenu() : null,
  ]);
  const groups: LinkGroup[] = sorts.flatMap((sort, i) => {
    const landings = read[i]?.landings ?? [];
    return landings.length > 0
      ? [
          {
            heading: sort.heading,
            links: landings.map((l) => ({ href: l.path, label: landingLabel(l.path, l) })),
          },
        ]
      : [];
  });
  // By category after the places, by type after the roles (5 Dec 2026)
  const curated = (type: CuratedType, n?: number) => curatedGroupLinks(menu?.[type], n);
  const categories = curated('JOB_CATEGORY', size.categories);
  const types = curated('JOB_DEMAND', size.types);
  const at = (heading: string) => groups.findIndex((g) => g.heading === heading);
  if (categories.length > 0) {
    const after = Math.max(at('Jobs by state'), at('Jobs by city'));
    groups.splice(after + 1, 0, { heading: 'Jobs by category', links: categories });
  }
  if (types.length > 0) {
    const after = at('Jobs by role');
    groups.splice(after >= 0 ? after + 1 : groups.length, 0, {
      heading: 'Jobs by type',
      links: types,
    });
  }
  return groups;
}

/** Curated pages of a type as links, in their own order (the menu's), at most `n` */
function curatedGroupLinks(
  rows: CuratedListing[] | undefined,
  n: number | undefined,
): Array<{ href: string; label: string }> {
  return (n ? (rows ?? []).slice(0, n) : []).map((row) => ({
    href: curatedHref(row),
    label: row.label,
  }));
}

/**
 * "Browse companies" (5 Dec 2026): the biggest company landing pages, by
 * place and by industry, for the company list and the homepage. None when
 * they can't be read.
 */
export async function fetchBrowseCompanyGroups(size: {
  places?: number;
  industries?: number;
  /** The curated company categories and collections (5 Dec 2026), in their own order */
  categories?: number;
  collections?: number;
}): Promise<LinkGroup[]> {
  const [links, menu] = await Promise.all([
    fetchCompanyLandingLinks(),
    size.categories || size.collections ? fetchCuratedMenu() : null,
  ]);
  const pick = (list: SiteLink[] | undefined, n?: number) =>
    (n ? (list ?? []).slice(0, n) : []).map(({ href, label }) => ({ href, label }));
  return [
    { heading: 'Companies by place', links: pick(links?.places, size.places) },
    { heading: 'Companies by industry', links: pick(links?.industries, size.industries) },
    {
      heading: 'Companies by category',
      links: curatedGroupLinks(menu?.COMPANY_CATEGORY, size.categories),
    },
    {
      heading: 'Company collections',
      links: curatedGroupLinks(menu?.COMPANY_COLLECTION, size.collections),
    },
  ].filter((group) => group.links.length > 0);
}

/** A company profile's links to the pages around it (5 Dec 2026) */
export interface CompanyPageLinks {
  /** Its industry's company page, for the industry it names */
  industryHref: string | null;
  /** Its city's (else its state's) company page, for the place it names */
  placeHref: string | null;
  /** More companies of its industry, and the pages to browse from it */
  groups: LinkGroup[];
}

const sameName = (a: string | null | undefined, b: string | null | undefined) =>
  Boolean(a && b && a.trim().toLowerCase() === b.trim().toLowerCase());

/**
 * A company profile's links (5 Dec 2026): its industry and place named as
 * links to their company pages, its own jobs page, and more companies of
 * its industry. Company pages linked none of these: their industry and city
 * were plain text, and nothing led on to another company.
 */
export function companyPageLinks(input: {
  slug: string;
  name: string;
  industry?: string | null;
  city?: string | null;
  state?: string | null;
  openJobs: number;
  landings: CompanyLandingLinks | null;
  /** Its industry's companies, as the directory lists them */
  sameIndustry: Array<{ slug: string | null; companyName: string }>;
}): CompanyPageLinks {
  const landings = input.landings;
  const industryPage = landings?.industries.find((l) => sameName(l.industry, input.industry));
  const placePage =
    landings?.places.find((l) => sameName(l.place, input.city)) ??
    landings?.places.find((l) => sameName(l.place, input.state));
  const industryHere =
    industryPage && placePage
      ? landings?.industryPlaces.find(
          (l) => sameName(l.industry, input.industry) && sameName(l.place, placePage.place),
        )
      : undefined;
  const similar = input.sameIndustry
    .filter((c): c is { slug: string; companyName: string } =>
      Boolean(c.slug && c.slug !== input.slug),
    )
    .slice(0, 8)
    .map((c) => ({ href: `/companies/${c.slug}`, label: c.companyName }));
  const browse = [
    ...(input.openJobs > 0
      ? [{ href: `/companies/${input.slug}/jobs`, label: `${input.name} Jobs` }]
      : []),
    ...[industryHere, industryPage, placePage]
      .filter((l): l is SiteLink => Boolean(l))
      .map(({ href, label }) => ({ href, label })),
  ];
  return {
    industryHref: industryPage?.href ?? null,
    placeHref: placePage?.href ?? null,
    groups: [
      ...(similar.length > 0
        ? [
            {
              heading: input.industry ? `More ${input.industry} companies` : 'Similar companies',
              links: similar,
            },
          ]
        : []),
      ...(browse.length > 0 ? [{ heading: 'Browse more', links: browse }] : []),
    ],
  };
}
