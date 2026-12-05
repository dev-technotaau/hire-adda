/**
 * The job landing pages worth indexing, and how they link to one another.
 *
 * The backend keeps a catalogue of every landing page that indexes itself
 * (landing-catalogue.service.ts), wherever one job or more is: a page for
 * every place open jobs are in (town or city, district, state, Delhi NCR), a
 * role page for every role job titles name, every role in every place and by
 * experience, every level of experience, and every company's jobs, by place
 * and by role, each counted by the search its page shows. The sitemap pages
 * through it (`fetchLandingFeed`), and each landing page links to its
 * neighbours (`fetchRelatedLandings`, grouped by `relatedLandings`), so none
 * is an orphan only the sitemap knows about.
 */
import { unstable_rethrow } from 'next/navigation';
import { fetchFailure, fetchOnceMore } from '@/lib/fetch-once-more';
import { serverRenderHeaders } from '@/lib/server-api';
import { withLongTail } from '@/lib/long-tail';
import {
  curatedSlugFromMatch,
  defaultHeroFromSlug,
  parseJobSearchSlug,
  placeName,
  roleLabel,
  type JobSearchSlugMatch,
  type PlaceLevel,
} from '@/lib/job-slug-resolver';

export interface JobLanding {
  /** The page's address: under /jobs, or /companies/{slug}/jobs for a company's */
  path: string;
  kind:
    | 'city'
    | 'district'
    | 'state'
    | 'role'
    | 'role-city'
    | 'role-experience'
    | 'experience'
    | 'company';
  role?: string;
  /** The place's address word: "pune", "pune-district", "maharashtra" */
  city?: string;
  /** What `city` is */
  place?: PlaceLevel;
  years?: number;
  /** A company page's slug */
  company?: string;
  /** The company's name, for a company's pages */
  name?: string;
  /** Jobs the page showed when the catalogue was built */
  count: number;
}

export interface RelatedGroup {
  heading: string;
  links: Array<{ href: string; label: string }>;
}

const apiBase = () =>
  process.env.BACKEND_INTERNAL_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:5000/api/v1';

/** What a page is about, for its neighbours: the catalogue's own words. */
export interface PageFacts {
  role?: string | null;
  city?: string | null;
  years?: number | null;
  company?: string | null;
}

/**
 * A landing page's neighbours in the catalogue, and whether the page itself
 * is listed (null when that isn't known: no catalogue yet, or no answer). From
 * a server render; empty when the backend can't be read.
 */
export async function fetchRelatedLandings(
  path: string,
  facts: PageFacts,
): Promise<{
  listed: boolean | null;
  landings: JobLanding[];
  /** The places above the page's place, the closest first; with a role, that role there too (5 Dec 2026) */
  parents: JobLanding[];
  /** The places inside a district's or a state's page; with a role, that role there (5 Dec 2026) */
  children: JobLanding[];
}> {
  const qs = new URLSearchParams({ path });
  for (const [key, value] of Object.entries(facts)) {
    if (value !== null && value !== undefined && value !== '') qs.set(key, String(value));
  }
  try {
    const res = await fetch(`${apiBase()}/public/sitemap/job-landings/related?${qs.toString()}`, {
      headers: serverRenderHeaders(),
      next: { revalidate: 600 },
    });
    if (!res.ok) return { listed: null, landings: [], parents: [], children: [] };
    const data = (await res.json())?.data;
    const list = (value: unknown) => (Array.isArray(value) ? (value as JobLanding[]) : []);
    return {
      listed: typeof data?.listed === 'boolean' ? data.listed : null,
      landings: list(data?.landings),
      parents: list(data?.parents),
      children: list(data?.children),
    };
  } catch {
    return { listed: null, landings: [], parents: [], children: [] };
  }
}

/**
 * A page of the catalogue, biggest first: of some kinds, and with `plain`
 * only the landings about no place (and, for companies, no role). The
 * sitemap pages through it; /site-map reads its first page of each kind.
 * Null when it can't be read.
 */
export async function fetchLandingFeed(opts: {
  kinds: ReadonlyArray<JobLanding['kind']>;
  plain?: boolean;
  offset: number;
  limit: number;
}): Promise<{ landings: JobLanding[]; total: number } | null> {
  const qs = new URLSearchParams({
    kinds: opts.kinds.join(','),
    offset: String(opts.offset),
    limit: String(opts.limit),
    ...(opts.plain ? { plain: '1' } : {}),
  });
  try {
    const res = await fetchOnceMore(`${apiBase()}/public/sitemap/job-landings?${qs.toString()}`, {
      headers: serverRenderHeaders(),
      next: { revalidate: 600 },
    });
    if (!res.ok) return null;
    const data = (await res.json())?.data;
    const total = Number(data?.pagination?.total);
    return {
      landings: Array.isArray(data?.landings) ? (data.landings as JobLanding[]) : [],
      total: Number.isFinite(total) ? total : 0,
    };
  } catch {
    return null;
  }
}

/**
 * A page of one sitemap file's landing pages (6 Nov 2026): the file a fixed
 * set of addresses (the backend splits the catalogue by a hash of each),
 * sorted by address, after `after`; `cursor` is where the next page starts,
 * null when none follows. `bucket` is the file the backend says it read: null
 * from a backend that doesn't split the catalogue yet. Throws when the page
 * can't be read, saying why: its answer's status, an answer that couldn't be
 * read, or the connection's error, once tried again (fetchOnceMore). It used to
 * answer null for all three, and the reason was lost (19 Nov 2026).
 */
export async function fetchLandingFile(opts: {
  kinds: ReadonlyArray<JobLanding['kind']>;
  level: number;
  bucket: number;
  after: string | null;
  limit: number;
}): Promise<{
  landings: JobLanding[];
  cursor: string | null;
  bucket: { level: number; index: number } | null;
}> {
  const qs = new URLSearchParams({
    kinds: opts.kinds.join(','),
    level: String(opts.level),
    bucket: String(opts.bucket),
    limit: String(opts.limit),
    ...(opts.after ? { after: opts.after } : {}),
  });
  let res: Response;
  try {
    res = await fetchOnceMore(`${apiBase()}/public/sitemap/job-landings?${qs.toString()}`, {
      headers: serverRenderHeaders(),
      next: { revalidate: 600 },
    });
  } catch (err) {
    unstable_rethrow(err);
    throw new Error(`the catalogue page couldn't be fetched (${fetchFailure(err)})`, {
      cause: err,
    });
  }
  if (!res.ok) throw new Error(`the catalogue page answered ${res.status}`);
  let data;
  try {
    data = (await res.json())?.data;
  } catch (err) {
    unstable_rethrow(err);
    throw new Error(`the catalogue page's answer couldn't be read (${fetchFailure(err)})`, {
      cause: err,
    });
  }
  const named = data?.bucket;
  return {
    landings: Array.isArray(data?.landings) ? (data.landings as JobLanding[]) : [],
    cursor: typeof data?.cursor === 'string' && data.cursor !== '' ? data.cursor : null,
    bucket:
      named && Number.isInteger(named.level) && Number.isInteger(named.index)
        ? { level: named.level, index: named.index }
        : null,
  };
}

/** "{Company} Jobs", "{Company} Software Engineer Jobs in Pune". */
export function companyJobsLabel(name: string, role?: string | null, city?: string | null): string {
  const what = role ? `${name} ${roleLabel(role)} Jobs` : `${name} Jobs`;
  return city ? `${what} in ${placeName(city)}` : what;
}

/** A landing page's heading, as the page itself shows it. */
export function landingLabel(path: string, landing?: JobLanding): string {
  if (landing?.kind === 'company') {
    return companyJobsLabel(
      landing.name ?? landing.company ?? 'Company',
      landing.role,
      landing.city,
    );
  }
  return defaultHeroFromSlug(parseJobSearchSlug(path.replace(/^\/jobs\//, '').split('/'))).h1;
}

/**
 * The role a page is about, as the catalogue names it ("it" for
 * /jobs/category/it, "dept-finance" for /jobs/department/finance).
 */
function roleOfPage(match: JobSearchSlugMatch): string | null {
  switch (match.kind) {
    case 'role':
    case 'role-city':
    case 'role-experience':
      return match.role.replace(/-jobs$/, '');
    case 'category':
    case 'department':
    case 'qualification':
    case 'collection':
    case 'curated':
      return curatedSlugFromMatch(match)?.replace(/-jobs$/, '') ?? null;
    default:
      return null;
  }
}

/** What a /jobs landing page is about, as its neighbours are asked for. */
export function pageFacts(match: JobSearchSlugMatch): PageFacts {
  return { role: roleOfPage(match), city: placeOfPage(match), years: yearsOfPage(match) };
}

function placeOfPage(match: JobSearchSlugMatch): string | null {
  switch (match.kind) {
    case 'city':
    case 'district':
    case 'state':
    case 'role-city':
      return match.city.toLowerCase();
    case 'role-experience':
    case 'experience':
      return match.city?.toLowerCase() ?? null;
    default:
      return null;
  }
}

const yearsOfPage = (match: JobSearchSlugMatch): number | null =>
  match.kind === 'role-experience' || match.kind === 'experience' ? match.experienceYears : null;

/** "cities", "districts", "states": what other places of a level are called. */
const LEVEL_NAMES: Record<PlaceLevel, string> = {
  city: 'cities',
  district: 'districts',
  state: 'states',
};

/**
 * A group of landings, biggest first and a few smaller ones after them
 * (withLongTail, picked by the page's address), so each page links a
 * different few of the smaller pages (5 Dec 2026).
 */
function makeGroup(perGroup: number, seed = '') {
  return (heading: string, items: JobLanding[]): RelatedGroup | null =>
    items.length === 0
      ? null
      : {
          heading,
          links: withLongTail(items, perGroup, seed).map((l) => ({
            href: l.path,
            label: landingLabel(l.path, l),
          })),
        };
}

/**
 * The searches next to a landing page: the same role in other places and at
 * other levels of experience, other roles and levels in the same place, and
 * the companies hiring there. Only pages in the catalogue, so every link leads
 * to a page worth indexing; biggest first.
 */
export function relatedLandings(
  match: JobSearchSlugMatch,
  landings: JobLanding[],
  self: string,
  perGroup = 12,
  /** The places above and inside the page's place (5 Dec 2026, fetchRelatedLandings) */
  around: { parents?: JobLanding[]; children?: JobLanding[] } = {},
): RelatedGroup[] {
  const role = roleOfPage(match);
  const city = placeOfPage(match);
  const years = yearsOfPage(match);
  const level: PlaceLevel = landings.find((l) => l.city === city)?.place ?? 'city';
  const others = landings.filter((l) => l.path !== self);
  const group = makeGroup(perGroup, self);
  const roleName = role ? roleLabel(role) : '';
  const cityName = city ? placeName(city) : '';
  const isPlacePage = (l: JobLanding) =>
    l.kind === 'city' || l.kind === 'district' || l.kind === 'state';
  const groups: Array<RelatedGroup | null> = [];

  if (years !== null) {
    const sameRole = (l: JobLanding) =>
      role ? l.kind === 'role-experience' && l.role === role : l.kind === 'experience';
    groups.push(
      group(
        city ? `Other levels of experience in ${cityName}` : 'Other levels of experience',
        others.filter((l) => sameRole(l) && (l.city ?? null) === city && l.years !== years),
      ),
      group(
        'The same experience elsewhere',
        others.filter((l) => sameRole(l) && l.years === years && l.city && l.city !== city),
      ),
      group(
        'Also browse',
        others.filter(
          (l) =>
            (role && l.kind === 'role' && l.role === role) ||
            (city && isPlacePage(l) && l.city === city) ||
            (role && city && l.kind === 'role-city' && l.role === role && l.city === city),
        ),
      ),
    );
  } else if (role && city) {
    groups.push(
      group(
        `${roleName} jobs in other ${LEVEL_NAMES[level]}`,
        others.filter(
          (l) =>
            l.kind === 'role-city' &&
            l.role === role &&
            l.city !== city &&
            (l.place ?? 'city') === level,
        ),
      ),
      group(
        `More jobs in ${cityName}`,
        others.filter((l) => l.kind === 'role-city' && l.city === city && l.role !== role),
      ),
      group(
        `${roleName} jobs in ${cityName} by experience`,
        others
          .filter((l) => l.kind === 'role-experience' && l.role === role && l.city === city)
          .sort((a, b) => (a.years ?? 0) - (b.years ?? 0)),
      ),
      group(
        'Also browse',
        others.filter(
          (l) => (l.kind === 'role' && l.role === role) || (isPlacePage(l) && l.city === city),
        ),
      ),
    );
  } else if (role) {
    groups.push(
      group(
        `${roleName} jobs by city`,
        others.filter((l) => l.kind === 'role-city' && l.role === role && l.place !== 'state'),
      ),
      group(
        `${roleName} jobs by state`,
        others.filter((l) => l.kind === 'role-city' && l.role === role && l.place === 'state'),
      ),
      group(
        `${roleName} jobs by experience`,
        others
          .filter((l) => l.kind === 'role-experience' && l.role === role && !l.city)
          .sort((a, b) => (a.years ?? 0) - (b.years ?? 0)),
      ),
    );
  } else if (city) {
    groups.push(
      group(
        `Popular searches in ${cityName}`,
        others.filter((l) => l.kind === 'role-city' && l.city === city),
      ),
      group(
        `Jobs in ${cityName} by experience`,
        others
          .filter((l) => l.kind === 'experience' && l.city === city)
          .sort((a, b) => (a.years ?? 0) - (b.years ?? 0)),
      ),
      group(
        `Companies hiring in ${cityName}`,
        others.filter((l) => l.kind === 'company' && l.city === city),
      ),
      group(
        `Jobs in other ${LEVEL_NAMES[level]}`,
        others.filter((l) => isPlacePage(l) && (l.place ?? 'city') === level),
      ),
    );
  }
  // The place hierarchy (5 Dec 2026): a city's district and state, a state's
  // districts and cities (with a role, that role there). Pages linked only
  // places of their own level until then.
  if (city) {
    groups.push(
      group(
        'Wider areas',
        (around.parents ?? []).filter((l) => l.path !== self),
      ),
      group(
        `Places in ${cityName}`,
        (around.children ?? []).filter((l) => l.path !== self),
      ),
    );
  }
  return groups.filter((g): g is RelatedGroup => g !== null);
}

/**
 * A landing page's breadcrumbs between Jobs and the page (5 Dec 2026): the
 * places above its place, the widest first (Jobs in Maharashtra › Jobs in
 * Pune District), then its place's own page when it's about more than the
 * place (a role in Pune: Jobs in Pune). Only pages in the catalogue.
 */
export function landingTrail(
  match: JobSearchSlugMatch,
  landings: JobLanding[],
  parents: JobLanding[],
  self: string,
): Array<{ name: string; href: string }> {
  const city = placeOfPage(match);
  if (!city) return [];
  const isPlacePage = (l: JobLanding) =>
    l.kind === 'city' || l.kind === 'district' || l.kind === 'state';
  const places = parents.filter(isPlacePage).reverse();
  const own = landings.find((l) => isPlacePage(l) && l.city === city && l.path !== self);
  return [...places, ...(own ? [own] : [])]
    .filter((l, i, all) => l.path !== self && all.findIndex((o) => o.path === l.path) === i)
    .map((l) => ({ name: landingLabel(l.path, l), href: l.path }));
}

/** The landing pages a job is on, as its API answer has them (backend jobPageLandings) */
export interface JobPageLandings {
  /** The page of the place its own location names, the closest listed */
  home?: JobLanding | null;
  places?: JobLanding[];
  roles?: JobLanding[];
  company?: JobLanding[];
  /** The curated pages that list it ("IT Jobs", "Work From Home Jobs"), with their names */
  curated?: Array<{ path: string; label: string }>;
  /** Those pages' role in its places ("IT Jobs in Pune") */
  curatedPlaces?: JobLanding[];
  /** The pages its facts name: its functional area's, its department's, its role's */
  factPages?: { functionalArea?: string; department?: string; role?: string };
}

/** A job page's links to the landing pages it's on (5 Dec 2026), labelled */
export interface JobPageLinks {
  /** The trail between Jobs and the job: its place's page, then its role's page there */
  trail: Array<{ name: string; href: string }>;
  /** Its location line's link: its main place's page */
  placeHref: string | null;
  /** The groups below its similar jobs */
  groups: RelatedGroup[];
  /** Its facts' links: its functional area, department and role words (5 Dec 2026) */
  factHrefs: { functionalArea?: string; department?: string; role?: string };
}

/**
 * A job page's breadcrumbs and links from the landing pages it's on
 * (backend jobPageLandings): Jobs › Jobs in Pune › Sales Manager Jobs in
 * Pune › the job, and its role's, place's and company's pages to browse.
 * Job pages linked no landing page until 5 Dec 2026.
 */
export function jobPageLinks(
  landings: JobPageLandings | null | undefined,
  companyName?: string | null,
): JobPageLinks {
  const places = landings?.places ?? [];
  const roles = landings?.roles ?? [];
  const company = landings?.company ?? [];
  const link = (l: JobLanding) => ({ name: landingLabel(l.path, l), href: l.path });
  // The page of the place its own location names (not one of its other cities)
  const place = landings?.home ?? null;
  // Its role in its place, else across India
  const role =
    (place && roles.find((l) => l.kind === 'role-city' && l.city === place.city)) ??
    roles.find((l) => l.kind === 'role') ??
    null;
  const group = makeGroup(8);
  // Its categories, departments, job types and the like, then those in its places
  const categories = [
    ...(landings?.curated ?? []).map(({ path, label }) => ({ href: path, label })),
    ...(landings?.curatedPlaces ?? []).map((l) => ({
      href: l.path,
      label: landingLabel(l.path, l),
    })),
  ].slice(0, 8);
  const groups = [
    group('Jobs like this', roles),
    categories.length > 0 ? { heading: 'Job categories', links: categories } : null,
    group('Jobs in this area', places),
    companyName ? group(`More jobs at ${companyName}`, company) : group('More jobs here', company),
  ].filter((g): g is RelatedGroup => g !== null);
  return {
    trail: [...(place ? [link(place)] : []), ...(role ? [link(role)] : [])],
    placeHref: place?.path ?? null,
    groups,
    factHrefs: landings?.factPages ?? {},
  };
}

/** A company's other job pages (by place and by role), and the places it hires in. */
export function relatedCompanyLandings(
  company: string,
  name: string,
  role: string | null,
  city: string | null,
  landings: JobLanding[],
  self: string,
  perGroup = 12,
): RelatedGroup[] {
  const others = landings.filter((l) => l.path !== self);
  const own = others.filter((l) => l.kind === 'company' && l.company === company);
  const group = makeGroup(perGroup);
  const groups = [
    role
      ? group(
          `${name} ${roleLabel(role)} jobs by place`,
          own.filter((l) => l.role === role && l.city && l.city !== city),
        )
      : null,
    group(
      `${name} jobs by role`,
      own.filter((l) => l.role && l.role !== role && !l.city),
    ),
    group(
      `${name} jobs by place`,
      own.filter((l) => !l.role && l.city && l.city !== city),
    ),
    group(
      `${name} jobs across India`,
      own.filter((l) => (role || city) && !l.city && (!l.role || l.role === role)),
    ),
    city
      ? group(
          `More in ${placeName(city)}`,
          others.filter(
            (l) =>
              l.city === city &&
              (l.kind === 'city' ||
                l.kind === 'district' ||
                l.kind === 'state' ||
                (l.kind === 'company' && l.company !== company && !l.role)),
          ),
        )
      : null,
  ];
  return groups.filter((g): g is RelatedGroup => g !== null);
}
