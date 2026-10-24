import * as cheerio from 'cheerio';
import type { AtsKind } from '../../ingest/discovery/ats-fingerprints';
import { indiaHubOf, isIndiaJob } from '../../ingest/geo/india-location';
import type { CensusHttp, FetchResult } from './http';
import { WINDOW_DAYS, ageDays, bump } from './store';

/**
 * Board probes: how many India jobs one ATS board has (§4.7 step 3)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Each ATS is read the way its decision allows:
 *   - public careers APIs (R1, and D20's four R6 feeds): one request per board;
 *   - Workday (D7): its robots-allowed sitemap only, never the CXS JSON API;
 *     the job URL's location segment says where it is, `lastmod` how recent;
 *   - SmartRecruiters: its API's robots.txt admits only LinkedInBot, so the
 *     probe stops at the robots check and records that;
 *   - Oracle Recruiting, Recruitee, JazzHR (D22, D23): consent only — counted
 *     as employers, never requested;
 *   - iCIMS, SuccessFactors, Taleo, Zoho Recruit, Darwinbox, Keka, Freshteam,
 *     Jobvite: partner feeds or business development (R2, §9.5) — counted as
 *     employers, never requested.
 */

export type BoardStatus =
  | 'found'
  | 'not_found'
  | 'robots'
  | 'challenge'
  | 'error'
  | 'consent_only'
  | 'partner_only'
  | 'covered_by_feed';

export interface BoardRecord {
  key: string;
  ats: AtsKind;
  board: string;
  /** How it was found: `fingerprint`, `name`, `workable-feed`. */
  via: string[];
  /** Seed companies that led here. */
  companies: string[];
  status: BoardStatus;
  httpStatus?: number;
  error?: string;
  /** The employer name the ATS gives, when it gives one. */
  companyName?: string;
  totalJobs?: number;
  indiaJobs?: number;
  /** India jobs first posted (Workday: last modified) within the census window. */
  india45d?: number;
  /** India jobs the source gives no date for. */
  indiaUndated?: number;
  newestIndiaPostedAt?: string;
  cities?: Record<string, number>;
  /** A caveat on the counts (Workday: the sitemap lists only the newest 100 jobs). */
  note?: string;
}

/** ATSs whose boards are requested (each through robots and pacing). */
export const PROBED_ATS: ReadonlySet<AtsKind> = new Set<AtsKind>([
  'LEVER',
  'GREENHOUSE',
  'ASHBY',
  'SMARTRECRUITERS',
  'PERSONIO',
  'BREEZY',
  'BAMBOOHR',
  'TEAMTAILOR',
  'WORKDAY',
]);

const CONSENT_ONLY: ReadonlySet<AtsKind> = new Set<AtsKind>([
  'ORACLE_RECRUITING',
  'RECRUITEE',
  'JAZZHR',
]);

interface Job {
  countries: Array<string | undefined>;
  texts: Array<string | undefined>;
  posted?: string | number;
}

function tally(record: BoardRecord, jobs: Job[], now: Date): void {
  record.totalJobs = jobs.length;
  record.indiaJobs = 0;
  record.india45d = 0;
  record.indiaUndated = 0;
  record.cities = {};
  for (const job of jobs) {
    if (!isIndiaJob({ countries: job.countries, texts: job.texts })) continue;
    record.indiaJobs++;
    const age = ageDays(job.posted, now);
    if (age === undefined) record.indiaUndated++;
    else if (age <= WINDOW_DAYS) record.india45d++;
    if (job.posted !== undefined) {
      const iso = new Date(typeof job.posted === 'number' ? job.posted : Date.parse(job.posted));
      if (Number.isFinite(iso.getTime())) {
        const s = iso.toISOString();
        if (!record.newestIndiaPostedAt || s > record.newestIndiaPostedAt) {
          record.newestIndiaPostedAt = s;
        }
      }
    }
    const place = job.texts.map((t) => t && indiaHubOf(t)).find(Boolean);
    bump(record.cities, place ?? 'Other India');
  }
}

function failed(record: BoardRecord, res: FetchResult): BoardRecord {
  record.httpStatus = res.status || undefined;
  record.error = res.error;
  switch (res.outcome) {
    case 'robots_disallowed':
    case 'robots_unreachable':
      record.status = 'robots';
      break;
    case 'challenge':
    case 'blocked':
      record.status = 'challenge';
      break;
    default:
      record.status = res.status === 404 || res.status === 410 ? 'not_found' : 'error';
  }
  return record;
}

function parseJson(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {});
const s = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);

async function probeLever(http: CensusHttp, record: BoardRecord, now: Date): Promise<BoardRecord> {
  const res = await http.fetch(
    `https://api.lever.co/v0/postings/${encodeURIComponent(record.board)}?mode=json`,
    {
      accept: 'application/json',
      maxBytes: 60 * 1024 * 1024,
    }
  );
  if (res.outcome !== 'ok') return failed(record, res);
  const data = parseJson(res.body);
  if (!Array.isArray(data)) return { ...record, status: 'not_found', httpStatus: res.status };
  record.status = 'found';
  record.httpStatus = res.status;
  tally(
    record,
    data.map((p) => {
      const cat = obj(obj(p).categories);
      const all = Array.isArray(cat.allLocations) ? (cat.allLocations as unknown[]).map(s) : [];
      return {
        countries: [s(obj(p).country)],
        texts: [s(cat.location), ...all],
        posted: obj(p).createdAt as number,
      };
    }),
    now
  );
  return record;
}

async function probeGreenhouse(
  http: CensusHttp,
  record: BoardRecord,
  now: Date
): Promise<BoardRecord> {
  const res = await http.fetch(
    `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(record.board)}/jobs`,
    {
      accept: 'application/json',
      maxBytes: 60 * 1024 * 1024,
    }
  );
  if (res.outcome !== 'ok') return failed(record, res);
  const jobs = obj(parseJson(res.body)).jobs;
  if (!Array.isArray(jobs)) return { ...record, status: 'not_found', httpStatus: res.status };
  record.status = 'found';
  record.httpStatus = res.status;
  record.companyName = s(obj(jobs[0]).company_name);
  tally(
    record,
    jobs.map((j) => ({
      countries: [],
      texts: [s(obj(obj(j).location).name)],
      posted: s(obj(j).first_published) ?? s(obj(j).updated_at),
    })),
    now
  );
  return record;
}

async function probeAshby(http: CensusHttp, record: BoardRecord, now: Date): Promise<BoardRecord> {
  const res = await http.fetch(
    `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(record.board)}`,
    { accept: 'application/json', maxBytes: 60 * 1024 * 1024 }
  );
  if (res.outcome !== 'ok') return failed(record, res);
  const jobs = obj(parseJson(res.body)).jobs;
  if (!Array.isArray(jobs)) return { ...record, status: 'not_found', httpStatus: res.status };
  record.status = 'found';
  record.httpStatus = res.status;
  tally(
    record,
    jobs
      .filter((j) => obj(j).isListed !== false)
      .map((j) => {
        const job = obj(j);
        const secondary = Array.isArray(job.secondaryLocations)
          ? (job.secondaryLocations as unknown[]).map(obj)
          : [];
        const countryOf = (o: Obj) => s(obj(obj(o.address).postalAddress).addressCountry);
        return {
          countries: [countryOf(job), ...secondary.map(countryOf)],
          texts: [s(job.location), ...secondary.map((o) => s(o.location))],
          posted: s(job.publishedAt),
        };
      }),
    now
  );
  return record;
}

async function probeSmartRecruiters(
  http: CensusHttp,
  record: BoardRecord,
  now: Date
): Promise<BoardRecord> {
  // Stops at robots.txt today (LinkedInBot only); kept so a change there shows up.
  const res = await http.fetch(
    `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(record.board)}/postings?country=in&limit=100`,
    { accept: 'application/json', maxBytes: 20 * 1024 * 1024 }
  );
  if (res.outcome !== 'ok') return failed(record, res);
  const data = obj(parseJson(res.body));
  const content = Array.isArray(data.content) ? (data.content as unknown[]) : [];
  record.status = 'found';
  record.httpStatus = res.status;
  tally(
    record,
    content.map((p) => ({
      countries: [s(obj(obj(p).location).country)],
      texts: [s(obj(obj(p).location).city)],
      posted: s(obj(p).releasedDate),
    })),
    now
  );
  if (typeof data.totalFound === 'number') {
    record.indiaJobs = Math.max(record.indiaJobs ?? 0, data.totalFound);
  }
  return record;
}

async function probePersonio(
  http: CensusHttp,
  record: BoardRecord,
  now: Date
): Promise<BoardRecord> {
  let res = await http.fetch(`https://${record.board}.jobs.personio.de/xml`, {
    accept: 'application/xml',
    maxBytes: 30 * 1024 * 1024,
  });
  if (res.outcome !== 'ok' && res.status === 404) {
    res = await http.fetch(`https://${record.board}.jobs.personio.com/xml`, {
      accept: 'application/xml',
      maxBytes: 30 * 1024 * 1024,
    });
  }
  if (res.outcome !== 'ok') return failed(record, res);
  if (!/<workzag-jobs/i.test(res.body)) {
    return { ...record, status: 'not_found', httpStatus: res.status };
  }
  const $ = cheerio.load(res.body, { xml: true });
  record.status = 'found';
  record.httpStatus = res.status;
  record.companyName = $('position subcompany').first().text().trim() || undefined;
  const jobs: Job[] = $('position')
    .toArray()
    .map((el) => {
      const pos = $(el);
      const offices = pos
        .find('office')
        .toArray()
        .map((o) => $(o).text().trim());
      return {
        countries: [],
        texts: offices,
        posted: pos.find('createdAt').first().text().trim() || undefined,
      };
    });
  tally(record, jobs, now);
  return record;
}

async function probeBreezy(http: CensusHttp, record: BoardRecord, now: Date): Promise<BoardRecord> {
  const res = await http.fetch(`https://${record.board}.breezy.hr/json`, {
    accept: 'application/json',
    maxBytes: 30 * 1024 * 1024,
  });
  if (res.outcome !== 'ok') return failed(record, res);
  const data = parseJson(res.body);
  if (!Array.isArray(data)) return { ...record, status: 'not_found', httpStatus: res.status };
  record.status = 'found';
  record.httpStatus = res.status;
  tally(
    record,
    data.map((p) => {
      const loc = obj(obj(p).location);
      const country = obj(loc.country);
      return {
        countries: [s(country.id), s(country.name)],
        texts: [s(loc.name), s(loc.city)],
        posted: s(obj(p).published_date),
      };
    }),
    now
  );
  return record;
}

async function probeBambooHr(
  http: CensusHttp,
  record: BoardRecord,
  now: Date
): Promise<BoardRecord> {
  const res = await http.fetch(`https://${record.board}.bamboohr.com/careers/list`, {
    accept: 'application/json',
    maxBytes: 30 * 1024 * 1024,
  });
  if (res.outcome !== 'ok') return failed(record, res);
  const result = obj(parseJson(res.body)).result;
  if (!Array.isArray(result)) return { ...record, status: 'not_found', httpStatus: res.status };
  record.status = 'found';
  record.httpStatus = res.status;
  tally(
    record,
    result.map((p) => {
      const job = obj(p);
      const loc = obj(job.location);
      const ats = obj(job.atsLocation);
      return {
        countries: [s(ats.country)],
        texts: [s(loc.city), s(loc.state), s(ats.city), s(ats.state), s(ats.province)].filter(
          Boolean
        ),
        // The list gives no posting date.
      };
    }),
    now
  );
  return record;
}

async function probeTeamtailor(
  http: CensusHttp,
  record: BoardRecord,
  now: Date
): Promise<BoardRecord> {
  const res = await http.fetch(`https://${record.board}.teamtailor.com/jobs.rss`, {
    accept: 'application/rss+xml, application/xml',
    maxBytes: 30 * 1024 * 1024,
  });
  if (res.outcome !== 'ok') return failed(record, res);
  if (!/<rss|<channel/i.test(res.body)) {
    return { ...record, status: 'not_found', httpStatus: res.status };
  }
  const $ = cheerio.load(res.body, { xml: true });
  record.status = 'found';
  record.httpStatus = res.status;
  const jobs: Job[] = $('item')
    .toArray()
    .map((el) => {
      const item = $(el);
      const texts: string[] = [];
      const countries: string[] = [];
      item.find('*').each((_, child) => {
        const name = (child as { tagName?: string }).tagName?.toLowerCase() ?? '';
        const value = $(child).children().length === 0 ? $(child).text().trim() : '';
        if (!value) return;
        if (/country/.test(name)) countries.push(value);
        else if (/(city|location|address|region)/.test(name)) texts.push(value);
      });
      return { countries, texts, posted: item.find('pubDate').first().text().trim() || undefined };
    });
  tally(record, jobs, now);
  return record;
}

async function probeWorkday(
  http: CensusHttp,
  record: BoardRecord,
  now: Date
): Promise<BoardRecord> {
  const [tenant, wd, site] = record.board.split('|');
  if (!tenant || !wd || !site) {
    record.status = 'error';
    record.error = 'careers site name not found in the link';
    return record;
  }
  const res = await http.fetch(`https://${tenant}.${wd}.myworkdayjobs.com/${site}/siteMap.xml`, {
    accept: 'application/xml',
    maxBytes: 80 * 1024 * 1024,
  });
  if (res.outcome !== 'ok') return failed(record, res);
  if (!/<urlset/i.test(res.body)) return { ...record, status: 'not_found', httpStatus: res.status };
  const $ = cheerio.load(res.body, { xml: true });
  record.status = 'found';
  record.httpStatus = res.status;
  const jobs: Job[] = [];
  $('url').each((_, el) => {
    const loc = $(el).find('loc').first().text().trim();
    const segment = loc.match(/\/job\/([^/]+)\//)?.[1];
    if (!segment) return;
    const place = decodeURIComponent(segment).replace(/[-_]+/g, ' ');
    jobs.push({
      countries: [],
      texts: [place],
      posted: $(el).find('lastmod').first().text().trim() || undefined,
    });
  });
  tally(record, jobs, now);
  // A careers-site sitemap lists that site's newest 100 jobs, without dates:
  // a sample of recent postings, not a total (the total would need the CXS
  // API, which D7 rules out).
  if (jobs.length >= 100) record.note = 'sitemap lists only the newest 100 jobs';
  return record;
}

/** Probe one board, the way its ATS allows. */
export async function probeBoard(
  http: CensusHttp,
  record: BoardRecord,
  now: Date
): Promise<BoardRecord> {
  if (CONSENT_ONLY.has(record.ats)) return { ...record, status: 'consent_only' };
  if (!PROBED_ATS.has(record.ats)) {
    return { ...record, status: record.ats === 'WORKABLE' ? 'covered_by_feed' : 'partner_only' };
  }
  try {
    switch (record.ats) {
      case 'LEVER':
        return await probeLever(http, record, now);
      case 'GREENHOUSE':
        return await probeGreenhouse(http, record, now);
      case 'ASHBY':
        return await probeAshby(http, record, now);
      case 'SMARTRECRUITERS':
        return await probeSmartRecruiters(http, record, now);
      case 'PERSONIO':
        return await probePersonio(http, record, now);
      case 'BREEZY':
        return await probeBreezy(http, record, now);
      case 'BAMBOOHR':
        return await probeBambooHr(http, record, now);
      case 'TEAMTAILOR':
        return await probeTeamtailor(http, record, now);
      case 'WORKDAY':
        return await probeWorkday(http, record, now);
      default:
        return { ...record, status: 'partner_only' };
    }
  } catch (err) {
    return { ...record, status: 'error', error: err instanceof Error ? err.message : String(err) };
  }
}
