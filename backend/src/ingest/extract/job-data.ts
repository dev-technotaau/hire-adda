import { getDomain } from 'tldts';
import { ROLE_WORDS, collapse, roleLike } from './job-page-text';

export { ROLE_WORDS };

/**
 * Jobs in the data a careers site loads itself (19 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Many careers pages build their list of jobs in the browser from data the
 * site serves: its own JSON (Berger Paints' `/api/career`), a WordPress or
 * Drupal content type (`/wp-json/wp/v2/jobs`, `/jsonapi/node/vacancy`), or
 * JSON written into the page (`__NEXT_DATA__`, `window.__INITIAL_STATE__`).
 * Whatever its shape, a job there is an object with a title that reads as a
 * role and the fields a job has (a place, experience, a closing date…); a list
 * of them is the site's list of jobs. Each is turned into a JobPosting-shaped
 * object, so the reader's field map reads it like markup.
 */

type Json = Record<string, unknown>;

/** A key as compared: lower case, letters and digits only ("JOB_POSTING_DATE" → "jobpostingdate") */
const norm = (key: string) => key.toLowerCase().replace(/[^a-z0-9]/g, '');

const TITLE_KEYS = [
  'title',
  'jobtitle',
  'requisitiontitle',
  'postingtitle',
  'positiontitle',
  'positionname',
  'jobopeningname',
  'vacancytitle',
  'vacancyname',
  'openingtitle',
  'jobname',
  'rolename',
  'jobrole',
  'designation',
  'position',
  'role',
  'name',
];
const DESCRIPTION_KEYS = [
  'description',
  'jobdescription',
  'descriptionhtml',
  'jd',
  'jobdetails',
  'details',
  'content',
  'body',
  'summary',
  'jobsummary',
  'overview',
  'excerpt',
];
const LOCATION_KEYS = [
  'location',
  'locations',
  'joblocation',
  'joblocations',
  'primarypostinglocation',
  'jobpostinglocation',
  'worklocation',
  'placeofposting',
  'city',
  'cities',
  'office',
  'officelocation',
  'branch',
];
const ID_KEYS = [
  'jobid',
  'requisitionid',
  'reqid',
  'jobidentification',
  'jobcode',
  'jobnumber',
  'referencenumber',
  'postingid',
  'openingid',
  'id',
  'uuid',
  'slug',
];
const URL_KEYS = [
  'url',
  'joburl',
  'applyurl',
  'applylink',
  'link',
  'permalink',
  'href',
  'detailurl',
  'jobpageurl',
  'canonicalurl',
];
const DATE_KEYS = [
  'dateposted',
  'posteddate',
  'postedon',
  'postingdate',
  'jobpostingdate',
  'publisheddate',
  'publishdate',
  'publishedon',
  'publishedat',
  'dateopened',
  'opendate',
  'createdat',
  'createdon',
  'created',
  'date',
  'approveddate',
];
const CLOSING_KEYS = [
  'validthrough',
  'closingdate',
  'lastdate',
  'applybefore',
  'deadline',
  'enddate',
  'expirydate',
];
const TYPE_KEYS = [
  'employmenttype',
  'jobtype',
  'worktype',
  'contracttype',
  'jobschedule',
  'schedule',
];
const EXPERIENCE_KEYS = [
  'experience',
  'experiencerequired',
  'workexperience',
  'yearsofexperience',
  'minexperience',
  'experiencelevel',
];
const DEPARTMENT_KEYS = [
  'department',
  'function',
  'jobcategory',
  'category',
  'team',
  'division',
  'businessunit',
];
/** Fields only a job has: one of them, with a role-like title, makes an object a job */
const JOB_ONLY_KEYS = [
  ...LOCATION_KEYS,
  ...EXPERIENCE_KEYS,
  ...CLOSING_KEYS,
  ...TYPE_KEYS,
  'salary',
  'ctc',
  'compensation',
  'salaryrange',
  'vacancies',
  'openings',
  'noofopenings',
  'noofpositions',
  'numberofpositions',
  'qualification',
  'qualifications',
  'education',
  'skills',
  'requisitionid',
  'jobid',
  'jobcode',
  'recruitingtype',
];
/** Where a list of jobs is kept, by its key or its address */
const JOB_CONTEXT = /job|career|opening|vacanc|position|requisition|posting|recruit|hiring/i;
const MAX_ITEMS = 5_000;

/** A key of `obj` among `keys` (by their normal form), in the order `keys` gives */
function keyOf(obj: Json, keys: string[]): string | undefined {
  const byNorm = new Map<string, string>();
  for (const k of Object.keys(obj)) {
    const n = norm(k);
    if (!byNorm.has(n)) byNorm.set(n, k);
  }
  for (const k of keys) {
    const found = byNorm.get(k);
    if (found !== undefined && !empty(obj[found])) return found;
  }
  return undefined;
}

function empty(v: unknown): boolean {
  return (
    v === undefined ||
    v === null ||
    v === '' ||
    (Array.isArray(v) && v.length === 0) ||
    (typeof v === 'object' && !Array.isArray(v) && Object.keys(v as Json).length === 0)
  );
}

/** A value as text: strings, numbers, a CMS's rendered field, a list joined */
export function textOf(v: unknown, depth = 0): string | undefined {
  if (depth > 4 || v === null || v === undefined) return undefined;
  if (typeof v === 'string') return v.trim() || undefined;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (Array.isArray(v)) {
    const parts = v.map((x) => textOf(x, depth + 1)).filter((x): x is string => Boolean(x));
    return parts.length ? [...new Set(parts)].join('; ') : undefined;
  }
  if (typeof v === 'object') {
    const o = v as Json;
    for (const k of [
      'rendered',
      'processed',
      'value',
      'text',
      'name',
      'label',
      'title',
      'city',
      'raw',
    ]) {
      const t = textOf(o[k], depth + 1);
      if (t) return t;
    }
  }
  return undefined;
}

function field(obj: Json, keys: string[]): string | undefined {
  const k = keyOf(obj, keys);
  return k === undefined ? undefined : textOf(obj[k]);
}

/** A title as published: its markup and entities gone, its space collapsed */
function plainTitle(raw: string): string {
  return collapse(
    raw
      .replace(/<[^>]+>/g, ' ')
      .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
      .replace(/&amp;/g, '&')
      .replace(/&nbsp;/g, ' ')
      .replace(/&#8211;|&ndash;/g, '–')
      .replace(/&[a-z]+;/g, ' ')
  );
}

/** A JSON:API resource or a WordPress post read flat: its attributes beside its id and links */
function flatten(obj: Json): Json {
  const attributes = obj.attributes;
  if (attributes && typeof attributes === 'object' && !Array.isArray(attributes)) {
    const links = obj.links as Json | undefined;
    const path = (attributes as Json).path as Json | undefined;
    return {
      id: obj.id,
      ...(attributes as Json),
      ...(typeof path?.alias === 'string' ? { url: path.alias } : {}),
      ...(links && !(attributes as Json).url
        ? { selfUrl: textOf((links.self as Json)?.href) }
        : {}),
    };
  }
  return obj;
}

/**
 * Whether an object is a job. Its title reads as a role, and:
 *  - it names a role ("Sales Officer") and has a field only jobs have (a place,
 *    experience, a closing date, openings…); or
 *  - it has a job's own field other than a place (experience, salary,
 *    openings…), and names a role, or is in a job list, or has two of them; or
 *  - in a job list (`inJobContext`), it names a role and has two of a job's
 *    general fields (a description, an id, an address, a date, a department).
 * An office list ({ name: "Pune", city: "Pune" }) is no job list.
 */
export function isJobLike(raw: unknown, inJobContext = false, trusted = false): boolean {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const obj = flatten(raw as Json);
  const title = field(obj, TITLE_KEYS);
  if (!title) return false;
  const clean = plainTitle(title);
  if (!roleLike(clean) || clean.length > 120) return false;
  // A content type of jobs (WordPress's "awsm_job_openings", Drupal's "vacancy"): each item is one
  if (trusted) return true;
  const namesRole = ROLE_WORDS.test(clean);
  const jobOnly = JOB_ONLY_KEYS.filter((k) => keyOf(obj, [k]) !== undefined);
  const notPlace = jobOnly.filter((k) => !LOCATION_KEYS.includes(k));
  if (namesRole && jobOnly.length > 0) return true;
  if (notPlace.length > 0 && (namesRole || inJobContext || notPlace.length >= 2)) return true;
  if (!inJobContext || !namesRole) return false;
  const general = [DESCRIPTION_KEYS, ID_KEYS, URL_KEYS, DATE_KEYS, DEPARTMENT_KEYS].filter(
    (keys) => keyOf(obj, keys) !== undefined
  ).length;
  return general >= 2;
}

export interface JobList {
  /** Where in the data the list was ("$.props.pageProps.jobs") */
  path: string;
  items: Json[];
}

/**
 * The list of jobs in a JSON value: the array whose items read as jobs (most
 * of them), the longest such. `context`: the data is known to be about jobs
 * (its address or content type says so), which lets plainer objects count;
 * `trusted`: the data is a content type of jobs, so every item with a title is one.
 */
export function jobsInJson(
  root: unknown,
  opts: { context?: boolean; trusted?: boolean } = {}
): JobList | null {
  let best: JobList | null = null;
  const seen = new Set<unknown>();
  const visit = (v: unknown, path: string, key: string, depth: number): void => {
    if (depth > 12 || v === null || typeof v !== 'object' || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      const objects = v.filter((x) => x && typeof x === 'object' && !Array.isArray(x)) as Json[];
      if (objects.length > 0 && objects.length <= MAX_ITEMS && objects.length === v.length) {
        const context = Boolean(opts.context) || JOB_CONTEXT.test(key) || JOB_CONTEXT.test(path);
        const jobs = objects.filter((o) => isJobLike(o, context, opts.trusted));
        if (
          jobs.length > 0 &&
          jobs.length >= objects.length * 0.6 &&
          (!best || jobs.length > best.items.length)
        ) {
          best = { path, items: jobs.map(flatten) };
        }
      }
      v.slice(0, 50).forEach((x, i) => visit(x, `${path}[${i}]`, key, depth + 1));
      return;
    }
    for (const [k, x] of Object.entries(v as Json)) visit(x, `${path}.${k}`, k, depth + 1);
  };
  visit(root, '$', '', 0);
  return best;
}

function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
}

function absolute(raw: string | undefined, base: string): string | undefined {
  if (!raw) return undefined;
  try {
    const u = new URL(raw, base);
    return /^https?:$/.test(u.protocol) ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

function isoDate(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  // Seconds or milliseconds since 1970
  if (/^\d{10}$/.test(raw)) return new Date(Number(raw) * 1000).toISOString();
  if (/^\d{13}$/.test(raw)) return new Date(Number(raw)).toISOString();
  const t = Date.parse(raw);
  return Number.isFinite(t) ? new Date(t).toISOString() : undefined;
}

/**
 * One job of a site's data as a JobPosting-shaped object. Its page is its own
 * address when the data gives one on the site (or its ATS), else the page that
 * lists it with the job's id (`…/careers#job-123`).
 */
export function postingFromData(raw: Json, listUrl: string): Json {
  const obj = flatten(raw);
  const title = plainTitle(field(obj, TITLE_KEYS) ?? '');
  const id = field(obj, ID_KEYS);
  const listDomain = getDomain(new URL(listUrl).hostname);
  const own = absolute(field(obj, URL_KEYS) ?? textOf(obj.selfUrl), listUrl);
  // A JSON:API self link is the API's, not a page
  const page =
    own &&
    !/\/(jsonapi|wp-json|api)\//i.test(new URL(own).pathname) &&
    getDomain(new URL(own).hostname)
      ? own
      : undefined;
  const url = page ?? `${listUrl.split('#')[0]}#job-${slug(id ?? title)}`;
  const posting: Json = {
    '@type': 'JobPosting',
    '@source': 'site-data',
    title,
    url,
    identifier: { '@type': 'PropertyValue', value: id ? `${listDomain}|${id}` : url },
  };
  const description = field(obj, DESCRIPTION_KEYS);
  if (description) posting.description = description;
  const locationKey = keyOf(obj, LOCATION_KEYS);
  if (locationKey) {
    const value = obj[locationKey];
    const places = (Array.isArray(value) ? value : [value])
      .map((v) => textOf(v))
      .filter((t): t is string => Boolean(t))
      .flatMap((t) => (t.startsWith('[') ? safeList(t) : [t]));
    if (places.length) {
      posting.jobLocation = places.slice(0, 10).map((p) => ({
        '@type': 'Place',
        address: { '@type': 'PostalAddress', addressLocality: p },
      }));
    }
  }
  const posted = isoDate(field(obj, DATE_KEYS));
  if (posted) posting.datePosted = posted;
  const closing = isoDate(field(obj, CLOSING_KEYS));
  if (closing) posting.validThrough = closing;
  const type = field(obj, TYPE_KEYS);
  if (type) posting.employmentType = type;
  const experience = field(obj, EXPERIENCE_KEYS);
  if (experience) posting.experienceRequirements = experience;
  const department = field(obj, DEPARTMENT_KEYS);
  if (department) posting.occupationalCategory = department;
  return posting;
}

/** A JSON array written as text ('["IN-IN-Noida"]'), else the text itself */
function safeList(text: string): string[] {
  try {
    const parsed = JSON.parse(text) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.map((x) => textOf(x)).filter((t): t is string => Boolean(t));
    }
  } catch {
    // not JSON
  }
  return [text];
}

/** The JSON a page writes into itself: `__NEXT_DATA__`, JSON scripts, `window.X = {…}` state */
export function jsonInPage(html: string): unknown[] {
  const out: unknown[] = [];
  const parse = (text: string) => {
    if (text.length > 5 * 1024 * 1024) return;
    try {
      out.push(JSON.parse(text));
    } catch {
      // not JSON
    }
  };
  for (const m of html.matchAll(
    /<script\b[^>]*type\s*=\s*["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi
  )) {
    parse(m[1]!.trim());
  }
  // window.__INITIAL_STATE__ = {...}; var jobs = [...];
  for (const m of html.matchAll(
    /(?:window\.|var |let |const )?([A-Za-z_$][\w$]*(?:state|data|jobs?|careers?|openings?|vacancies|positions)[\w$]*)\s*=\s*(?=[[{])/gi
  )) {
    const start = m.index! + m[0].length;
    const text = bracketed(html, start);
    if (text) parse(text);
  }
  return out;
}

/** The JSON text from an opening bracket at `start` to its match (strings respected) */
function bracketed(text: string, start: number): string | null {
  const open = text[start];
  const close = open === '{' ? '}' : ']';
  let depth = 0;
  let inString: string | null = null;
  for (let i = start; i < text.length && i < start + 5 * 1024 * 1024; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === inString) inString = null;
      continue;
    }
    if (c === '"') inString = c;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}
