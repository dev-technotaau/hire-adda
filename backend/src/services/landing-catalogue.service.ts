import { CuratedType } from '@prisma/client';
import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import logger from '../config/logger';
import { env } from '../config/env';
import { resolveIndiaPlace } from '../ingest/geo/india-places';
import { landingSlugFor, parseJobSearchSlug, slugDisplayName } from '../lib/slugs';
import { countPublicJobsMatching, type PublicJobSearchInput } from './public-jobs.service';
import { INDEXNOW_SHARED_ENDPOINT, pingIndexNow } from './indexnow.service';

/**
 * The job landing pages worth a search engine's time
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every clean address the /jobs grammar has (lib/slugs.ts parseJobSearchSlug)
 * for a search people make, built from the live data rather than a hand-made
 * list:
 *   - a city page for every curated city and every city open jobs are in;
 *   - a role page for every role job titles name often enough ("Relationship
 *     Manager", "Software Engineer"), unless a curated page has that name;
 *   - every role in every such city: the curated pages that name a kind of job
 *     (categories, job types, departments, qualifications, role collections)
 *     and the title roles ("it-jobs-in-pune", "part-time-jobs-in-thane");
 *   - every role by experience (0, 2, 5, 8 and 12 years).
 *
 * Each is counted by the search its page shows (countPublicJobsMatching, the
 * landingCounts surface) and kept when the page indexes itself: 5 jobs or
 * more, and not nearly every job under another name (landingWorthIndexing).
 * So a listed page is never thin and never tells search engines to skip it.
 * A curated role with fewer than 5 jobs in all isn't crossed with anything:
 * none of its cities or levels could hold 5.
 *
 * Built at most every few hours and kept in Redis: a sitemap or a page reads
 * it for the price of one Redis read. Additions and removals go to IndexNow.
 */

export interface JobLanding {
  /** The page's address, from /jobs */
  path: string;
  kind: 'city' | 'role' | 'role-city' | 'role-experience';
  role?: string;
  city?: string;
  years?: number;
  /** Jobs the page showed when the catalogue was built */
  count: number;
}

export interface JobLandingCatalogue {
  version: number;
  builtAt: string;
  /** Every open public job: what "nearly everything" is measured against */
  everyJob: number;
  landings: JobLanding[];
}

const VERSION = 1;
const KEY = `public:job-landings:v${VERSION}`;
const LOCK = `${KEY}:building`;
/** Rebuilt in the background once older than this. */
const STALE_MS = 6 * 60 * 60 * 1000;
const LOCK_SECONDS = 15 * 60;
/** Counts at once: gentle on the search cluster, as a rebuild runs beside live traffic. */
const PARALLEL = 4;
const EXPERIENCE_YEARS = [0, 2, 5, 8, 12];

// ── When a landing page is worth indexing ──────────────────────────────
// Mirror of frontend/src/lib/landing-index.ts: the page decides its own robots
// tag by the same numbers, so a listed page never refuses to be indexed.
const MIN_RESULTS = 5;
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

interface Candidate {
  landing: Omit<JobLanding, 'count'>;
  input: PublicJobSearchInput;
}

/** The address a candidate expects to parse back to, so a role never reads as something else. */
function parsesAs(landing: Omit<JobLanding, 'count'>): boolean {
  const match = parseJobSearchSlug(landing.path.replace(/^\/jobs\//, '').split('/'));
  switch (landing.kind) {
    case 'city':
      return match.kind === 'city' && match.city === landing.city;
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
        match.experienceYears === landing.years
      );
    default:
      return false;
  }
}

/** Each search's job count, in order; null where a count failed. */
async function countAll(inputs: PublicJobSearchInput[]): Promise<Array<number | null>> {
  const counts: Array<number | null> = new Array(inputs.length).fill(null);
  let next = 0;
  const worker = async () => {
    while (next < inputs.length) {
      const i = next++;
      try {
        counts[i] = await countPublicJobsMatching({ ...inputs[i], surface: 'landingCounts' });
      } catch {
        counts[i] = null;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, inputs.length) }, worker));
  return counts;
}

/** Build the catalogue from the live jobs and curated pages, and keep it in Redis. */
export async function buildJobLandingCatalogue(): Promise<JobLandingCatalogue> {
  const started = Date.now();
  const [jobs, curated] = await Promise.all([
    prisma.jobPost.findMany({
      where: { status: 'OPEN', publicSearchable: true },
      select: { title: true, location: true },
    }),
    prisma.curatedListing.findMany({
      where: { isPublic: true, type: { in: JOB_TYPES } },
      select: { slug: true, type: true, filterPreset: true },
    }),
  ]);
  const curatedSlugs = new Set(curated.map((row) => row.slug));
  const points = (row: { filterPreset: unknown }) =>
    Boolean((row.filterPreset as { canonical?: unknown } | null)?.canonical);

  // Cities: every curated one, and every city five or more open jobs are in.
  const cityJobs = new Map<string, number>();
  const jobCity: Array<string | null> = jobs.map((job) => {
    const name = resolveIndiaPlace(job.location)?.city;
    const slug = name ? landingSlugFor(name) : null;
    if (slug) cityJobs.set(slug, (cityJobs.get(slug) ?? 0) + 1);
    return slug;
  });
  const cities = new Set<string>(
    curated
      .filter((row) => row.type === CuratedType.JOB_LOCATION && !points(row))
      .map((row) => row.slug.replace(/^jobs-in-/, ''))
  );
  for (const [slug, count] of cityJobs) if (count >= MIN_RESULTS) cities.add(slug);

  // Roles that curated pages name. Categories and job types are the old
  // role-by-city list's, kept as they were (work-from-home included).
  const roleOf = (slug: string) => slug.replace(/-jobs$/, '');
  const curatedRoles = new Set<string>();
  const experienceRoles = new Set<string>();
  for (const row of curated) {
    const role = roleOf(row.slug);
    if (row.type === CuratedType.JOB_CATEGORY || row.type === CuratedType.JOB_DEMAND) {
      curatedRoles.add(role);
      experienceRoles.add(role);
    } else if (row.type === CuratedType.JOB_QUALIFICATION && !points(row)) {
      curatedRoles.add(role);
    } else if (row.type === CuratedType.JOB_DEPARTMENT && !points(row)) {
      // "dept-finance", the address its pages answer to (read "Finance
      // Department" on them). One that credits a category is that category's
      // pages under another name, and those are listed already.
      curatedRoles.add(role);
      experienceRoles.add(role);
    } else if (row.type === CuratedType.JOB_COLLECTION && row.slug.endsWith('-jobs')) {
      if (points(row)) continue;
      curatedRoles.add(role);
      experienceRoles.add(role);
    }
  }

  // Roles that job titles name, with the cities they're in.
  const titleRoleJobs = new Map<string, number>();
  const roleCityJobs = new Map<string, number>();
  jobs.forEach((job, i) => {
    for (const role of new Set(titleRolesOf(job.title))) {
      titleRoleJobs.set(role, (titleRoleJobs.get(role) ?? 0) + 1);
      const city = jobCity[i];
      if (city && cities.has(city)) {
        const key = `${role} ${city}`;
        roleCityJobs.set(key, (roleCityJobs.get(key) ?? 0) + 1);
      }
    }
  });
  const named = (role: string) => curatedSlugs.has(`${role}-jobs`) || curatedSlugs.has(role);
  const jobsFor = (role: string) => titleRoleJobs.get(role) ?? 0;
  const common = [...titleRoleJobs].filter(([, n]) => n >= MIN_RESULTS).map(([r]) => r);
  // A shorter role found almost only inside a longer one ("development
  // executive" in "business development executive") is the same page under
  // another name: kept only when it holds five more jobs than the longer one.
  const titleRoles = common.filter(
    (role) =>
      !common.some(
        (longer) => longer.endsWith(`-${role}`) && jobsFor(role) - jobsFor(longer) < MIN_RESULTS
      )
  );
  const titleRoleSet = new Set(titleRoles);

  // A role's cities and levels can't hold more jobs than the role itself:
  // one count per curated role spares the combinations of the small ones.
  const curatedRoleList = [...curatedRoles];
  const roleTotals = await countAll(curatedRoleList.map((role) => ({ role })));
  const tooSmall = new Set(
    curatedRoleList.filter((_, i) => {
      const total = roleTotals[i];
      return total !== null && total < MIN_RESULTS;
    })
  );

  const candidates: Candidate[] = [];
  const add = (landing: Omit<JobLanding, 'count'>, input: PublicJobSearchInput) => {
    if (parsesAs(landing)) candidates.push({ landing, input });
  };
  for (const city of cities) {
    add({ path: `/jobs/in/${city}`, kind: 'city', city }, { location: slugDisplayName(city) });
  }
  for (const role of titleRoles) {
    // A curated page by this name is the role's page (and already listed).
    if (named(role)) continue;
    add({ path: `/jobs/${role}-jobs`, kind: 'role', role }, { role });
  }
  for (const role of curatedRoles) {
    if (tooSmall.has(role)) continue;
    for (const city of cities) {
      add(
        { path: `/jobs/${role}-jobs-in-${city}`, kind: 'role-city', role, city },
        { role, location: slugDisplayName(city) }
      );
    }
  }
  for (const [key, n] of roleCityJobs) {
    const [role, city] = key.split(' ');
    if (n < MIN_RESULTS || !titleRoleSet.has(role) || curatedRoles.has(role)) continue;
    add(
      { path: `/jobs/${role}-jobs-in-${city}`, kind: 'role-city', role, city },
      { role, location: slugDisplayName(city) }
    );
  }
  for (const role of titleRoles) {
    if (jobsFor(role) >= MIN_RESULTS * 3) experienceRoles.add(role);
  }
  for (const role of experienceRoles) {
    if (tooSmall.has(role)) continue;
    for (const years of EXPERIENCE_YEARS) {
      add(
        {
          path: `/jobs/${role}-jobs-for-${years}-years-experience`,
          kind: 'role-experience',
          role,
          years,
        },
        // "0 years" is a fresher's page: every job with a stated experience reaches 0+.
        { role, experienceMin: years, ...(years === 0 ? { experienceMax: 1 } : {}) }
      );
    }
  }
  const unique = [...new Map(candidates.map((c) => [c.landing.path, c])).values()];

  const everyJob = await countPublicJobsMatching({ surface: 'landingCounts' });
  const counts = await countAll(unique.map((candidate) => candidate.input));
  const landings: JobLanding[] = [];
  unique.forEach((candidate, i) => {
    const count = counts[i];
    // A count that couldn't be read keeps nothing out of the index, but lists nothing either.
    if (count !== null && landingWorthIndexing(count, everyJob)) {
      landings.push({ ...candidate.landing, count });
    }
  });
  landings.sort((a, b) => b.count - a.count || a.path.localeCompare(b.path));

  const catalogue: JobLandingCatalogue = {
    version: VERSION,
    builtAt: new Date().toISOString(),
    everyJob,
    landings,
  };
  const previous = await readCatalogue();
  await redis.set(KEY, JSON.stringify(catalogue));
  logger.info('Job landing catalogue built', {
    candidates: unique.length,
    listed: landings.length,
    smallRolesSkipped: tooSmall.size,
    ms: Date.now() - started,
  });
  await announceChanges(previous, catalogue);
  return catalogue;
}

/** New and dropped landing pages, to IndexNow (production only; pingIndexNow checks). */
async function announceChanges(
  previous: JobLandingCatalogue | null,
  next: JobLandingCatalogue
): Promise<void> {
  if (!previous) return;
  const before = new Set(previous.landings.map((l) => l.path));
  const after = new Set(next.landings.map((l) => l.path));
  const changed = [
    ...[...after].filter((p) => !before.has(p)),
    ...[...before].filter((p) => !after.has(p)),
  ];
  if (changed.length === 0) return;
  const base = (env.NEXT_PUBLIC_APP_URL || 'https://hireadda.in').replace(/\/$/, '');
  const urls = changed.slice(0, 10_000).map((p) => `${base}${p}`);
  await pingIndexNow(urls, { endpoints: [INDEXNOW_SHARED_ENDPOINT] }).catch((err: unknown) =>
    logger.warn('IndexNow ping for landing pages failed', {
      err: err instanceof Error ? err.message : err,
    })
  );
}

async function readCatalogue(): Promise<JobLandingCatalogue | null> {
  try {
    const raw = await redis.get(KEY);
    const parsed = raw ? (JSON.parse(raw) as JobLandingCatalogue) : null;
    return parsed?.version === VERSION && Array.isArray(parsed.landings) ? parsed : null;
  } catch {
    return null;
  }
}

let building: Promise<JobLandingCatalogue> | null = null;

/** One build at a time across the API's pods (Redis lock), and per process. */
async function rebuild(): Promise<JobLandingCatalogue | null> {
  if (building) return building;
  const locked = await redis.set(LOCK, '1', 'EX', LOCK_SECONDS, 'NX').catch(() => null);
  if (locked !== 'OK') return null;
  building = buildJobLandingCatalogue().finally(() => {
    building = null;
    void redis.del(LOCK).catch(() => 0);
  });
  return building;
}

/**
 * The catalogue in Redis, built in the background when missing or stale.
 * Never waits for a build, so no page render does: until the first one is
 * done it is empty, and the sitemap keeps its old role-by-city list meanwhile
 * (frontend sitemap.ts fetchCartesianComboItems).
 */
export async function getJobLandingCatalogue(): Promise<JobLandingCatalogue> {
  const current = await readCatalogue();
  if (!current || Date.now() - Date.parse(current.builtAt) > STALE_MS) {
    void rebuild().catch((err: unknown) =>
      logger.warn('Job landing catalogue build failed', {
        err: err instanceof Error ? err.message : err,
      })
    );
  }
  return (
    current ?? { version: VERSION, builtAt: new Date(0).toISOString(), everyJob: 0, landings: [] }
  );
}
