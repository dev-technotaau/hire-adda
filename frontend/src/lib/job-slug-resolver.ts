/**
 * Frontend mirror of `backend/src/lib/slugs.ts` `parseJobSearchSlug`.
 *
 * Used by `/jobs/[...slug]/page.tsx` to dispatch incoming SEO-friendly
 * URL paths to the right rendering branch:
 *   - Job detail page (slug ends in 8-char shortid).
 *   - Curated preset (work-from-home, remote-jobs, fresher-jobs, etc.).
 *   - Role + city alias ({role}-jobs-in-{city}, top-X-jobs, etc.).
 *   - Role + experience aliases.
 *   - Two-segment prefixes (category/, department/, qualification/, collection/, in/).
 *   - Bare role fallback.
 */

/**
 * A place in an address ("pune", "pune-district", "maharashtra") is a city or
 * town, a district or a state. `city` holds the address word whatever it is.
 */
export type JobSearchSlugMatch =
  | { kind: 'detail'; shortId: string; fullSlug: string }
  | {
      kind: 'role-city';
      role: string;
      city: string;
      modifier?: 'top' | 'best' | 'hiring';
    }
  | { kind: 'role-experience'; role: string; experienceYears: number; city?: string }
  | { kind: 'experience'; experienceYears: number; city?: string }
  | { kind: 'role'; role: string }
  | { kind: 'category'; category: string }
  | { kind: 'department'; department: string }
  | { kind: 'qualification'; qualification: string }
  | { kind: 'collection'; collection: string }
  | { kind: 'city'; city: string; state?: string }
  | { kind: 'district'; city: string }
  | { kind: 'state'; city: string }
  | { kind: 'curated'; preset: string }
  | { kind: 'unknown'; raw: string };

const CURATED_PRESETS = new Set([
  'work-from-home',
  'remote',
  'fresher',
  'part-time',
  'full-time',
  'walk-in',
  'women',
  'night-shift',
  'mnc',
  'startup',
  'internship',
  'contract',
  'freelance',
  'fresher-jobs',
  'mnc-jobs',
  'remote-jobs',
  'women-jobs',
]);

/** Short addresses of pages whose curated listing has a longer name. */
const CURATED_ALIASES: Record<string, string> = {
  remote: 'remote-jobs',
  fresher: 'fresher-jobs',
  women: 'women-jobs',
  mnc: 'mnc-jobs',
  startup: 'startup-jobs',
};

const SHORTID_SUFFIX = /-([a-z0-9]{8})$/;
// An 8-letter city ("sales-jobs-in-gurugram") reads like a job's short id, but a job's
// address has its id after the title's own words; so does a district's page ("-district").
const ENDS_IN_CITY =
  /(?:-(?:jobs|vacancies|careers|openings|recruitment|experience)-in-|^hiring-.+-in-|-recruitment-)[a-z]{8}$|-district$/;
// Canonical: {role}-jobs-in-{city}.
// Aliases:   top-/best-/hiring- modifier prefix · vacancies/careers/openings/recruitment synonyms.
const ROLE_CITY_REGEX =
  /^(?:(top|best|hiring)-)?(.+?)-(?:jobs|vacancies|careers|openings|recruitment)-in-(.+)$/;
// "hiring-{role}-in-{city}" — no "jobs" word, just verb + role + "in" + city.
//   e.g. "hiring-frontend-developer-in-delhi"
const HIRING_PREFIX_REGEX = /^hiring-(.+?)-in-(.+)$/;
// "{role}-recruitment-{city}" — no "in" separator.
//   e.g. "marketing-manager-recruitment-bangalore"
const RECRUITMENT_NOIN_REGEX = /^(.+?)-recruitment-([a-z0-9-]+?)$/;
const ROLE_EXP_REGEX = /^(.+?)-jobs-for-(\d+)(?:-?\+)?(?:-?years?)?-?(?:experience)?$/;
// "{role}-jobs-for-{n}-years-experience-in-{place}" and "jobs-for-{n}-years-experience[-in-{place}]".
const ROLE_EXP_PLACE_REGEX = /^(.+?)-jobs-for-(\d+)-years?-experience-in-(.+)$/;
const EXP_REGEX = /^jobs-for-(\d+)-years?-experience(?:-in-(.+))?$/;
const CITY_PREFIX = /^in-([a-z0-9-]+)$/;

/**
 * States and union territories by their address word. Delhi and Chandigarh
 * are cities as much as territories: their pages are the cities'.
 * Mirror of backend ingest/geo/india-places.ts (INDIA_STATES).
 */
const STATE_SLUGS = new Set([
  'andaman-and-nicobar-islands',
  'andhra-pradesh',
  'arunachal-pradesh',
  'assam',
  'bihar',
  'chhattisgarh',
  'dadra-and-nagar-haveli-and-daman-and-diu',
  'goa',
  'gujarat',
  'haryana',
  'himachal-pradesh',
  'jammu-and-kashmir',
  'jharkhand',
  'karnataka',
  'kerala',
  'ladakh',
  'lakshadweep',
  'madhya-pradesh',
  'maharashtra',
  'manipur',
  'meghalaya',
  'mizoram',
  'nagaland',
  'odisha',
  'puducherry',
  'punjab',
  'rajasthan',
  'sikkim',
  'tamil-nadu',
  'telangana',
  'tripura',
  'uttar-pradesh',
  'uttarakhand',
  'west-bengal',
]);

export type PlaceLevel = 'city' | 'district' | 'state';

/** What a place's address word is: "pune-district" a district, "maharashtra" a state. */
export function placeLevel(slug: string): PlaceLevel {
  const word = slug.toLowerCase();
  if (word.endsWith('-district')) return 'district';
  return STATE_SLUGS.has(word) ? 'state' : 'city';
}

/** A place as its pages name it, and search for it: "Pune", "Pune District", "Maharashtra". */
export function placeName(slug: string): string {
  return displayName(slug);
}

/** India is every job: its pages are the pages without a place. */
export const isIndia = (slug: string | undefined): boolean => slug?.toLowerCase() === 'india';

/** A place-less page an "...in India" address stands for, or null for any other address. */
export function indiaRedirect(match: JobSearchSlugMatch): string | null {
  switch (match.kind) {
    case 'city':
      return isIndia(match.city) && !match.state ? '/jobs' : null;
    case 'role-city':
      return isIndia(match.city) ? `/jobs/${match.role.replace(/-jobs$/, '')}-jobs` : null;
    case 'role-experience':
      return isIndia(match.city)
        ? `/jobs/${match.role}-jobs-for-${match.experienceYears}-years-experience`
        : null;
    case 'experience':
      return isIndia(match.city)
        ? `/jobs/jobs-for-${match.experienceYears}-years-experience`
        : null;
    default:
      return null;
  }
}

/** A city's page by its level: an "in/{x}" page whose word is a state or a district is that. */
function placePage(city: string, state?: string): JobSearchSlugMatch {
  if (state) return { kind: 'city', city, state };
  const level = placeLevel(city);
  return level === 'city' ? { kind: 'city', city } : { kind: level, city };
}

export function parseJobSearchSlug(segments: string[]): JobSearchSlugMatch {
  if (segments.length === 0) return { kind: 'unknown', raw: '' };

  const first = segments[0].toLowerCase();
  const joined = segments.join('/').toLowerCase();

  // 1. Single-segment job-detail (slug ends in 8-char shortid).
  if (segments.length === 1 && !ENDS_IN_CITY.test(first)) {
    const m = SHORTID_SUFFIX.exec(first);
    if (m) return { kind: 'detail', shortId: m[1], fullSlug: first };
  }

  // 2. Curated single-segment presets.
  if (segments.length === 1 && CURATED_PRESETS.has(first)) {
    return { kind: 'curated', preset: first };
  }

  // 3. Two-level prefixes.
  if (segments.length >= 2) {
    const [prefix, ...rest] = segments;
    const p = prefix.toLowerCase();
    switch (p) {
      case 'category':
        return { kind: 'category', category: rest[0] };
      case 'department':
        return { kind: 'department', department: rest[0] };
      case 'qualification':
        return { kind: 'qualification', qualification: rest[0] };
      case 'collection':
        return { kind: 'collection', collection: rest[0] };
      case 'in':
        return placePage(rest[0], rest[1]);
      default:
      // Fall through to the single-segment regex matchers via `joined`.
    }
  }

  // 4. Single-segment regex matchers (role-city aliases, role-experience).
  if (segments.length === 1) {
    const rc = ROLE_CITY_REGEX.exec(first);
    if (rc) {
      const [, modifier, role, city] = rc;
      return {
        kind: 'role-city',
        role,
        city,
        ...(modifier ? { modifier: modifier as 'top' | 'best' | 'hiring' } : {}),
      };
    }
    // Experience, alone or with a role and a place: before the aliases below,
    // which a role with "recruitment" in it would otherwise read as one.
    const ex = EXP_REGEX.exec(first);
    if (ex) {
      return {
        kind: 'experience',
        experienceYears: Number(ex[1]),
        ...(ex[2] ? { city: ex[2] } : {}),
      };
    }
    const rp = ROLE_EXP_PLACE_REGEX.exec(first);
    if (rp) {
      return { kind: 'role-experience', role: rp[1], experienceYears: Number(rp[2]), city: rp[3] };
    }
    const re = ROLE_EXP_REGEX.exec(first);
    if (re) {
      return { kind: 'role-experience', role: re[1], experienceYears: Number(re[2]) };
    }
    // "hiring-{role}-in-{city}" alias — try BEFORE the bare-role fallback.
    const hp = HIRING_PREFIX_REGEX.exec(first);
    if (hp) {
      return {
        kind: 'role-city',
        role: hp[1],
        city: hp[2],
        modifier: 'hiring',
      };
    }
    // "{role}-recruitment-{city}" alias — only match if it doesn't already
    // match the more-specific ROLE_CITY_REGEX (which requires "-in-").
    const rn = RECRUITMENT_NOIN_REGEX.exec(first);
    if (rn) {
      return { kind: 'role-city', role: rn[1], city: rn[2] };
    }
    const cm = CITY_PREFIX.exec(first);
    if (cm) {
      return placePage(cm[1]);
    }
    return { kind: 'role', role: first };
  }

  return { kind: 'unknown', raw: joined };
}

/** Words a plain capital would get wrong: "IT", not "It". */
const WORD_FORMS: Record<string, string> = {
  ai: 'AI',
  aws: 'AWS',
  bba: 'BBA',
  bca: 'BCA',
  bcom: 'B.Com',
  bpo: 'BPO',
  bsc: 'B.Sc',
  btech: 'B.Tech',
  ca: 'CA',
  crm: 'CRM',
  cs: 'CS',
  erp: 'ERP',
  hr: 'HR',
  it: 'IT',
  iti: 'ITI',
  mba: 'MBA',
  mca: 'MCA',
  mcom: 'M.Com',
  ml: 'ML',
  mnc: 'MNC',
  msc: 'M.Sc',
  mtech: 'M.Tech',
  ncr: 'NCR',
  ngo: 'NGO',
  ntr: 'NTR',
  qa: 'QA',
  sap: 'SAP',
  seo: 'SEO',
  sql: 'SQL',
  ui: 'UI',
  ux: 'UX',
};
const SMALL_WORDS = new Set(['and', 'for', 'in', 'of', 'the']);

/** A slug as people write it: "it" is IT, "delhi-ncr" is Delhi NCR, "sales-and-marketing" keeps its "and". */
export function displayName(slug: string): string {
  return slug
    .split('-')
    .filter(Boolean)
    .map((word, i) => {
      const lower = word.toLowerCase();
      if (WORD_FORMS[lower]) return WORD_FORMS[lower];
      if (i > 0 && SMALL_WORDS.has(lower)) return lower;
      return lower[0].toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

/** A role without the "-jobs" its address may end in: "/jobs/hotel-jobs" is about hotel jobs. */
const roleBase = (role: string) => role.replace(/-jobs$/, '');

/**
 * A role as its pages name it. A department's reads "dept-finance" in the
 * address, as its curated page's slug does, and "Finance Department" on the
 * page: never "Dept Finance", and never the same title as the finance category.
 */
export function roleLabel(role: string): string {
  const base = roleBase(role);
  const department = /^dept-(.+)$/.exec(base);
  return department ? `${displayName(department[1])} Department` : displayName(base);
}

/**
 * The curated listing whose saved filter a page shows, by its slug in the
 * database. Null for pages that don't have one of their own.
 */
export function curatedSlugFromMatch(match: JobSearchSlugMatch): string | null {
  switch (match.kind) {
    case 'category':
      return `${match.category.toLowerCase()}-jobs`;
    case 'department':
      return `dept-${match.department.toLowerCase()}-jobs`;
    case 'qualification':
      return `${match.qualification.toLowerCase()}-jobs`;
    case 'collection':
      return match.collection.toLowerCase();
    case 'curated':
      return CURATED_ALIASES[match.preset] ?? match.preset;
    case 'city':
    case 'state':
      return `jobs-in-${match.city.toLowerCase()}`;
    default:
      return null;
  }
}

/** The listings a page might be, best first: a bare role may also be a curated page's name. */
export function curatedSlugCandidates(match: JobSearchSlugMatch): string[] {
  if (match.kind === 'role') {
    const role = roleBase(match.role);
    return [`${role}-jobs`, role];
  }
  const slug = curatedSlugFromMatch(match);
  return slug ? [slug] : [];
}

/**
 * What a landing page asks the search API for. A curated page sends its slug
 * and the API applies its saved filter, so the page, its count and every card
 * linking to it agree; none of this goes in the search box, which stays the
 * visitor's own. A role goes by its curated page when it has one, else by job
 * title (never free text over descriptions).
 */
export function presetFromSlug(match: JobSearchSlugMatch): Record<string, string> {
  const experience = (years: number): Record<string, string> => ({
    experienceMin: String(years),
    // "0 years" is a fresher's page: every job with a stated experience reaches 0+.
    ...(years === 0 ? { experienceMax: '1' } : {}),
  });
  // A district or a state searches every place in it (the API reads the name).
  const at = (city?: string): Record<string, string> => (city ? { location: placeName(city) } : {});
  switch (match.kind) {
    case 'role':
      return { role: roleBase(match.role) };
    case 'city':
    case 'district':
    case 'state':
      return at(match.city);
    case 'role-city':
      return { role: roleBase(match.role), ...at(match.city) };
    case 'role-experience':
      return {
        role: roleBase(match.role),
        ...experience(match.experienceYears),
        ...at(match.city),
      };
    case 'experience':
      return { ...experience(match.experienceYears), ...at(match.city) };
    case 'category':
    case 'department':
    case 'qualification':
    case 'collection':
    case 'curated':
      return { curated: curatedSlugFromMatch(match) as string };
    default:
      return {};
  }
}

/**
 * Compose a human-readable H1 from a parsed slug — used by listing pages
 * with no editorial heroH1 in a CuratedListing row.
 */
export function defaultHeroFromSlug(match: JobSearchSlugMatch): {
  h1: string;
  subtitle: string;
} {
  switch (match.kind) {
    case 'role':
      return {
        h1: `${roleLabel(match.role)} Jobs`,
        subtitle: 'Latest openings on Hire Adda',
      };
    case 'city':
    case 'district':
    case 'state':
      return {
        h1: `Jobs in ${placeName(match.city)}`,
        subtitle: 'Latest openings, updated daily',
      };
    case 'role-city':
      return {
        h1: `${match.modifier ? displayName(match.modifier) + ' ' : ''}${roleLabel(match.role)} Jobs in ${placeName(match.city)}`,
        subtitle: 'Latest openings, updated daily',
      };
    case 'role-experience': {
      const where = match.city ? ` in ${placeName(match.city)}` : '';
      return {
        h1:
          match.experienceYears === 0
            ? `${roleLabel(match.role)} Jobs for Freshers${where}`
            : `${roleLabel(match.role)} Jobs for ${match.experienceYears}+ Years Experience${where}`,
        subtitle: 'Senior, mid, junior — find your next role',
      };
    }
    case 'experience': {
      const where = match.city ? ` in ${placeName(match.city)}` : '';
      return {
        h1:
          match.experienceYears === 0
            ? `Jobs for Freshers${where}`
            : `Jobs for ${match.experienceYears}+ Years Experience${where}`,
        subtitle: 'Openings that match your experience, updated daily',
      };
    }
    case 'category':
      return {
        h1: `${displayName(roleBase(match.category))} Jobs`,
        subtitle: 'Browse latest openings',
      };
    case 'department':
      return {
        h1: `${displayName(match.department)} Jobs`,
        subtitle: 'Department-specific openings',
      };
    case 'qualification':
      return {
        h1: `${displayName(match.qualification)} Jobs`,
        subtitle: 'Qualification-matched openings',
      };
    case 'collection':
      return { h1: displayName(match.collection), subtitle: 'Latest openings on Hire Adda' };
    case 'curated':
      return { h1: displayName(match.preset), subtitle: 'Latest openings on Hire Adda' };
    default:
      return { h1: 'Find Jobs', subtitle: 'Browse the latest openings' };
  }
}
