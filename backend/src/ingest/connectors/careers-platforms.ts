import type { RawJob, RawLocation } from '../types';
import { FetchError, failFrom, type FetchContext } from './types';

/**
 * Careers platforms read through their own public job lists (19 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Employers on these platforms link their careers page to it; the platform's
 * page lists every open job for anyone, from one free request, with no key,
 * where its robots.txt lets crawlers read it:
 *  - Keka: the jobs widget's list, `/careers/api/embedjobs/default/active/{id}`
 *    (robots.txt allows `/careers/`);
 *  - Zoho Recruit: its careers page carries every opening as JSON;
 *  - Taleo: a career section's job search asks its REST list
 *    (`/careersection/rest/jobboard/searchjobs`, 25 a page), and each job's
 *    page carries its description in a hidden field (no robots.txt on taleo.net).
 * Not Freshteam's widget list: its robots.txt allows only `/jobs`, so its
 * employers' boards read the public job list there, page by page
 * (discovery/discover.ts atsHostCandidates).
 * A careers-site board reads one of them (`platform` in its settings) and the
 * list is the whole of the employer's open jobs, so a job missing from it
 * closes as on any whole list (FetchContext.wholeListing). Ids are the board's
 * host and the platform's id: a platform's ids are only unique per employer.
 */

export type CareersPlatform = 'keka' | 'zoho' | 'taleo';

type Obj = Record<string, unknown>;

const obj = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {});
const str = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : undefined;
const num = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined;

function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
}

/** "0-1", "3+": years of experience */
function years(text: string | undefined): string | undefined {
  if (!text) return undefined;
  return /^\d+(\s*-\s*\d+)?\+?$/.test(text) ? `${text} years` : text;
}

/** Keka's active jobs (an array) */
export function kekaRawJobs(data: unknown, host: string): RawJob[] {
  if (!Array.isArray(data)) throw new FetchError('Keka answered without a job list', 'parse_error');
  return data.flatMap((value): RawJob[] => {
    const j = obj(value);
    const id = str(j.id);
    const title = str(j.title);
    if (!id || !title) return [];
    const url = `https://${host}/careers/jobdetails/${id}`;
    const locations: RawLocation[] = (Array.isArray(j.jobLocations) ? j.jobLocations : []).map(
      (l) => {
        const loc = obj(l);
        return {
          text: str(loc.name) ?? null,
          city: str(loc.city) ?? null,
          region: str(loc.state) ?? null,
          country: str(loc.countryCode) ?? str(loc.countryName) ?? null,
        };
      }
    );
    const salary = obj(j.salaryRange);
    return [
      {
        externalId: `${host}|${id}`,
        raw: j,
        fields: {
          title,
          description: str(j.description) ?? str(j.excerpt) ?? null,
          descriptionIsHtml: true,
          locations,
          department: str(j.departmentName) ?? null,
          experienceText: years(str(j.experience)) ?? null,
          skills: Array.isArray(j.skillNames)
            ? j.skillNames.filter((s): s is string => typeof s === 'string')
            : undefined,
          salaryMin: num(salary.min) ?? num(salary.minimum) ?? null,
          salaryMax: num(salary.max) ?? num(salary.maximum) ?? null,
          salaryCurrency: str(salary.currency) ?? null,
          postedAt: str(j.publishedOn) ?? null,
          referenceCode: str(j.jobNumber) ?? null,
          sourceUrl: url,
          applyUrl: url,
        },
      },
    ];
  });
}

/** HTML entities the careers page writes its JSON with */
function decodeEntities(text: string): string {
  return text
    .replace(/&#34;|&quot;/g, '"')
    .replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** The JSON object around `index` in `text` (from its opening brace, strings respected) */
function objectAround(text: string, index: number): Obj | null {
  for (
    let start = text.lastIndexOf('{', index);
    start >= 0;
    start = text.lastIndexOf('{', start - 1)
  ) {
    let depth = 0;
    let inString = false;
    for (let i = start; i < text.length && i < start + 200_000; i++) {
      const c = text[i];
      if (inString) {
        if (c === '\\') i++;
        else if (c === '"') inString = false;
        continue;
      }
      if (c === '"') inString = true;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) {
        try {
          const parsed = JSON.parse(text.slice(start, i + 1)) as unknown;
          if (parsed && typeof parsed === 'object' && 'Job_Opening_Name' in parsed) {
            return parsed as Obj;
          }
        } catch {
          // not this brace
        }
        break;
      }
    }
    if (index - start > 20_000) break;
  }
  return null;
}

/** Zoho Recruit's careers page: every opening, as the page's JSON has it */
export function zohoRawJobs(html: string, host: string, portal = 'Careers'): RawJob[] {
  const text = decodeEntities(html);
  const seen = new Set<string>();
  const out: RawJob[] = [];
  let at = text.indexOf('"Job_Opening_Name"');
  if (at < 0 && !/zohorecruit/i.test(html)) {
    throw new FetchError('Not a Zoho Recruit careers page', 'parse_error');
  }
  while (at >= 0) {
    const j = objectAround(text, at);
    at = text.indexOf('"Job_Opening_Name"', at + 18);
    if (!j) continue;
    const id = str(j.id);
    const title = str(j.Posting_Title) ?? str(j.Job_Opening_Name);
    if (!id || !title || seen.has(id)) continue;
    // The page's field list names Job_Opening_Name too: only openings carry an id
    if (j.Publish === false || j.Keep_on_Career_Site === false) continue;
    seen.add(id);
    const url = `https://${host}/jobs/${portal}/${id}/${slug(title)}?source=CareerSite`;
    const description = str(j.Job_Description);
    out.push({
      externalId: `${host}|${id}`,
      raw: j,
      fields: {
        title,
        description: description ?? null,
        descriptionIsHtml: Boolean(description && /<[a-z][^>]*>/i.test(description)),
        locations: [
          {
            city: str(j.City) ?? null,
            region: str(j.State) ?? null,
            country: str(j.Country) ?? null,
          },
        ],
        employmentType: str(j.Job_Type) ?? null,
        industry: str(j.Industry) ?? null,
        postedAt: str(j.Date_Opened) ?? null,
        sourceUrl: url,
        applyUrl: url,
      },
    });
  }
  return out;
}

/** Whether a page carries Zoho Recruit's openings (its careers page, on its host or the employer's) */
export function hasZohoOpenings(html: string): boolean {
  return /(&quot;|&#34;|")Job_Opening_Name(&quot;|&#34;|")/.test(html);
}

/**
 * Keka's id for an employer's careers portal, as its pages and links name it:
 * the careers page loads `/ats/documents/{id}/careerportal/…`, an embed reads
 * `/careers/api/embedjobs/{id}`. The jobs list takes it.
 */
const KEKA_PORTAL =
  /(?:\/ats\/documents\/|\/embedjobs\/(?:js\/|default\/active\/|departments\/)?)([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;

export function kekaPortalIdIn(text: string): string | undefined {
  return KEKA_PORTAL.exec(text)?.[1]?.toLowerCase();
}

/** The ATSs a careers-site board reads through the platform's own list */
export const PLATFORM_OF_ATS: Readonly<Record<string, CareersPlatform>> = {
  KEKA: 'keka',
  ZOHO_RECRUIT: 'zoho',
  TALEO: 'taleo',
};

/** Taleo path names after /careersection/ that are not a career section */
const TALEO_NOT_SECTION = /^(rest|theme|iam|\d+prd.*)$/i;

/** Zoho path names after /jobs/ that are not a careers portal */
const ZOHO_NOT_PORTAL = /^(rss|login|apply|signin|embed|candidateportal)$/i;

/**
 * The platform board an ATS link names: the platform, the employer's host on
 * it, and the platform's id for the employer's list when the link carries it
 * (Keka's portal id; Zoho's careers portal, "Careers" unless named). Null for
 * an ATS read another way, or a link that isn't an employer's.
 */
export function platformBoardOf(ref: {
  ats: string;
  url: string;
}): { platform: CareersPlatform; host: string; ref?: string } | null {
  const platform = PLATFORM_OF_ATS[ref.ats];
  if (!platform) return null;
  let url: URL;
  try {
    url = new URL(ref.url);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  const suffix =
    platform === 'keka'
      ? /\.keka\.com$/
      : platform === 'taleo'
        ? /^[a-z0-9-]+\.taleo\.net$/
        : /\.zohorecruit\.(com|in|eu|com\.au|jp)$/;
  const label = host.split('.')[0] ?? '';
  if (!suffix.test(host) || /^(www|app|api|cdn|assets|static|help|support|blog)$/.test(label)) {
    return null;
  }
  if (platform === 'keka') return { platform, host, ref: kekaPortalIdIn(ref.url) };
  if (platform === 'taleo') {
    // `{tenant}.taleo.net/careersection/{section}/jobsearch.ftl?portal={id}`
    const section = /\/careersection\/([A-Za-z0-9_-]+)\//.exec(url.pathname)?.[1];
    if (!section || TALEO_NOT_SECTION.test(section)) return null;
    const portal = url.searchParams.get('portal') ?? '';
    return { platform, host, ref: `${section}|${/^\d{4,}$/.test(portal) ? portal : ''}` };
  }
  const portal = /^\/jobs\/([^/?#]+)/i.exec(url.pathname)?.[1];
  const name = portal ? decodeURIComponent(portal) : undefined;
  return { platform, host, ref: name && !ZOHO_NOT_PORTAL.test(name) ? name : undefined };
}

/** The address a platform board's list is read from */
export function platformListUrl(platform: CareersPlatform, host: string, ref?: string): string {
  if (platform === 'taleo') {
    const portal = ref?.split('|')[1];
    if (!portal) throw new FetchError('A Taleo board needs its portal id', 'config');
    return `https://${host}/careersection/rest/jobboard/searchjobs?lang=en&portal=${portal}`;
  }
  if (platform === 'keka') {
    if (!ref) throw new FetchError('A Keka board needs its careers portal id', 'config');
    return `https://${host}/careers/api/embedjobs/default/active/${ref}`;
  }
  return `https://${host}/jobs/${encodeURIComponent(ref || 'Careers')}`;
}

/** Keka's portal id, read off the employer's careers page on Keka (one request) */
export async function kekaPortalId(ctx: FetchContext, host: string): Promise<string> {
  const res = await ctx.http.request(`https://${host}/careers/`, {
    accept: 'text/html,application/xhtml+xml',
    maxBytes: 2 * 1024 * 1024,
    timeoutMs: 60_000,
    ratePerMinute: ctx.ratePerMinute,
  });
  ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
  if (res.outcome !== 'ok') failFrom(res, `Keka careers page ${host}`);
  const id = kekaPortalIdIn(res.body);
  if (!id) throw new FetchError(`Keka careers page ${host} names no job list`, 'parse_error');
  return id;
}

async function readPlatformList(
  ctx: FetchContext,
  platform: CareersPlatform,
  host: string,
  ref: string | undefined
): Promise<RawJob[]> {
  const url = platformListUrl(platform, host, ref);
  const res = await ctx.http.request(url, {
    accept: platform === 'zoho' ? 'text/html' : 'application/json',
    maxBytes: 30 * 1024 * 1024,
    timeoutMs: 90_000,
    ratePerMinute: ctx.ratePerMinute,
  });
  ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
  if (res.outcome !== 'ok') failFrom(res, `${platform} ${host}`);
  if (platform === 'zoho') return zohoRawJobs(res.body, host, ref || 'Careers');
  let data: unknown;
  try {
    data = JSON.parse(res.body);
  } catch {
    throw new FetchError(`${platform} answered with no JSON`, 'parse_error');
  }
  return kekaRawJobs(data, host);
}

// ── Taleo ─────────────────────────────────────────────────────────────

/** Rows a Taleo board is read to at most (40 pages of 25) */
const TALEO_MAX_ROWS = 1_000;

/** The search Taleo's job search page sends: every job, newest first */
function taleoSearch(page: number): string {
  return JSON.stringify({
    multilineEnabled: false,
    sortingSelection: { sortBySelectionParam: '3', ascendingSortingOrder: 'false' },
    fieldData: { fields: { KEYWORD: '', LOCATION: '' }, valid: true },
    filterSelectionParam: {
      searchFilterSelections: [
        { id: 'POSTING_DATE', selectedValues: [] },
        { id: 'LOCATION', selectedValues: [] },
        { id: 'JOB_FIELD', selectedValues: [] },
      ],
    },
    advancedSearchFiltersSelectionParam: { searchFilterSelections: [] },
    pageNo: page,
  });
}

/** A career section's portal id, as its job search page names it */
export function taleoPortalIn(html: string): string | undefined {
  return (
    /[?&;]portal=(\d{4,})/.exec(html)?.[1] ??
    /["']?portal(?:Id|No)?["']?\s*[:=]\s*["']?(\d{4,})/i.exec(html)?.[1]
  );
}

async function taleoPortal(ctx: FetchContext, host: string, section: string): Promise<string> {
  const res = await ctx.http.request(
    `https://${host}/careersection/${section}/jobsearch.ftl?lang=en`,
    {
      accept: 'text/html,application/xhtml+xml',
      maxBytes: 5 * 1024 * 1024,
      timeoutMs: 60_000,
      ratePerMinute: ctx.ratePerMinute,
    }
  );
  ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
  if (res.outcome !== 'ok') failFrom(res, `Taleo job search ${host}`);
  const portal = taleoPortalIn(res.body);
  if (!portal) {
    throw new FetchError(`Taleo job search ${host}/${section} names no portal`, 'parse_error');
  }
  return portal;
}

/** Taleo's own escaping in a job page's hidden fields: %XX for a character, \ before another */
function decodeTaleo(text: string): string {
  return text
    .replace(/%([0-9A-Fa-f]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\(.)/g, '$1');
}

/**
 * A Taleo job page's description: its `initialHistory` field holds the page's
 * values, `!|!` apart, the description (and qualifications) marked `!*!`.
 */
export function taleoDescription(html: string): string | null {
  const raw =
    /id="initialHistory"[^>]*value="([^"]*)"/.exec(html)?.[1] ??
    /value="([^"]*)"[^>]*id="initialHistory"/.exec(html)?.[1];
  if (!raw) return null;
  const value = raw
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
  const parts = value
    .split('!|!')
    .filter((p) => p.startsWith('!*!'))
    .map((p) => decodeTaleo(p.slice(3)).trim())
    .filter((p) => p.replace(/<[^>]+>/g, '').trim().length > 40);
  const distinct = [...new Set(parts)];
  return distinct.length ? distinct.join('<br/>') : null;
}

/** "IN-MH-Mumbai" (country, region, city codes) → a place */
function taleoPlace(code: string): RawLocation {
  const parts = code
    .split('-')
    .map((s) => s.trim())
    .filter(Boolean);
  const city = parts.length > 1 ? parts[parts.length - 1] : undefined;
  const region = parts.length > 2 ? parts[1] : undefined;
  const country = parts[0];
  const text = [...new Set([city, region, country].filter((s): s is string => Boolean(s)))].join(
    ', '
  );
  return {
    text: text || code,
    city: city ?? null,
    region: region ?? null,
    country: country ?? null,
  };
}

function listOf(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((x) => str(x)).filter((s): s is string => Boolean(s));
  const s = str(v);
  if (!s) return [];
  if (s.startsWith('[')) {
    try {
      return listOf(JSON.parse(s) as unknown);
    } catch {
      return [s];
    }
  }
  return [s];
}

/** One row of Taleo's list as a raw item (its description comes from its page) */
export function taleoRawJob(row: Obj, host: string, section: string): RawJob | null {
  const jobId = str(row.jobId);
  const contest = str(row.contestNo) ?? jobId;
  const columns = Array.isArray(row.column) ? row.column : [];
  const titleAt = typeof row.linkedColumn === 'number' ? row.linkedColumn : 0;
  const title = str(columns[titleAt]);
  if (!jobId || !contest || !title) return null;
  const placeAt = Array.isArray(row.locationsColumns)
    ? row.locationsColumns.filter((n): n is number => typeof n === 'number')
    : [];
  const locations = placeAt.flatMap((i) => listOf(columns[i])).map(taleoPlace);
  const posted = columns.find(
    (c, i) =>
      i !== titleAt &&
      !placeAt.includes(i) &&
      typeof c === 'string' &&
      Number.isFinite(Date.parse(c))
  );
  const url = `https://${host}/careersection/${section}/jobdetail.ftl?job=${encodeURIComponent(contest)}&lang=en`;
  return {
    externalId: `${host}|${jobId}`,
    raw: row,
    fields: {
      title,
      locations,
      postedAt: typeof posted === 'string' ? posted : null,
      referenceCode: contest,
      descriptionIsHtml: true,
      sourceUrl: url,
      applyUrl: url,
    },
  };
}

/**
 * A Taleo board: the career section's whole list (page by page), then each
 * job's page for its description. A job whose page can't be read is left out
 * of the run, and the run is then not whole: nothing closes for being missing.
 * `listOnly` (discovery's count) reads the list alone.
 */
async function* readTaleo(
  ctx: FetchContext,
  host: string,
  ref: string | undefined,
  listOnly: boolean
): AsyncIterable<RawJob> {
  const [section, known] = (ref ?? '').split('|');
  if (!section) throw new FetchError('A Taleo board needs its career section', 'config');
  const portal = known || (await taleoPortal(ctx, host, section));
  const rows: Obj[] = [];
  let total = Number.POSITIVE_INFINITY;
  for (let page = 1; rows.length < Math.min(total, TALEO_MAX_ROWS); page++) {
    const res = await ctx.http.request(platformListUrl('taleo', host, `${section}|${portal}`), {
      method: 'POST',
      accept: 'application/json',
      headers: { 'Content-Type': 'application/json', tz: 'GMT+05:30', tzname: 'Asia/Kolkata' },
      body: taleoSearch(page),
      maxBytes: 5 * 1024 * 1024,
      timeoutMs: 60_000,
      ratePerMinute: ctx.ratePerMinute,
    });
    ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
    if (res.outcome !== 'ok') failFrom(res, `Taleo jobs ${host}`);
    let data: Obj;
    try {
      data = obj(JSON.parse(res.body));
    } catch {
      throw new FetchError('Taleo answered with no JSON', 'parse_error');
    }
    if (!Array.isArray(data.requisitionList)) {
      throw new FetchError('Taleo answered without a job list', 'parse_error');
    }
    total = num(obj(data.pagingData).totalCount) ?? data.requisitionList.length;
    if (data.requisitionList.length === 0) break;
    rows.push(...data.requisitionList.map(obj));
  }
  if (rows.length < total) {
    ctx.partialListing?.(`Taleo lists ${total} jobs: read the first ${rows.length}`);
  }
  let unread = 0;
  for (const row of rows) {
    const item = taleoRawJob(row, host, section);
    if (!item) continue;
    if (!listOnly) {
      const res = await ctx.http.request(item.fields.sourceUrl!, {
        accept: 'text/html,application/xhtml+xml',
        maxBytes: 5 * 1024 * 1024,
        timeoutMs: 60_000,
        ratePerMinute: ctx.ratePerMinute,
      });
      ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
      if (res.outcome !== 'ok') {
        if (res.outcome === 'challenge' || res.outcome === 'robots_disallowed') {
          failFrom(res, `Taleo job ${host}`);
        }
        unread++;
        ctx.issue({
          stage: 'FETCH',
          code: 'PAGE_UNREADABLE',
          message: `Taleo job page ${item.fields.sourceUrl}: ${res.error ?? res.outcome}`,
          externalId: item.externalId ?? undefined,
        });
        continue;
      }
      item.fields.description = taleoDescription(res.body);
    }
    yield item;
  }
  if (!listOnly && unread === 0 && rows.length >= total) ctx.wholeListing?.();
}

/**
 * One platform board's open jobs: the whole list, read in one request (Keka:
 * its portal id first when the board has none, or when the one it has is gone;
 * Taleo: page by page, then each job's page).
 */
export async function* readPlatformBoard(
  ctx: FetchContext,
  platform: CareersPlatform,
  host: string,
  ref?: string,
  opts: { listOnly?: boolean } = {}
): AsyncIterable<RawJob> {
  if (platform === 'taleo') {
    yield* readTaleo(ctx, host, ref, Boolean(opts.listOnly));
    return;
  }
  let items: RawJob[];
  if (platform === 'keka') {
    const id = ref ?? (await kekaPortalId(ctx, host));
    try {
      items = await readPlatformList(ctx, platform, host, id);
    } catch (err) {
      if (!(err instanceof FetchError) || err.outcome !== 'not_found' || !ref) throw err;
      const fresh = await kekaPortalId(ctx, host);
      if (fresh === ref) throw err;
      ctx.log(`Keka's careers portal id changed: ${ref} → ${fresh}`);
      items = await readPlatformList(ctx, platform, host, fresh);
    }
  } else {
    items = await readPlatformList(ctx, platform, host, ref);
  }
  for (const item of items) yield item;
  // Read to its end: what it no longer lists has closed
  ctx.wholeListing?.();
}
