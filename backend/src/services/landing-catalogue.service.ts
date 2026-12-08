import { CuratedType } from '@prisma/client';
import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import logger from '../config/logger';
import { env } from '../config/env';
import {
  DISTRICTS,
  districtKey,
  districtOf,
  placeLevelOf,
  type IndiaDistrict,
} from '../ingest/geo/india-districts';
import { kebabize, parseJobSearchSlug, slugDisplayName } from '../lib/slugs';
import { LANDING_REGIONS, experienceFilter, landingFacetsFor } from './public-jobs.service';
import { LISTED_COMPANY_WHERE } from './curated-companies';
import { BUCKETS, hashBucket, keyHash, type SplitLevel } from '../utils/sitemap-buckets';
import { searchService, type FacetCounts, type LandingFacetsSpec } from './search.service';

/**
 * The job landing pages worth a search engine's time
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every clean address the /jobs grammar has (lib/slugs.ts parseJobSearchSlug)
 * for a search people make, built from the live data rather than a hand-made
 * list, at every level of place a job names, wherever one job or more is
 * (owner decision, 4 Nov 2026: a page for even one job):
 *   - a page for every place open jobs are in: a city or town, a district
 *     ("Pune District"), a state ("Maharashtra") and the Delhi NCR region.
 *     India is /jobs itself;
 *   - a role page for every role job titles name ("Relationship Manager",
 *     "Software Engineer"), unless a curated page has that name;
 *   - every role in every place: the curated pages that name a kind of job
 *     (categories, job types, departments, qualifications, role collections)
 *     and the title roles ("it-jobs-in-pune", "part-time-jobs-in-maharashtra");
 *   - every level of experience (2, 5, 8 and 12 years), across India and in
 *     every place; every role by experience (0 too), across India and in
 *     every place;
 *   - every company's jobs, across India and in every place, and by role
 *     ("/companies/tcs/jobs", "/companies/tcs/jobs/in/pune",
 *     "/companies/tcs/jobs/software-engineer-jobs-in-pune").
 *
 * Counted exactly, one search per role (and one for every job): the search its
 * pages show (the landingCounts surface), counted by place, by level of
 * experience and by company in the same request (landingFacetsFor). A page
 * of a place searches the job index's place fields, as these counts do, so
 * each count is the page's own. It is kept when the page indexes itself
 * (landingWorthIndexing: a job or more, and not nearly every job under
 * another name). A district's, a state's or a region's page is kept even when
 * it shows the same jobs as a town or district in it (owner decision, 5 Nov
 * 2026). So a listed page is never empty and never tells search engines to
 * skip it.
 *
 * Built every hour (the scheduler's job-landings-rebuild, and any read of an
 * older one) and kept in Redis in a compact form; the API keeps an index of
 * it in memory, so the sitemap pages through it and a landing page reads
 * only its neighbours. Additions and removals go to IndexNow through its
 * batched queue.
 */

export type LandingPlace = 'city' | 'district' | 'state';

export type LandingKind =
  | 'city'
  | 'district'
  | 'state'
  | 'role'
  | 'role-city'
  | 'role-experience'
  | 'experience'
  | 'company';

export interface JobLanding {
  /** The page's address: under /jobs, or /companies/{slug}/jobs for a company's */
  path: string;
  kind: LandingKind;
  role?: string;
  /** The place's address word: a city ("pune"), a district ("pune-district") or a state ("maharashtra") */
  city?: string;
  /** What `city` is */
  place?: LandingPlace;
  years?: number;
  /** The company page's slug */
  company?: string;
  /** The company's name, for a company's pages */
  name?: string;
  /** Jobs the page showed when the catalogue was built */
  count: number;
}

/** A landing as stored: kind, role, place word, place level, years, company, count. */
type Row = [
  LandingKind,
  string | null,
  string | null,
  LandingPlace | null,
  number | null,
  string | null,
  number,
];

interface StoredCatalogue {
  version: number;
  builtAt: string;
  /** Every open public job: what "nearly everything" is measured against */
  everyJob: number;
  /** Company names by slug */
  names: Record<string, string>;
  rows: Row[];
}

/** The catalogue before this layout (cities only, full objects): read until the first build. */
interface LegacyCatalogue {
  version: 1;
  builtAt: string;
  everyJob: number;
  landings: JobLanding[];
}

const VERSION = 2;
const KEY = `public:job-landings:v${VERSION}`;
/** When the stored catalogue was built: what a pod checks before reading it all. */
const BUILT_AT_KEY = `${KEY}:built-at`;
const PREVIOUS_KEY = 'public:job-landings:v1';
const LOCK = `${KEY}:building`;
/** Rebuilt in the background once older than this (and hourly by the scheduler). */
const STALE_MS = 60 * 60 * 1000;
const LOCK_SECONDS = 15 * 60;
/** Searches at once: gentle on the search cluster, as a rebuild runs beside live traffic. */
const PARALLEL = 4;
const EXPERIENCE_YEARS = [0, 2, 5, 8, 12];
/** Experience pages without a role start at 2 years: the fresher pages are the curated ones. */
const EXPERIENCE_ONLY_YEARS = [2, 5, 8, 12];
/** The most landings one catalogue holds; past it the smallest wait (and are logged). */
const MAX_LANDINGS = 400_000;
/** What an old frontend, reading the whole list, is given: the biggest pages. */
const LEGACY_LIST = 5_000;

// ── When a landing page is worth indexing ──────────────────────────────
// Mirror of frontend/src/lib/landing-index.ts: the page decides its own robots
// tag by the same numbers, so a listed page never refuses to be indexed.
/** A page with fewer jobs than this is left out: one (owner decision, 4 Nov 2026). */
const MIN_RESULTS = 1;
const NEARLY_EVERYTHING = 0.9;
const MIN_TOTAL_TO_COMPARE = 50;

export function landingWorthIndexing(count: number | null, total: number | null): boolean {
  if (count === null) return true;
  if (count < MIN_RESULTS) return false;
  return !(total !== null && total >= MIN_TOTAL_TO_COMPARE && count >= total * NEARLY_EVERYTHING);
}

// ── Roles from job titles ──────────────────────────────────────────────

const ABBREVIATIONS: Record<string, string> = {
  engr: 'engineer',
  eng: 'engineer',
  mgr: 'manager',
  exec: 'executive',
  dev: 'developer',
  archt: 'architect',
  mech: 'mechanical',
  spec: 'specialist',
  assoc: 'associate',
  asst: 'assistant',
  rep: 'representative',
  supp: 'support',
  sec: 'security',
  mktg: 'marketing',
  acct: 'accountant',
  sw: 'software',
  hw: 'hardware',
};
/** Levels and labels that come before the role: "Senior", "Advanced", "Intern". */
const LEADING = new Set([
  'senior',
  'sr',
  'junior',
  'jr',
  'principal',
  'staff',
  'advanced',
  'intern',
  'trainee',
  'bachelors',
  'masters',
  'graduate',
  'fresher',
  'freshers',
  'new',
  'urgent',
  'urgently',
  'hiring',
  'immediate',
  'experienced',
]);
/** What comes after the role: a grade ("II") or how it's worked ("Remote"). */
const TRAILING = new Set([
  'i',
  'ii',
  'iii',
  'iv',
  'v',
  'vi',
  'vii',
  'intern',
  'internship',
  'remote',
  'hybrid',
  'onsite',
  'wfh',
  'contract',
  'temporary',
  'permanent',
  'fulltime',
  'parttime',
  'india',
]);
/** Words a job title ends with when it names a role. */
const ROLE_WORDS = new Set([
  'accountant',
  'actuary',
  'administrator',
  'adviser',
  'advisor',
  'agent',
  'analyst',
  'animator',
  'architect',
  'artist',
  'assistant',
  'associate',
  'attendant',
  'auditor',
  'banker',
  'beautician',
  'broker',
  'buyer',
  'cashier',
  'chef',
  'chemist',
  'clerk',
  'coach',
  'consultant',
  'controller',
  'coordinator',
  'copywriter',
  'counsel',
  'counsellor',
  'counselor',
  'dentist',
  'designer',
  'developer',
  'director',
  'doctor',
  'draftsman',
  'driver',
  'economist',
  'editor',
  'electrician',
  'engineer',
  'estimator',
  'executive',
  'fitter',
  'foreman',
  'guard',
  'head',
  'housekeeper',
  'illustrator',
  'inspector',
  'instructor',
  'interpreter',
  'journalist',
  'lawyer',
  'lead',
  'leader',
  'lecturer',
  'librarian',
  'machinist',
  'manager',
  'master',
  'mechanic',
  'member',
  'mentor',
  'merchandiser',
  'nurse',
  'officer',
  'operator',
  'owner',
  'partner',
  'pharmacist',
  'photographer',
  'physician',
  'pilot',
  'planner',
  'plumber',
  'professor',
  'programmer',
  'receptionist',
  'recruiter',
  'representative',
  'researcher',
  'rider',
  'scientist',
  'secretary',
  'specialist',
  'statistician',
  'steward',
  'strategist',
  'stylist',
  'supervisor',
  'surveyor',
  'technician',
  'telecaller',
  'teacher',
  'tester',
  'therapist',
  'trader',
  'trainee',
  'trainer',
  'translator',
  'tutor',
  'underwriter',
  'welder',
  'writer',
]);
/** Role words too broad to be a page by themselves ("Manager Jobs"). */
const GENERIC = new Set([
  'administrator',
  'adviser',
  'advisor',
  'agent',
  'analyst',
  'architect',
  'assistant',
  'associate',
  'consultant',
  'controller',
  'coordinator',
  'designer',
  'developer',
  'director',
  'engineer',
  'executive',
  'head',
  'lead',
  'leader',
  'manager',
  'master',
  'member',
  'officer',
  'operator',
  'owner',
  'partner',
  'representative',
  'scientist',
  'specialist',
  'supervisor',
  'technician',
  'trainee',
]);
/** Words that make a phrase part of a longer one: "full stack", "e commerce". */
const BOUND_BEFORE = new Set([
  'full',
  'front',
  'back',
  'end',
  'cross',
  'multi',
  'non',
  'semi',
  'co',
]);
const OPENING_WORDS = new Set(['of', 'and', 'the', 'for', 'in', 'at', 'to', 'with', 'or']);
const LEVEL_WORDS = new Set(['senior', 'sr', 'junior', 'jr']);
/** Words of the /jobs address grammar itself: a role can't contain them. */
const GRAMMAR_WORDS = new Set([
  'job',
  'jobs',
  'recruitment',
  'vacancy',
  'vacancies',
  'career',
  'careers',
  'opening',
  'openings',
  'hiring',
]);

/** A title's role words: before its first separator, without codes, levels and grades. */
function titleCore(title: string): string[] {
  // A role, then a bare hyphen and a channel ("Personal Banker-Inbound"): cut at the hyphen.
  let text = ` ${title} `.replace(/([A-Za-z]+)-(?=[A-Za-z])/g, (whole, word: string) =>
    ROLE_WORDS.has(word.toLowerCase()) ? `${word} | ` : whole
  );
  // A dash with a space on either side separates ("Manager- LAP"); "Full-Stack" doesn't.
  text = text.split(/\s-|-\s|[–—]|[_|(),:;/@#[\]{}]|\s(?:in|at|for|with|to)\s/i)[0];
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => ABBREVIATIONS[w] ?? w)
    .filter((w) => !/\d/.test(w));
  while (words.length > 0 && LEADING.has(words[0])) words.shift();
  while (words.length > 0 && TRAILING.has(words[words.length - 1])) words.pop();
  return words;
}

/**
 * The role pages a job title points to, as address slugs: its whole role and
 * the shorter roles it ends with ("Area Sales Manager" → area-sales-manager,
 * sales-manager). A phrase names a role when it ends with a role word; a role
 * word alone only when it isn't a broad one.
 */
export function titleRolesOf(title: string): string[] {
  const words = titleCore(title);
  const n = words.length;
  const out: string[] = [];
  if (n === 0 || n > 6 || !ROLE_WORDS.has(words[n - 1])) return out;
  for (let len = 1; len <= Math.min(4, n); len++) {
    const phrase = words.slice(n - len);
    const before = words[n - len - 1];
    if (len === 1 && GENERIC.has(phrase[0])) continue;
    if (before !== undefined && (before.length === 1 || BOUND_BEFORE.has(before))) continue;
    if (OPENING_WORDS.has(phrase[0])) continue;
    if (phrase.some((w) => w.length === 1 || LEVEL_WORDS.has(w) || GRAMMAR_WORDS.has(w))) {
      continue;
    }
    if (phrase.join('').length < 4) continue;
    out.push(phrase.join('-'));
  }
  return out;
}

// ── Building the catalogue ─────────────────────────────────────────────

const JOB_TYPES = [
  CuratedType.JOB_CATEGORY,
  CuratedType.JOB_DEMAND,
  CuratedType.JOB_QUALIFICATION,
  CuratedType.JOB_COLLECTION,
  CuratedType.JOB_LOCATION,
  CuratedType.JOB_DEPARTMENT,
];

type LandingFacts = Omit<JobLanding, 'path' | 'count' | 'name'>;

/** A place a landing page can be about. */
interface Place {
  /** As the facets count it: "c:Pune", "d:Pune, Maharashtra", "s:Maharashtra", "r:Delhi NCR" */
  key: string;
  level: LandingPlace;
  /** The address word: "pune", "pune-district", "maharashtra", "delhi-ncr" */
  slug: string;
}

const DISTRICT_BY_KEY = new Map<string, IndiaDistrict>(DISTRICTS.map((d) => [districtKey(d), d]));

/**
 * The page a counted place has, or null when no address reads back as it:
 * the page searches by the name its address gives, which must lead to the
 * same place ("Vasco Da Gama" does; a name the resolver can't place doesn't).
 */
function placeOfKey(key: string): Place | null {
  const name = key.slice(2);
  switch (key[0]) {
    case 'c': {
      // "Delhi NCR" as a city is the region's page, which searches all its cities.
      if (LANDING_REGIONS.some((region) => region.label === name)) return null;
      const slug = kebabize(name);
      const read = slug ? placeLevelOf(slugDisplayName(slug)) : null;
      return read?.level === 'city' && read.city === name ? { key, level: 'city', slug } : null;
    }
    case 'd': {
      const district = DISTRICT_BY_KEY.get(name);
      const base = district ? kebabize(district.name) : '';
      const read = base ? placeLevelOf(`${slugDisplayName(base)} District`) : null;
      return read?.level === 'district' && read.district === district
        ? { key, level: 'district', slug: `${base}-district` }
        : null;
    }
    case 's': {
      const slug = kebabize(name);
      const read = slug ? placeLevelOf(slugDisplayName(slug)) : null;
      return read?.level === 'state' && read.state === name ? { key, level: 'state', slug } : null;
    }
    case 'r': {
      const region = LANDING_REGIONS.find((r) => r.label === name);
      return region ? { key, level: 'city', slug: region.slug } : null;
    }
    default:
      return null;
  }
}

/** A landing's address, from what it is about. */
export function landingPath(landing: LandingFacts): string {
  const at = landing.city ? `-in-${landing.city}` : '';
  switch (landing.kind) {
    case 'city':
    case 'district':
    case 'state':
      return `/jobs/in/${landing.city}`;
    case 'role':
      return `/jobs/${landing.role}-jobs`;
    case 'role-city':
      return `/jobs/${landing.role}-jobs-in-${landing.city}`;
    case 'role-experience':
      return `/jobs/${landing.role}-jobs-for-${landing.years}-years-experience${at}`;
    case 'experience':
      return `/jobs/jobs-for-${landing.years}-years-experience${at}`;
    case 'company': {
      const base = `/companies/${landing.company}/jobs`;
      if (landing.role) return `${base}/${landing.role}-jobs${at}`;
      return landing.city ? `${base}/in/${landing.city}` : base;
    }
  }
}

/** The address a landing expects to parse back to, so a role never reads as something else. */
function parsesAs(landing: LandingFacts): boolean {
  if (landing.kind === 'company') {
    if (!/^[a-z0-9-]{1,120}$/.test(landing.company ?? '')) return false;
    // A company's role page reads its last word as a /jobs role or role-in-place
    // address ("fresher-jobs", a curated page's own address, names its role too).
    if (!landing.role) return true;
    if (!landing.city) {
      const word = `${landing.role}-jobs`;
      const match = parseJobSearchSlug([word]);
      return (
        (match.kind === 'role' && match.role === word) ||
        (match.kind === 'curated' && match.preset === word)
      );
    }
    return parsesAs({
      kind: 'role-city',
      role: landing.role,
      city: landing.city,
      place: landing.place,
    });
  }
  const match = parseJobSearchSlug(
    landingPath(landing)
      .replace(/^\/jobs\//, '')
      .split('/')
  );
  switch (landing.kind) {
    case 'city':
    case 'district':
    case 'state':
      return match.kind === 'city' && match.city === landing.city && !match.state;
    case 'role':
      return match.kind === 'role' && match.role === `${landing.role}-jobs`;
    case 'role-city':
      return (
        match.kind === 'role-city' &&
        !match.modifier &&
        match.role === landing.role &&
        match.city === landing.city
      );
    case 'role-experience':
      return (
        match.kind === 'role-experience' &&
        match.role === landing.role &&
        match.experienceYears === landing.years &&
        match.city === landing.city
      );
    case 'experience':
      return (
        match.kind === 'experience' &&
        match.experienceYears === landing.years &&
        match.city === landing.city
      );
    default:
      return false;
  }
}

/** Run `task` over `items`, `PARALLEL` at a time; a failure is null. */
async function inParallel<T, R>(
  items: T[],
  task: (item: T) => Promise<R>
): Promise<Array<R | null>> {
  const out: Array<R | null> = new Array(items.length).fill(null);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        out[i] = await task(items[i]);
      } catch {
        out[i] = null;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, items.length) }, worker));
  return out;
}

/** Build the catalogue from the live jobs and curated pages, and keep it in Redis. */
export async function buildJobLandingCatalogue(): Promise<StoredCatalogue | null> {
  const started = Date.now();
  // Pages of places search the job index's place fields: until a rebuild adds
  // them (search-index-lifecycle.ts) nothing here could be counted as they are.
  if (!(await searchService.jobPlacesIndexed().catch(() => false))) {
    logger.info('Job landing catalogue: the jobs index files no places yet; build skipped');
    return null;
  }
  const [jobs, curated, companies] = await Promise.all([
    prisma.jobPost.findMany({
      where: { status: 'OPEN', publicSearchable: true },
      select: { title: true },
    }),
    prisma.curatedListing.findMany({
      where: { isPublic: true, type: { in: JOB_TYPES } },
      select: { slug: true, type: true, filterPreset: true },
    }),
    prisma.companyProfile.findMany({
      where: LISTED_COMPANY_WHERE,
      select: { id: true, slug: true, companyName: true },
    }),
  ]);
  const curatedSlugs = new Set(curated.map((row) => row.slug));
  const points = (row: { filterPreset: unknown }) =>
    Boolean((row.filterPreset as { canonical?: unknown } | null)?.canonical);

  // Roles that curated pages name. Categories and job types are the old
  // role-by-city list's, kept as they were (work-from-home included). A
  // department's role is "dept-finance", the address its pages answer to; one
  // that credits a category is that category's pages under another name.
  const roleOf = (slug: string) => slug.replace(/-jobs$/, '');
  const curatedRoles = new Set<string>();
  for (const row of curated) {
    const role = roleOf(row.slug);
    if (row.type === CuratedType.JOB_CATEGORY || row.type === CuratedType.JOB_DEMAND) {
      curatedRoles.add(role);
    } else if (
      (row.type === CuratedType.JOB_QUALIFICATION || row.type === CuratedType.JOB_DEPARTMENT) &&
      !points(row)
    ) {
      curatedRoles.add(role);
    } else if (
      row.type === CuratedType.JOB_COLLECTION &&
      row.slug.endsWith('-jobs') &&
      !points(row)
    ) {
      curatedRoles.add(role);
    }
  }

  // Roles that job titles name. A shorter role found only inside a longer
  // one ("development executive" in "business development executive") is the
  // same page under another name: kept only when it holds a job more. A role
  // a curated page names is that page's (counted with the curated roles).
  const titleRoleJobs = new Map<string, number>();
  for (const job of jobs) {
    for (const role of new Set(titleRolesOf(job.title))) {
      titleRoleJobs.set(role, (titleRoleJobs.get(role) ?? 0) + 1);
    }
  }
  const jobsFor = (role: string) => titleRoleJobs.get(role) ?? 0;
  const longerOf = new Map<string, string[]>();
  for (const role of titleRoleJobs.keys()) {
    const words = role.split('-');
    for (let i = 1; i < words.length; i++) {
      const tail = words.slice(i).join('-');
      const list = longerOf.get(tail);
      if (list) list.push(role);
      else longerOf.set(tail, [role]);
    }
  }
  const titleRoles = [...titleRoleJobs.keys()].filter(
    (role) =>
      jobsFor(role) >= MIN_RESULTS &&
      !curatedRoles.has(role) &&
      !(longerOf.get(role) ?? []).some((longer) => jobsFor(role) - jobsFor(longer) < MIN_RESULTS)
  );
  const titleRoleSet = new Set(titleRoles);
  const named = (role: string) => curatedSlugs.has(`${role}-jobs`) || curatedSlugs.has(role);
  const roles = [...curatedRoles, ...titleRoles];

  // One search for every job, and one per role, each counted by place, by
  // level of experience and by company (each by place too).
  const spec: LandingFacetsSpec = {
    years: EXPERIENCE_YEARS.map((years) => ({
      key: String(years),
      filter: experienceFilter(years),
    })),
    regions: LANDING_REGIONS.map((region) => ({ key: region.label, cities: region.cities })),
    companies: true,
  };
  const base = await landingFacetsFor({ surface: 'landingCounts' }, spec);
  const roleFacets = await inParallel(roles, (role) =>
    landingFacetsFor({ role, surface: 'landingCounts' }, spec)
  );
  const everyJob = base.total;

  const places = new Map<string, Place | null>();
  const placeFor = (key: string): Place | null => {
    if (!places.has(key)) places.set(key, placeOfKey(key));
    return places.get(key) ?? null;
  };
  const at = (place: Place) => ({ city: place.slug, place: place.level });

  const companySlug = new Map(companies.map((c) => [c.id, c.slug as string]));
  const companyName = new Map(companies.map((c) => [c.slug as string, c.companyName]));
  const names: Record<string, string> = {};

  const rows: Row[] = [];
  const seen = new Set<string>();
  const push = (landing: LandingFacts, count: number) => {
    if (!landingWorthIndexing(count, everyJob) || !parsesAs(landing)) return;
    const path = landingPath(landing);
    if (seen.has(path)) return;
    seen.add(path);
    rows.push([
      landing.kind,
      landing.role ?? null,
      landing.city ?? null,
      landing.place ?? null,
      landing.years ?? null,
      landing.company ?? null,
      count,
    ]);
  };
  /** Each place a facet counts, as a landing about that place. */
  const eachPlace = (facet: FacetCounts, make: (place: Place) => LandingFacts) => {
    for (const [key, count] of Object.entries(facet.places)) {
      const place = placeFor(key);
      if (place) push(make(place), count);
    }
  };
  /** Each listed company's jobs in a facet, across India and in every place. */
  const eachCompany = (facet: { companies: Record<string, FacetCounts> }, role?: string) => {
    for (const [id, counts] of Object.entries(facet.companies)) {
      const slug = companySlug.get(id);
      if (!slug) continue;
      const own = { kind: 'company' as const, company: slug, ...(role ? { role } : {}) };
      push(own, counts.total);
      eachPlace(counts, (place) => ({ ...own, ...at(place) }));
      names[slug] ??= companyName.get(slug) ?? slug;
    }
  };

  // Places, experience alone and companies, from every job.
  eachPlace(base, (place) => ({ kind: place.level, ...at(place) }));
  for (const years of EXPERIENCE_ONLY_YEARS) {
    const facet = base.years[String(years)];
    if (!facet) continue;
    push({ kind: 'experience', years }, facet.total);
    eachPlace(facet, (place) => ({ kind: 'experience', years, ...at(place) }));
  }
  eachCompany(base);
  // Each role across India, in every place, by experience and by company.
  let failedSearches = 0;
  roles.forEach((role, i) => {
    const facet = roleFacets[i];
    if (!facet) {
      failedSearches++;
      return;
    }
    // A curated page by the role's name is its page across India.
    if (titleRoleSet.has(role) && !named(role)) push({ kind: 'role', role }, facet.total);
    eachPlace(facet, (place) => ({ kind: 'role-city', role, ...at(place) }));
    for (const years of EXPERIENCE_YEARS) {
      const level = facet.years[String(years)];
      if (!level) continue;
      push({ kind: 'role-experience', role, years }, level.total);
      eachPlace(level, (place) => ({ kind: 'role-experience', role, years, ...at(place) }));
    }
    eachCompany(facet, role);
  });

  rows.sort((a, b) => b[6] - a[6]);
  if (rows.length > MAX_LANDINGS) {
    logger.warn('Job landing catalogue: landings past the cap left out', {
      landings: rows.length,
      kept: MAX_LANDINGS,
      smallestKept: rows[MAX_LANDINGS - 1][6],
    });
    rows.length = MAX_LANDINGS;
  }
  const listedCompanies = new Set(rows.map((row) => row[5]));
  for (const slug of Object.keys(names)) if (!listedCompanies.has(slug)) delete names[slug];

  const catalogue: StoredCatalogue = {
    version: VERSION,
    builtAt: new Date().toISOString(),
    everyJob,
    names,
    rows,
  };
  const previous = (await readStored(KEY)) ?? (await readStored(PREVIOUS_KEY));
  const previousSize = previous ? sizeOf(previous) : 0;
  // A search that failed answers few or no counts: keep the last catalogue
  // rather than tell search engines that most pages went.
  if (previousSize >= 200 && rows.length < previousSize / 2) {
    logger.error('Job landing catalogue build looks broken; keeping the previous one', {
      listed: rows.length,
      previouslyListed: previousSize,
      failedSearches,
    });
    return previous && 'rows' in previous ? previous : null;
  }
  await redis.set(KEY, JSON.stringify(catalogue));
  await redis.set(BUILT_AT_KEY, catalogue.builtAt);
  const byKind: Record<string, number> = {};
  for (const [kind, role, , place] of rows) {
    const name = `${kind}${kind === 'company' && role ? '+role' : ''}${place && place !== 'city' ? `@${place}` : ''}`;
    byKind[name] = (byKind[name] ?? 0) + 1;
  }
  logger.info('Job landing catalogue built', {
    jobs: jobs.length,
    roles: roles.length,
    searches: roles.length + 1,
    failedSearches,
    listed: rows.length,
    byKind,
    ms: Date.now() - started,
  });
  await announceChanges(previous, catalogue);
  return catalogue;
}

/** How many landings a stored catalogue lists. */
function sizeOf(stored: StoredCatalogue | LegacyCatalogue): number {
  return 'rows' in stored ? stored.rows.length : stored.landings.length;
}

/** A stored catalogue's landings, with their addresses and company names. */
function decode(stored: StoredCatalogue | LegacyCatalogue): JobLanding[] {
  if (!('rows' in stored)) return stored.landings;
  return stored.rows.map(([kind, role, city, place, years, company, count]) => {
    const facts: LandingFacts = {
      kind,
      ...(role ? { role } : {}),
      ...(city ? { city } : {}),
      ...(place ? { place } : {}),
      ...(years !== null ? { years } : {}),
      ...(company ? { company } : {}),
    };
    return {
      ...facts,
      path: landingPath(facts),
      ...(company && stored.names[company] ? { name: stored.names[company] } : {}),
      count,
    };
  });
}

/** IndexNow chunks: the queue's set takes them a few thousand at a time. */
const ANNOUNCE_CHUNK = 5_000;

/**
 * New and dropped landing pages, to IndexNow through its queue (flushed every
 * 10 minutes, 10,000 at a time: ingest/seo/ramp.ts), so a build that adds
 * many pages reaches it over a few flushes rather than in one request.
 */
async function announceChanges(
  previous: StoredCatalogue | LegacyCatalogue | null,
  next: StoredCatalogue
): Promise<void> {
  if (!previous) return;
  const before = new Set(decode(previous).map((l) => l.path));
  const after = new Set(decode(next).map((l) => l.path));
  const changed = [
    ...[...after].filter((p) => !before.has(p)),
    ...[...before].filter((p) => !after.has(p)),
  ];
  if (changed.length === 0) return;
  const base = (env.NEXT_PUBLIC_APP_URL || 'https://hireadda.in').replace(/\/$/, '');
  try {
    const { queueIndexNow } = await import('../ingest/seo/ramp');
    for (let i = 0; i < changed.length; i += ANNOUNCE_CHUNK) {
      await queueIndexNow(changed.slice(i, i + ANNOUNCE_CHUNK).map((p) => `${base}${p}`));
    }
  } catch (err) {
    logger.warn('IndexNow queue for landing pages failed', {
      err: err instanceof Error ? err.message : err,
    });
  }
}

async function readStored(key: string): Promise<StoredCatalogue | LegacyCatalogue | null> {
  try {
    const raw = await redis.get(key);
    const parsed = raw ? (JSON.parse(raw) as StoredCatalogue | LegacyCatalogue) : null;
    if (!parsed) return null;
    if ('rows' in parsed) return Array.isArray(parsed.rows) ? parsed : null;
    return Array.isArray(parsed.landings) ? parsed : null;
  } catch {
    return null;
  }
}

let building: Promise<StoredCatalogue | null> | null = null;

/** One build at a time across the API's pods (Redis lock), and per process. */
async function rebuild(): Promise<StoredCatalogue | null> {
  if (building) return building;
  const locked = await redis.set(LOCK, '1', 'EX', LOCK_SECONDS, 'NX').catch(() => null);
  if (locked !== 'OK') return null;
  building = buildJobLandingCatalogue().finally(() => {
    building = null;
    void redis.del(LOCK).catch(() => 0);
  });
  return building;
}

/** The scheduler's hourly build (search-upkeep.queue.ts); skipped while another build runs. */
export async function rebuildJobLandingCatalogue(): Promise<void> {
  await rebuild();
}

// ── Reading the catalogue ──────────────────────────────────────────────

interface CatalogueIndex {
  builtAt: string | null;
  everyJob: number;
  /** Biggest first */
  all: JobLanding[];
  byPath: Map<string, JobLanding>;
  byRole: Map<string, JobLanding[]>;
  byCity: Map<string, JobLanding[]>;
  byCompany: Map<string, JobLanding[]>;
  byKind: Map<LandingKind, JobLanding[]>;
  /** Filtered lists the feed has served, by filter */
  feeds: Map<string, JobLanding[]>;
  /** A filtered list split into sitemap files by address, each sorted by address, by filter and level */
  buckets: Map<string, JobLanding[][]>;
  /** The place pages in each district's and state's page, by its word (built on first use) */
  placeChildren?: Map<string, JobLanding[]>;
}

/** How often a pod checks whether a newer catalogue was built. */
const CHECK_MS = 30_000;
let held: { checkedAt: number; index: CatalogueIndex } | null = null;
let loading: Promise<CatalogueIndex> | null = null;

function indexOf(stored: StoredCatalogue | LegacyCatalogue | null): CatalogueIndex {
  const all = stored ? decode(stored).sort((a, b) => b.count - a.count) : [];
  const index: CatalogueIndex = {
    builtAt: stored?.version === VERSION ? stored.builtAt : null,
    everyJob: stored?.everyJob ?? 0,
    all,
    byPath: new Map(),
    byRole: new Map(),
    byCity: new Map(),
    byCompany: new Map(),
    byKind: new Map(),
    feeds: new Map(),
    buckets: new Map(),
  };
  const add = <K>(map: Map<K, JobLanding[]>, key: K | undefined, landing: JobLanding) => {
    if (key === undefined) return;
    const list = map.get(key);
    if (list) list.push(landing);
    else map.set(key, [landing]);
  };
  for (const landing of all) {
    index.byPath.set(landing.path, landing);
    add(index.byRole, landing.role, landing);
    add(index.byCity, landing.city, landing);
    add(index.byCompany, landing.company, landing);
    add(index.byKind, landing.kind, landing);
  }
  return index;
}

/** A read starts a build at most this often from one pod (the scheduler's hourly one aside). */
const READ_REBUILD_EVERY_MS = 10 * 60 * 1000;
let readRebuildAt = 0;

/** Start a build when the catalogue is missing or an hour old (never waited for). */
function rebuildIfStale(builtAt: string | null): void {
  if (builtAt && Date.now() - Date.parse(builtAt) <= STALE_MS) return;
  if (Date.now() - readRebuildAt < READ_REBUILD_EVERY_MS) return;
  readRebuildAt = Date.now();
  void rebuild().catch((err: unknown) =>
    logger.warn('Job landing catalogue build failed', {
      err: err instanceof Error ? err.message : err,
    })
  );
}

async function loadIndex(): Promise<CatalogueIndex> {
  const builtAt = await redis.get(BUILT_AT_KEY).catch(() => null);
  if (held && builtAt !== null && builtAt === held.index.builtAt) {
    held.checkedAt = Date.now();
    rebuildIfStale(builtAt);
    return held.index;
  }
  const stored = (await readStored(KEY)) ?? (await readStored(PREVIOUS_KEY));
  const index = indexOf(stored);
  held = { checkedAt: Date.now(), index };
  rebuildIfStale(index.builtAt);
  return index;
}

/**
 * The catalogue as this pod holds it, checked against Redis at most every 30
 * seconds and read again only when a newer one was built. Never waits for a
 * build: until the first one is done it is the old city list, or empty.
 */
async function catalogueIndex(): Promise<CatalogueIndex> {
  if (held && Date.now() - held.checkedAt < CHECK_MS) return held.index;
  loading ??= loadIndex().finally(() => {
    loading = null;
  });
  return loading;
}

/** The last counts read from a built catalogue, for a pod that has none yet */
const STAT_COUNTS_KEY = 'job-landings:stat-counts';

/**
 * How many cities and towns have open jobs, and how many job roles do, each
 * with a page of its own: the homepage's and About's counters (GET
 * /public/stats, cached like its jobs and companies counts; 13 Nov 2026). From
 * the catalogue, which is rebuilt every hour. A pod that hasn't read a built
 * one yet (the first minutes after it starts) answers with the last counts;
 * null when none were ever kept.
 */
export async function landingStatCounts(): Promise<{ cities: number; roles: number } | null> {
  const index = await catalogueIndex();
  const cities = index.byKind.get('city')?.length ?? 0;
  const roles = index.byKind.get('role')?.length ?? 0;
  if (cities > 0 && roles > 0) {
    redis.set(STAT_COUNTS_KEY, JSON.stringify({ cities, roles })).catch(() => undefined);
    return { cities, roles };
  }
  try {
    const raw = await redis.get(STAT_COUNTS_KEY);
    const last = raw ? (JSON.parse(raw) as { cities?: unknown; roles?: unknown }) : null;
    if (last && typeof last.cities === 'number' && typeof last.roles === 'number') {
      return { cities: last.cities, roles: last.roles };
    }
  } catch {
    // Redis unreadable: what this pod has, below
  }
  return cities > 0 || roles > 0 ? { cities, roles } : null;
}

/** When the catalogue was built, or null before the first build (the sitemap's lastmod). */
export async function landingsBuiltAt(): Promise<string | null> {
  return redis.get(BUILT_AT_KEY).catch(() => null);
}

/** The biggest landings, for a frontend that still reads the whole list at once. */
export async function legacyLandings(): Promise<{
  landings: JobLanding[];
  builtAt: string | null;
}> {
  const index = await catalogueIndex();
  return { landings: index.all.slice(0, LEGACY_LIST), builtAt: index.builtAt };
}

export const LANDING_KINDS: readonly LandingKind[] = [
  'city',
  'district',
  'state',
  'role',
  'role-city',
  'role-experience',
  'experience',
  'company',
];

/**
 * A page of the catalogue, biggest first: of some kinds, and only the
 * landings about no place (and, for companies, about no role) when `plain`.
 * The sitemap pages through it; /site-map reads its first pages.
 */
export async function landingFeed(opts: {
  kinds?: LandingKind[];
  plain?: boolean;
  offset: number;
  limit: number;
}): Promise<{ landings: JobLanding[]; total: number; builtAt: string | null }> {
  const index = await catalogueIndex();
  const list = feedList(index, opts.kinds, opts.plain);
  return {
    landings: list.slice(opts.offset, opts.offset + opts.limit),
    total: list.length,
    builtAt: index.builtAt,
  };
}

/** The catalogue's landings of some kinds (and only plain ones when asked), biggest first. */
function feedList(index: CatalogueIndex, kinds?: LandingKind[], plain?: boolean): JobLanding[] {
  const key = `${(kinds ?? []).join(',')}|${plain ? 1 : 0}`;
  let list = index.feeds.get(key);
  if (!list) {
    list = index.all.filter(
      (l) =>
        (!kinds?.length || kinds.includes(l.kind)) &&
        (!plain || (!l.city && !(l.kind === 'company' && l.role)))
    );
    index.feeds.set(key, list);
  }
  return list;
}

/**
 * A page of one sitemap file's landings (owner decision, 6 Nov 2026): the file
 * a fixed set of addresses, by a hash of each (utils/sitemap-buckets.ts), so a
 * page is in exactly one file of a level however the catalogue changes between
 * the files' renders. Of some kinds, sorted by address, after `after`; `cursor`
 * is the last address when more follow, for the next page.
 */
export async function landingFeedBucket(opts: {
  kinds?: LandingKind[];
  level: SplitLevel;
  bucket: number;
  after: string | null;
  limit: number;
}): Promise<{
  landings: JobLanding[];
  total: number;
  builtAt: string | null;
  cursor: string | null;
}> {
  const index = await catalogueIndex();
  const key = `${(opts.kinds ?? []).join(',')}|L${opts.level}`;
  let split = index.buckets.get(key);
  if (!split) {
    split = Array.from({ length: BUCKETS[opts.level] }, () => [] as JobLanding[]);
    for (const landing of feedList(index, opts.kinds, false)) {
      split[hashBucket(landing.path, opts.level)].push(landing);
    }
    for (const files of split) {
      files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    }
    index.buckets.set(key, split);
  }
  const mine = split[opts.bucket] ?? [];
  // The first address after `after`.
  let start = 0;
  if (opts.after !== null) {
    let hi = mine.length;
    while (start < hi) {
      const mid = (start + hi) >> 1;
      if (mine[mid].path <= opts.after) start = mid + 1;
      else hi = mid;
    }
  }
  const landings = mine.slice(start, start + opts.limit);
  return {
    landings,
    total: mine.length,
    builtAt: index.builtAt,
    cursor: start + opts.limit < mine.length ? landings[landings.length - 1].path : null,
  };
}

const isPlacePage = (l: JobLanding) =>
  l.kind === 'city' || l.kind === 'district' || l.kind === 'state';

/**
 * The places above a place's page, as page words, the closest first (5 Dec
 * 2026): a town's or city's district and state, a district's state. None for
 * a state or a region (Delhi NCR). Landing pages linked only places of their
 * own level until then.
 */
export function parentPlaceSlugs(slug: string, level: LandingPlace | undefined): string[] {
  if (level === 'state') return [];
  const read = placeLevelOf(
    level === 'district'
      ? `${slugDisplayName(slug.replace(/-district$/, ''))} District`
      : slugDisplayName(slug)
  );
  if (read.level === 'district') return [kebabize(read.district.state)].filter(Boolean);
  if (read.level !== 'city') return [];
  const district = districtOf(read.city, read.state);
  return [
    ...(district ? [`${kebabize(district.name)}-district`] : []),
    ...(read.state ? [kebabize(read.state)] : []),
  ].filter((word) => word && word !== '-district' && word !== slug);
}

/** The place pages in each district's and state's page, biggest first (once per catalogue) */
function placeChildrenOf(index: CatalogueIndex): Map<string, JobLanding[]> {
  if (index.placeChildren) return index.placeChildren;
  const children = new Map<string, JobLanding[]>();
  for (const landing of index.all) {
    if (!landing.city || (landing.kind !== 'city' && landing.kind !== 'district')) continue;
    for (const parent of parentPlaceSlugs(landing.city, landing.place ?? landing.kind)) {
      const list = children.get(parent);
      if (list) list.push(landing);
      else children.set(parent, [landing]);
    }
  }
  index.placeChildren = children;
  return children;
}

/** Smaller pages each list adds after its biggest: picked by the page's own address */
const LONG_TAIL = 3;

/** A job page's links to the landing pages it's on (5 Dec 2026) */
export interface JobPageLandings {
  /**
   * The page of the place its own location names, the closest listed: its
   * city's, else its region's, district's or state's (its breadcrumbs' place)
   */
  home: JobLanding | null;
  /** Its places' pages: each city it names (and a region it's in), then their districts and states */
  places: JobLanding[];
  /** Its title's roles, the most precise first: in its places, then across India */
  roles: JobLanding[];
  /** Its company's job pages: across India, in its places, and by its roles */
  company: JobLanding[];
  /** Its curated pages' role in its places ("IT Jobs in Pune"), from `curatedRoles` */
  curatedPlaces: JobLanding[];
  /** The page of the role its "Role" fact names ("Sales Manager Jobs"), when listed */
  rolePage: JobLanding | null;
}

/** The most pages of each sort a job page links */
const JOB_PAGE_LINKS = 8;

/** A job's places as the jobs index files them (search.service jobPlaceFields) */
interface JobPlaceFields {
  placeCities: string[];
  placeDistricts: string[];
  placeStates: string[];
}

/** The places' page words, the closest first: cities, Delhi NCR for its cities, districts, states */
function placeSlugsOf({ placeCities, placeDistricts, placeStates }: JobPlaceFields): string[] {
  const keys = [
    ...placeCities.map((city) => `c:${city}`),
    ...LANDING_REGIONS.filter((region) =>
      region.cities.some((city) => placeCities.includes(city))
    ).map((region) => `r:${region.label}`),
    ...placeDistricts.map((district) => `d:${district}`),
    ...placeStates.map((state) => `s:${state}`),
  ];
  const slugs: string[] = [];
  for (const key of keys) {
    const place = placeOfKey(key);
    if (place && !slugs.includes(place.slug)) slugs.push(place.slug);
  }
  return slugs;
}

/**
 * The landing pages a job is on (5 Dec 2026), for its page's breadcrumbs and
 * links: its places' pages (a city, its district, its state; Delhi NCR for
 * its cities), its title's roles there and across India (titleRolesOf, as
 * the catalogue names them), and its company's job pages. Only pages in the
 * catalogue, so every link leads to a page that lists jobs and indexes
 * itself; none before the first build. Job pages linked none of these until
 * then: 0 links to a city or a role page.
 */
export async function jobPageLandings(job: {
  title: string;
  /** Every place the job names */
  places: JobPlaceFields;
  /** The places its own location names (its location line's) */
  home: JobPlaceFields;
  /** Its company's page slug; none for a confidential job */
  company?: string | null;
  /** The curated pages that list it, by the role the catalogue gives them ("it", "full-time") */
  curatedRoles?: string[];
  /** Its "Role" fact as its employer wrote it ("Sales Manager") */
  roleText?: string | null;
}): Promise<JobPageLandings> {
  const index = await catalogueIndex();
  if (index.all.length === 0) {
    return { home: null, places: [], roles: [], company: [], curatedPlaces: [], rolePage: null };
  }
  const slugs = placeSlugsOf(job.places);
  const home =
    placeSlugsOf(job.home)
      .map((slug) => index.byPath.get(`/jobs/in/${slug}`))
      .find((landing): landing is JobLanding => Boolean(landing)) ?? null;
  const listed = (paths: string[]) => {
    const out: JobLanding[] = [];
    for (const path of new Set(paths)) {
      const landing = index.byPath.get(path);
      if (landing) out.push(landing);
      if (out.length >= JOB_PAGE_LINKS) break;
    }
    return out;
  };
  // "area-sales-manager" before "sales-manager": the closest page first
  const roles = [...new Set(titleRolesOf(job.title))].reverse();
  const company = job.company && /^[a-z0-9-]{1,120}$/.test(job.company) ? job.company : null;
  return {
    home,
    places: listed(slugs.map((slug) => `/jobs/in/${slug}`)),
    roles: listed(
      roles.flatMap((role) => [
        ...slugs.map((slug) => `/jobs/${role}-jobs-in-${slug}`),
        `/jobs/${role}-jobs`,
      ])
    ),
    company: company
      ? listed([
          `/companies/${company}/jobs`,
          ...slugs.map((slug) => `/companies/${company}/jobs/in/${slug}`),
          ...roles.map((role) => `/companies/${company}/jobs/${role}-jobs`),
        ])
      : [],
    curatedPlaces: listed(
      (job.curatedRoles ?? [])
        .filter((role) => /^[a-z0-9-]{1,80}$/.test(role))
        .flatMap((role) => slugs.map((slug) => `/jobs/${role}-jobs-in-${slug}`))
    ),
    // The most precise role its "Role" fact names that has a page
    rolePage:
      [...new Set(titleRolesOf(job.roleText ?? ''))]
        .reverse()
        .map((role) => index.byPath.get(`/jobs/${role}-jobs`))
        .find((landing): landing is JobLanding => landing?.kind === 'role') ?? null,
  };
}

/**
 * The catalogue's pages at these addresses, in their order: an address it
 * doesn't list is left out (all of them before the first build). The search
 * for AI agents asks it whether a company's jobs page and the pages people
 * searched are listed (8 Dec 2026).
 */
export async function landingsAt(paths: readonly string[]): Promise<JobLanding[]> {
  const index = await catalogueIndex();
  return paths.flatMap((path) => {
    const landing = index.byPath.get(path);
    return landing ? [landing] : [];
  });
}

/** The most neighbours of each sort a page is given. */
const NEIGHBOURS = 40;

/**
 * A landing page's neighbours in the catalogue, biggest first: the same role
 * in other places and at other levels of experience, other roles, levels and
 * companies in the same place, the same company elsewhere and by role. The
 * page groups them (frontend lib/job-landings.ts relatedLandings). `listed`
 * says whether the page itself is in the catalogue (null before the first
 * build: nothing is known).
 */
export async function landingNeighbours(page: {
  path: string;
  role?: string;
  city?: string;
  years?: number;
  company?: string;
}): Promise<{
  listed: boolean | null;
  landings: JobLanding[];
  /** The places above the page's place (its district's, its state's), the closest first; with a role, that role there too */
  parents: JobLanding[];
  /** The places inside a district's or a state's page (with a role, that role there), biggest first */
  children: JobLanding[];
}> {
  const index = await catalogueIndex();
  if (index.all.length === 0) return { listed: null, landings: [], parents: [], children: [] };
  const picked = new Map<string, JobLanding>();
  // A few of the smaller pages too, the same few for this page every time,
  // different from its neighbours' (5 Dec 2026): pages past the biggest
  // were reached only from the sitemap
  let seed = parseInt(keyHash(page.path).slice(0, 8), 16);
  const take = (
    list: JobLanding[] | undefined,
    n: number,
    keep: (l: JobLanding) => boolean = () => true,
    into: Map<string, JobLanding> = picked
  ) => {
    let taken = 0;
    const rest: JobLanding[] = [];
    for (const landing of list ?? []) {
      if (landing.path === page.path || !keep(landing)) continue;
      if (taken < n) {
        into.set(landing.path, landing);
        taken++;
      } else if (n >= 10) {
        rest.push(landing);
      }
    }
    for (let i = 0; i < LONG_TAIL && rest.length > 0; i++) {
      const [landing] = rest.splice(seed % rest.length, 1);
      into.set(landing.path, landing);
      seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) >>> 0;
    }
  };
  const { role, city, years, company } = page;
  const here = city ? index.byCity.get(city) : undefined;
  if (company) {
    const own = index.byCompany.get(company);
    take(own, NEIGHBOURS, (l) => !l.role && Boolean(l.city));
    take(own, NEIGHBOURS, (l) => Boolean(l.role) && !l.city);
    if (role) take(own, NEIGHBOURS, (l) => l.role === role && Boolean(l.city));
    take(own, 1, (l) => !l.role && !l.city);
    take(here, NEIGHBOURS, (l) => l.kind === 'company' && !l.role);
    take(here, 1, isPlacePage);
  } else {
    if (role) {
      const own = index.byRole.get(role);
      take(own, NEIGHBOURS, (l) => l.kind === 'role-city' && l.place !== 'state');
      take(own, NEIGHBOURS / 2, (l) => l.kind === 'role-city' && l.place === 'state');
      take(own, 10, (l) => l.kind === 'role-experience' && !l.city);
      take(own, 1, (l) => l.kind === 'role');
      if (city) take(own, 20, (l) => l.city === city && l.kind !== 'company');
      if (years !== undefined) {
        take(
          own,
          NEIGHBOURS,
          (l) => l.kind === 'role-experience' && l.years === years && Boolean(l.city)
        );
      }
    } else if (years !== undefined) {
      const levels = index.byKind.get('experience');
      take(levels, NEIGHBOURS, (l) => l.years === years && Boolean(l.city));
      take(levels, 10, (l) => (l.city ?? null) === (city ?? null));
    }
    if (city) {
      take(here, NEIGHBOURS, (l) => l.kind === 'role-city');
      take(here, 10, (l) => l.kind === 'experience');
      take(here, NEIGHBOURS, (l) => l.kind === 'company' && !l.role);
      take(here, 1, isPlacePage);
      const level = here?.find(isPlacePage)?.kind ?? 'city';
      take(index.byKind.get(level), NEIGHBOURS);
    }
  }

  // The places above and below this one (5 Dec 2026): a city's district and
  // state, a state's districts and cities; for a role in a place, that role
  // there too. The page's breadcrumbs name its parents.
  const parents: JobLanding[] = [];
  const children = new Map<string, JobLanding>();
  if (city && !company) {
    const own = here?.find(isPlacePage);
    const level = own?.place ?? (own?.kind as LandingPlace | undefined);
    for (const parent of parentPlaceSlugs(city, level)) {
      const placePage = index.byPath.get(`/jobs/in/${parent}`);
      if (!placePage) continue;
      const rolePage = role ? index.byPath.get(`/jobs/${role}-jobs-in-${parent}`) : undefined;
      parents.push(placePage);
      picked.set(placePage.path, placePage);
      if (rolePage) {
        parents.push(rolePage);
        picked.set(rolePage.path, rolePage);
      }
    }
    const inside = placeChildrenOf(index).get(city);
    if (inside && years === undefined) {
      if (role) {
        const cities = new Set(inside.map((l) => l.city));
        take(
          index.byRole.get(role),
          NEIGHBOURS,
          (l) => l.kind === 'role-city' && cities.has(l.city),
          children
        );
      } else {
        take(inside, NEIGHBOURS, () => true, children);
      }
    }
  }
  return {
    listed: index.byPath.has(page.path),
    landings: [...picked.values()],
    parents,
    children: [...children.values()],
  };
}
