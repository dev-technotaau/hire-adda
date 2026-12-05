import { CuratedType } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { titlePattern } from './curated-filters';
import { landingWorthIndexing } from './landing-catalogue.service';

/**
 * The curated job pages a job is on (5 Dec 2026): the category, department,
 * qualification, job-type and collection pages whose saved filter it meets,
 * for its page's links ("IT Jobs", "Work From Home Jobs", "Fresher Jobs").
 * Job pages linked none of them until then.
 *
 * Read from the job itself, for the filter keys whose search is exact
 * (services/search.service.ts): a value fields (functional area, experience
 * level, education, job type, work mode, shift, company type, urgency,
 * gender), degrees, title words, walk-in, a verified company, a department by
 * its start, how long ago it was posted. A filter with a key it can't tell
 * (a salary floor, places, an industry by other words, a company's open jobs)
 * claims nothing: a link only ever leads to a page that lists the job. Only
 * pages worth indexing (landingWorthIndexing), as the sitemap lists them.
 */

/** What a job's facts say, for its curated pages */
export interface JobCuratedFacts {
  title: string;
  functionalArea?: string | null;
  experienceLevel?: string | null;
  educationRequired?: string | null;
  specificDegrees?: string[] | null;
  workMode?: string | null;
  /** Its job type (the jobs table's `type`) */
  type?: string | null;
  /** False when its source states no job type: no job-type page lists it */
  jobTypeKnown?: boolean | null;
  shiftType?: string | null;
  urgencyLevel?: string | null;
  genderPreference?: string | null;
  isWalkIn?: boolean | null;
  department?: string | null;
  industry?: string | null;
  /** When it was posted: at its source for an external job, else when it went live */
  postedAt?: Date | string | null;
  companyIsVerified?: boolean | null;
  companyType?: string | null;
}

/** A curated page a job is on */
export interface CuratedJobPage {
  slug: string;
  type: CuratedType;
  /** Its role as the landing catalogue names it ("it", "dept-finance"), when it has one */
  role: string | null;
  /** Its address: its own, or the page it credits (`canonical`) */
  path: string;
  label: string;
  /** The single fact it's about, when that's all its filter says: the job's fact links to it */
  about: 'functionalArea' | 'department' | null;
}

const JOB_PAGE_TYPES: readonly CuratedType[] = [
  CuratedType.JOB_CATEGORY,
  CuratedType.JOB_DEMAND,
  CuratedType.JOB_QUALIFICATION,
  CuratedType.JOB_DEPARTMENT,
  CuratedType.JOB_COLLECTION,
];

/** Yes, no, or can't tell from the job */
type Verdict = boolean | null;

const isList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length > 0 && value.every((v) => typeof v === 'string');

/** A whole title matches these words, as the search's title clause does */
function titleHas(words: string, title: string): Verdict {
  const pattern = titlePattern(words);
  if (!pattern) return null;
  return new RegExp(`^${pattern}$`, 'iu').test(title);
}

/** One key of a saved filter, for this job */
function keyVerdict(key: string, value: unknown, job: JobCuratedFacts, now: Date): Verdict {
  const oneOf = (field: string | null | undefined): Verdict =>
    isList(value) ? Boolean(field) && value.includes(field as string) : null;
  const equals = (field: string | null | undefined): Verdict =>
    typeof value === 'string' ? field === value : null;
  switch (key) {
    case 'functionalArea':
      return oneOf(job.functionalArea);
    case 'experienceLevel':
      return oneOf(job.experienceLevel);
    case 'educationRequired':
      return oneOf(job.educationRequired);
    case 'specificDegrees':
      return isList(value) ? (job.specificDegrees ?? []).some((d) => value.includes(d)) : null;
    case 'titles': {
      if (!isList(value)) return null;
      const each = value.map((words) => titleHas(words, job.title));
      return each.some((v) => v === null) ? null : each.some(Boolean);
    }
    case 'titlesNot': {
      if (!isList(value)) return null;
      const each = value.map((words) => titleHas(words, job.title));
      return each.some((v) => v === null) ? null : !each.some(Boolean);
    }
    case 'anyOf': {
      if (!Array.isArray(value) || value.length === 0) return null;
      let unknown = false;
      for (const group of value) {
        if (!group || typeof group !== 'object' || Object.keys(group).length === 0) return null;
        const verdict = groupVerdict(group as Record<string, unknown>, job, now);
        if (verdict === true) return true;
        if (verdict === null) unknown = true;
      }
      return unknown ? null : false;
    }
    case 'isVerified':
      return value === true ? job.companyIsVerified === true : null;
    case 'isWalkIn':
      return value === true ? job.isWalkIn === true : null;
    case 'workMode':
      return equals(job.workMode);
    case 'jobType':
      // A job whose source states no job type isn't counted as one (search.service)
      return typeof value === 'string' ? job.jobTypeKnown !== false && job.type === value : null;
    case 'shiftType':
      return equals(job.shiftType);
    case 'urgencyLevel':
      return equals(job.urgencyLevel);
    case 'genderPreference':
      return equals(job.genderPreference);
    case 'companyType':
      return equals(job.companyType);
    case 'department':
      // The search's own rule: the whole value, or its start (case as written)
      return typeof value === 'string' && value
        ? Boolean(job.department) && (job.department as string).startsWith(value)
        : null;
    case 'industry':
      // Whole values: the same words say yes; other words can't be told here
      return typeof value === 'string' && job.industry === value ? true : null;
    case 'postedWithinDays': {
      if (typeof value !== 'number' || !job.postedAt) return null;
      const posted = new Date(job.postedAt).getTime();
      if (Number.isNaN(posted)) return null;
      return now.getTime() - posted <= value * 86_400_000;
    }
    // Shape a page, choose none of its jobs
    case 'sortBy':
    case 'canonical':
      return true;
    default:
      // A salary floor, places, a company's open jobs, anything new: can't tell
      return null;
  }
}

/** Every key of a filter (or of an anyOf group) holds for the job */
function groupVerdict(filter: Record<string, unknown>, job: JobCuratedFacts, now: Date): Verdict {
  let unknown = false;
  for (const [key, value] of Object.entries(filter)) {
    const verdict = keyVerdict(key, value, job, now);
    if (verdict === false) return false;
    if (verdict === null) unknown = true;
  }
  return unknown ? null : true;
}

/** Whether a curated page's saved filter lists this job: yes, no, or can't tell */
export function presetListsJob(preset: unknown, job: JobCuratedFacts, now = new Date()): Verdict {
  if (!preset || typeof preset !== 'object' || Array.isArray(preset)) return null;
  const filter = preset as Record<string, unknown>;
  if (filter.noData === true) return false;
  const keys = Object.keys(filter).filter((key) => key !== 'sortBy' && key !== 'canonical');
  // A filter of nothing would list every job: not a page that says anything about one
  if (keys.length === 0) return null;
  return groupVerdict(filter, job, now);
}

/** A curated page's own address (the frontend's lib/curated-href.ts) */
export function curatedJobPath(type: CuratedType, slug: string): string | null {
  switch (type) {
    case CuratedType.JOB_CATEGORY:
      return `/jobs/category/${slug.replace(/-jobs$/, '')}`;
    case CuratedType.JOB_DEPARTMENT:
      return `/jobs/department/${slug.replace(/^dept-/, '').replace(/-jobs$/, '')}`;
    case CuratedType.JOB_QUALIFICATION:
      return `/jobs/qualification/${slug.replace(/-jobs$/, '')}`;
    case CuratedType.JOB_COLLECTION:
      return `/jobs/collection/${slug}`;
    case CuratedType.JOB_DEMAND:
      return `/jobs/${slug}`;
    default:
      return null;
  }
}

/** The role the landing catalogue gives a curated page (its pages in places), or null */
function catalogueRole(type: CuratedType, slug: string, credits: boolean): string | null {
  const role = slug.replace(/-jobs$/, '');
  if (type === CuratedType.JOB_CATEGORY || type === CuratedType.JOB_DEMAND) return role;
  if (type === CuratedType.JOB_QUALIFICATION || type === CuratedType.JOB_DEPARTMENT) {
    return credits ? null : role;
  }
  if (type === CuratedType.JOB_COLLECTION) {
    return slug.endsWith('-jobs') && !credits ? role : null;
  }
  return null;
}

/** The single fact a filter is about, when that's all it says */
function aboutOf(filter: Record<string, unknown>): CuratedJobPage['about'] {
  const keys = Object.keys(filter).filter((key) => key !== 'sortBy' && key !== 'canonical');
  if (keys.length !== 1) return null;
  return keys[0] === 'functionalArea' || keys[0] === 'department' ? keys[0] : null;
}

interface CuratedRow {
  slug: string;
  type: CuratedType;
  label: string;
  filterPreset: unknown;
}

/** The public curated job pages, read again every 5 minutes on each pod */
const ROWS_TTL_MS = 5 * 60 * 1000;
let rowsHeld: { at: number; rows: CuratedRow[] } | null = null;

async function curatedRows(): Promise<CuratedRow[]> {
  if (rowsHeld && Date.now() - rowsHeld.at < ROWS_TTL_MS) return rowsHeld.rows;
  const rows = await prisma.curatedListing.findMany({
    where: { isPublic: true, type: { in: [...JOB_PAGE_TYPES] } },
    select: { slug: true, type: true, label: true, filterPreset: true },
    orderBy: [{ type: 'asc' }, { displayOrder: 'asc' }, { label: 'asc' }],
  });
  rowsHeld = { at: Date.now(), rows };
  return rows;
}

/** How many jobs a page lists, kept 10 minutes on each pod (the sitemap's counts are as old) */
const COUNT_TTL_MS = 10 * 60 * 1000;
const countsHeld = new Map<string, { at: number; count: number | null }>();

async function heldCount(key: string, count: () => Promise<number>): Promise<number | null> {
  const held = countsHeld.get(key);
  if (held && Date.now() - held.at < COUNT_TTL_MS) return held.count;
  let value: number | null;
  try {
    value = await count();
  } catch {
    value = null;
  }
  countsHeld.set(key, { at: Date.now(), count: value });
  return value;
}

/** The most curated pages a job page names */
const MOST_PAGES = 8;

/**
 * The curated pages that list a job, worth indexing, by their address (a
 * department page that credits a category is that category's page).
 * `count` counts a page's jobs, `everyJob` every job (the landing counts):
 * a page that lists nearly every job is the main list under another name.
 */
export async function curatedPagesOfJob(
  job: JobCuratedFacts,
  counts: { count: (slug: string) => Promise<number>; everyJob: () => Promise<number> }
): Promise<CuratedJobPage[]> {
  let rows: CuratedRow[];
  try {
    rows = await curatedRows();
  } catch (err) {
    logger.debug('job curated pages: listings unread', err);
    return [];
  }
  const now = new Date();
  const found: CuratedJobPage[] = [];
  const paths = new Set<string>();
  for (const row of rows) {
    if (found.length >= MOST_PAGES) break;
    if (presetListsJob(row.filterPreset, job, now) !== true) continue;
    const filter = row.filterPreset as Record<string, unknown>;
    const canonical =
      typeof filter.canonical === 'string' && /^\/[a-z0-9/-]+$/.test(filter.canonical)
        ? filter.canonical
        : null;
    const path = canonical ?? curatedJobPath(row.type, row.slug);
    if (!path || paths.has(path)) continue;
    paths.add(path);
    found.push({
      slug: row.slug,
      type: row.type,
      role: catalogueRole(row.type, row.slug, canonical !== null),
      path,
      label: row.label,
      about: aboutOf(filter),
    });
  }
  if (found.length === 0) return [];
  // Only the ones search engines are told to index, as the sitemap lists them
  const everyJob = await heldCount('*', counts.everyJob);
  const sizes = await Promise.all(
    found.map((page) => heldCount(page.slug, () => counts.count(page.slug)))
  );
  return found.filter((_, i) => landingWorthIndexing(sizes[i], everyJob));
}

/** For tests: forget what's held */
export function forgetCuratedPagesHeld(): void {
  rowsHeld = null;
  countsHeld.clear();
}
