import type { CuratedType } from '@prisma/client';
import {
  CompanyType,
  EducationLevel,
  ExperienceLevel,
  FunctionalArea,
  GenderPreference,
  JobType,
  ShiftType,
  SpecificDegree,
  UrgencyLevel,
  WorkMode,
} from '@prisma/client';

/**
 * What a curated page shows: the vocabulary of CuratedListing.filterPreset
 * ═══════════════════════════════════════════════════════════════════════
 *
 * One saved filter drives a page, the count on any card that links to it, and
 * whether it is in the sitemap. A key or value this file can't read shows
 * nothing rather than everything: an empty page tells the truth, a page of
 * every job under the heading "Urgent Hiring" doesn't. `noData: true` says so
 * on purpose, for a page nothing can match yet (no field holds the fact).
 *
 * Jobs (JOB_* rows):
 *   functionalArea, experienceLevel, educationRequired, specificDegrees: string[]
 *   titles: string[]      a job title contains any of these, as whole words
 *   anyOf: [{...}]        any one of these groups of the four keys above and titles
 *   titlesNot: string[]   and its title contains none of these
 *   isVerified: true      posted by a verified company
 *   workMode, jobType, shiftType, genderPreference, urgencyLevel, companyType: an enum value
 *   isWalkIn: true; salaryMin: number; location, cities, department, industry: text
 *   postedWithinDays: number; companyOpenJobsAtLeast: number
 *   sortBy: 'date' | 'salary'; canonical: '/path'  (the page search engines should credit)
 *
 * Companies (COMPANY_* rows):
 *   companyType, isVerified, hasOpenJobs, minOpenJobs, postedWithinDays, featured, canonical
 *   industries, names, jobAreas: string[]  (any of: a word in its stated industry or its
 *     name, or most of its jobs in these areas)
 */

type Clause = Record<string, unknown>;

const WORK_MODES = new Set<string>(Object.values(WorkMode));
const JOB_TYPES = new Set<string>(Object.values(JobType));
const SHIFT_TYPES = new Set<string>(Object.values(ShiftType));
const GENDERS = new Set<string>(Object.values(GenderPreference));
const URGENCIES = new Set<string>(Object.values(UrgencyLevel));
const COMPANY_TYPES = new Set<string>(Object.values(CompanyType));
const AREAS = new Set<string>(Object.values(FunctionalArea));

const isList = (value: unknown, allowed?: ReadonlySet<string>): value is string[] =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every((v) => typeof v === 'string' && v.trim() !== '' && (!allowed || allowed.has(v)));

const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '';

const isCount = (value: unknown, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= max;

const isPath = (value: unknown): value is string =>
  typeof value === 'string' && /^\/[a-z0-9/-]+$/.test(value);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// ── Job titles ───────────────────────────────────────────────────────────

const NOT_WORD = '[^a-zA-Z0-9]';
/** One character between two words: "front-desk" is one phrase, "Delivery - Associate" two. */
const BETWEEN_WORDS = '[ &/_\\-]';
const MAX_TITLE_WORDS = 6;
const MAX_TITLE_WORD_LENGTH = 30;

/**
 * A job title contains these words, together and in this order. On the title's
 * exact text, not its analysed field: that one stems ("internal" and
 * "international" both become "intern") and expands synonyms. The words are
 * letters and digits only, so nothing a visitor types can shape the pattern,
 * and they are capped so it can't grow too large for OpenSearch to compile.
 */
export function titleClause(text: string): Clause | null {
  const value = titlePattern(text);
  return value
    ? { regexp: { 'title.keyword': { value, case_insensitive: true, flags: 'NONE' } } }
    : null;
}

/**
 * The pattern a whole job title matches for these words (titleClause), or
 * null when they have none. Letters and digits only, so it reads the same as
 * a JavaScript pattern (5 Dec 2026: a job's page checks its title with it).
 */
export function titlePattern(text: string): string | null {
  const words = text
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, MAX_TITLE_WORDS)
    .map((word) => word.slice(0, MAX_TITLE_WORD_LENGTH));
  if (words.length === 0) return null;
  return `(.*${NOT_WORD})?${words.join(BETWEEN_WORDS)}s?(${NOT_WORD}.*)?`;
}

function titlesClause(value: unknown): Clause | null {
  if (!isList(value)) return null;
  const should = value.map(titleClause);
  if (should.some((clause) => clause === null)) return null;
  return { bool: { should, minimum_should_match: 1 } };
}

// ── Jobs ─────────────────────────────────────────────────────────────────

const termsOf =
  (field: string, allowed: ReadonlySet<string>) =>
  (value: unknown): Clause | null =>
    isList(value, allowed) ? { terms: { [field]: value } } : null;

/** The keys that can stand alone or sit in an `anyOf` group. */
const CLAUSE_KEYS: Record<string, (value: unknown) => Clause | null> = {
  functionalArea: termsOf('functionalArea', AREAS),
  experienceLevel: termsOf('experienceLevel', new Set(Object.values(ExperienceLevel))),
  educationRequired: termsOf('educationRequired', new Set(Object.values(EducationLevel))),
  specificDegrees: termsOf('specificDegrees', new Set(Object.values(SpecificDegree))),
  titles: titlesClause,
};

function anyOfClause(value: unknown): Clause | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const should: Clause[] = [];
  for (const group of value) {
    if (!isRecord(group) || Object.keys(group).length === 0) return null;
    const filter: Clause[] = [];
    for (const [key, inner] of Object.entries(group)) {
      const clause = CLAUSE_KEYS[key]?.(inner) ?? null;
      if (!clause) return null;
      filter.push(clause);
    }
    should.push({ bool: { filter } });
  }
  return { bool: { should, minimum_should_match: 1 } };
}

/** A curated job page's search: parameters a visitor's own choice can replace, and fixed clauses. */
export interface JobPresetSearch {
  params: {
    workMode?: string;
    jobType?: string;
    shiftType?: string;
    companyType?: string;
    salaryMin?: number;
    location?: string;
    cities?: string;
    department?: string;
    industry?: string;
    postedAfter?: string;
    sortBy?: 'date' | 'salary';
  };
  /** Search filters that have no public parameter of their own */
  filters: Record<string, unknown>;
  clauses: Clause[];
  mustNot: Clause[];
  /** Only companies with at least this many open jobs (resolved to their ids) */
  companyOpenJobsAtLeast?: number;
}

/** Keys that shape a page but don't choose its jobs: alone they would list every job. */
const NOT_A_FILTER = new Set(['canonical', 'sortBy']);

/**
 * The search a job preset stands for, or null when it matches nothing: it is
 * empty, says `noData`, or holds a key or value this file can't read.
 */
export function jobSearchFromPreset(preset: unknown, now = new Date()): JobPresetSearch | null {
  if (!isRecord(preset)) return null;
  const keys = Object.keys(preset);
  if (preset.noData === true || keys.every((key) => NOT_A_FILTER.has(key))) return null;

  const out: JobPresetSearch = { params: {}, filters: {}, clauses: [], mustNot: [] };
  for (const [key, value] of Object.entries(preset)) {
    const clauseOf = CLAUSE_KEYS[key];
    if (clauseOf) {
      const clause = clauseOf(value);
      if (!clause) return null;
      out.clauses.push(clause);
      continue;
    }
    switch (key) {
      case 'anyOf': {
        const clause = anyOfClause(value);
        if (!clause) return null;
        out.clauses.push(clause);
        break;
      }
      case 'titlesNot': {
        const clause = titlesClause(value);
        if (!clause) return null;
        out.mustNot.push(clause);
        break;
      }
      case 'isVerified':
        if (value !== true) return null;
        out.clauses.push({ term: { companyIsVerified: true } });
        break;
      case 'isWalkIn':
        if (value !== true) return null;
        out.filters.isWalkIn = true;
        break;
      case 'genderPreference':
        if (typeof value !== 'string' || !GENDERS.has(value)) return null;
        out.filters.genderPreference = value;
        break;
      case 'urgencyLevel':
        if (typeof value !== 'string' || !URGENCIES.has(value)) return null;
        out.filters.urgencyLevel = value;
        break;
      case 'companyType':
        if (typeof value !== 'string' || !COMPANY_TYPES.has(value)) return null;
        out.params.companyType = value;
        break;
      case 'workMode':
        if (typeof value !== 'string' || !WORK_MODES.has(value)) return null;
        out.params.workMode = value;
        break;
      case 'jobType':
        if (typeof value !== 'string' || !JOB_TYPES.has(value)) return null;
        out.params.jobType = value;
        break;
      case 'shiftType':
        if (typeof value !== 'string' || !SHIFT_TYPES.has(value)) return null;
        out.params.shiftType = value;
        break;
      case 'salaryMin':
        if (!isCount(value, 1_000_000_000)) return null;
        out.params.salaryMin = value;
        break;
      case 'location':
      case 'cities':
      case 'department':
      case 'industry':
        if (!isText(value)) return null;
        out.params[key] = value;
        break;
      case 'postedWithinDays': {
        if (!isCount(value, 365)) return null;
        // To the hour, so the search's cache key holds for an hour, not a millisecond.
        const since = new Date(now.getTime() - value * 86_400_000);
        since.setUTCMinutes(0, 0, 0);
        out.params.postedAfter = since.toISOString();
        break;
      }
      case 'companyOpenJobsAtLeast':
        if (!isCount(value, 100_000)) return null;
        out.companyOpenJobsAtLeast = value;
        break;
      case 'sortBy':
        if (value !== 'date' && value !== 'salary') return null;
        out.params.sortBy = value;
        break;
      case 'canonical':
        if (!isPath(value)) return null;
        break;
      default:
        return null;
    }
  }
  return out;
}

// ── Companies ────────────────────────────────────────────────────────────

export interface CompanyPreset {
  companyType?: string;
  industries?: string[];
  names?: string[];
  jobAreas?: string[];
  isVerified?: true;
  hasOpenJobs?: true;
  minOpenJobs?: number;
  postedWithinDays?: number;
  featured?: true;
}

/**
 * The company match a preset stands for, or null when it matches nothing, on
 * the same rule as `jobSearchFromPreset`.
 */
export function companyPresetFrom(preset: unknown): CompanyPreset | null {
  if (!isRecord(preset)) return null;
  const keys = Object.keys(preset);
  if (preset.noData === true || keys.every((key) => NOT_A_FILTER.has(key))) return null;

  const out: CompanyPreset = {};
  for (const [key, value] of Object.entries(preset)) {
    switch (key) {
      case 'companyType':
        if (typeof value !== 'string' || !COMPANY_TYPES.has(value)) return null;
        out.companyType = value;
        break;
      case 'industries':
        if (!isList(value)) return null;
        out.industries = value.map((v) => v.toLowerCase());
        break;
      case 'names':
        if (!isList(value)) return null;
        out.names = value.map((v) => v.toLowerCase());
        break;
      case 'jobAreas':
        if (!isList(value, AREAS)) return null;
        out.jobAreas = value;
        break;
      case 'isVerified':
      case 'hasOpenJobs':
      case 'featured':
        if (value !== true) return null;
        out[key] = true;
        break;
      case 'minOpenJobs':
        if (!isCount(value, 100_000)) return null;
        out.minOpenJobs = value;
        break;
      case 'postedWithinDays':
        if (!isCount(value, 365)) return null;
        out.postedWithinDays = value;
        break;
      case 'canonical':
        if (!isPath(value)) return null;
        break;
      default:
        return null;
    }
  }
  return out;
}

// ── Saving a preset ──────────────────────────────────────────────────────

export const isCompanyListing = (type: CuratedType | string): boolean =>
  String(type).startsWith('COMPANY_');

/** What is wrong with a preset being saved, or null: a mistake shows up here, not as an empty page. */
export function curatedPresetProblem(type: CuratedType | string, preset: unknown): string | null {
  if (isRecord(preset) && preset.noData === true) return null;
  const company = isCompanyListing(type);
  const readable = company ? companyPresetFrom(preset) : jobSearchFromPreset(preset);
  if (readable) return null;
  return company
    ? 'This filter would match no companies. Use companyType, industries, names, jobAreas, isVerified, hasOpenJobs, minOpenJobs, postedWithinDays or featured with valid values, or noData: true when nothing can match yet.'
    : 'This filter would match no jobs. Use functionalArea, titles, anyOf, titlesNot, experienceLevel, educationRequired, specificDegrees, workMode, jobType, shiftType, isWalkIn, genderPreference, urgencyLevel, companyType, isVerified, salaryMin, location, cities, department, industry, postedWithinDays or companyOpenJobsAtLeast with valid values, or noData: true when nothing can match yet.';
}
