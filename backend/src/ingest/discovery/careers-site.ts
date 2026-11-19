import * as cheerio from 'cheerio';
import { getDomain } from 'tldts';
import { JobSourceKind, JobSourceStatus, type JobSource } from '@prisma/client';
import { prisma } from '../../config/prisma';
import type { IngestHttpClient } from '../http/client';
import {
  extractJobPostings,
  summarisePosting,
  type JobPostingSummary,
} from '../extract/jobposting-jsonld';
import { jobFromPageText } from '../extract/job-page-text';
import { rolesOnPage } from '../extract/job-roles-inline';
import { jobFeedLinks, jobsFromFeed } from '../extract/job-feed';
import { jobsInJson, jsonInPage, postingFromData, type JobList } from '../extract/job-data';
import { JOB_PAGE_PATH, JOB_SECTION, siteSitemaps } from '../connectors/jsonld';
import { hasZohoOpenings, zohoRawJobs } from '../connectors/careers-platforms';
import { isIndiaJob } from '../geo/india-location';
import { streamXmlItems, xmlChunks, xmlGetter } from '../mediums/xml';
import type { RawJob } from '../types';
import { inScope, jobLinks, type LinkScope } from './job-links';

/**
 * Employers' own careers sites for board discovery (owner decision D31)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A careers site counts when its job pages carry a schema.org JobPosting (as
 * JSON-LD, microdata or RDFa) or, on the employer's own site, describe one
 * open role in their own content (owner decision, 19 Nov 2026: "whichever
 * format they use"; extract/job-page-text.ts). Its job pages come from its
 * sitemaps (the robots.txt Sitemap lines, else /sitemap.xml) or from the page
 * listing its jobs (discovery/job-links.ts); a few are opened, and jobs on
 * them make the site a candidate board of the careers-site reader, with what
 * it was found by. Places tried, in turn (the first with jobs wins):
 *  - a Zoho Recruit careers portal on the employer's own host (its openings
 *    are in the page: the board reads them whole);
 *  - the job feeds its careers page names (RSS, Atom, Indeed-style XML);
 *  - its WordPress content type of jobs (`/wp-json/wp/v2/types`: 21 of 166
 *    WordPress careers sites in a sample of 600, 19 Nov 2026), its Drupal one
 *    (`/jsonapi`), JSON written into its careers page, and the JSON addresses
 *    its careers page's script files name (Berger Paints' `/api/career`):
 *    data read whole (extract/job-data.ts);
 *  - the careers page's own host when it isn't the website's
 *    (careers.asianpaints.com, on SAP SuccessFactors);
 *  - the employer's whole domain, its careers page's roles listed one after
 *    another when it links to no job page (extract/job-roles-inline.ts);
 *  - an ATS host the engine has no reader for, where the employer's jobs are
 *    listed page by page (Jobvite, SuccessFactors career sites). Not iCIMS:
 *    its robots.txt refuses every crawler.
 * A careers site on another company's domain (a hotel's careers link to its
 * group's site) counts only with markup naming the hiring organisation: page
 * content can't say whose job it is. Every request is robots-checked and
 * paced by the engine's HTTP client.
 */

/** Sitemap documents read per site, job-looking ones first */
const MAX_SITEMAPS = 8;
/** Job-page URLs collected per site */
const MAX_URLS = 2_000;
/** Pages opened to confirm the jobs (per section), and in all to count them */
const CONFIRM_PAGES = 3;
const COUNT_PAGES = 20;
/** Job pages that must read as jobs from their content, of those opened */
const PAGE_TEXT_CONFIRMED = 2;
/** Listing pages read per site: its careers page and one onward */
const LISTING_PAGES = 2;
const FRESH_DAYS = 45;
const JOBISH_SITEMAP = /(job|career|vacanc|position|opening|requisition)/i;
const OPENINGS_TEXT =
  /\b(open (positions|roles|jobs)|current (openings|vacancies|jobs)|view (all )?(jobs|openings|positions|vacancies)|see (all )?(jobs|openings|positions)|search jobs|job search|all jobs|explore (jobs|roles|opportunities)|job openings|vacancies)\b/i;

/** A place a careers site may be (connectors/jsonld boardScope reads its key back) */
export interface CareersSiteCandidate {
  /** The board's key: a registrable domain, a host, or a host and path */
  boardKey: string;
  scope: LinkScope;
  /** Pages listing its jobs, when known (an ATS host's job list) */
  listingUrls?: string[];
  /** Whether its host's sitemaps may list its jobs (not a shared ATS host's, listing every employer) */
  sitemaps?: boolean;
  /** The employer's own (its domain, its careers host, its ATS account), or another company's */
  own: boolean;
}

export interface CareersSiteFinding {
  /** The board's key (connectors/jsonld boardScope) */
  boardKey: string;
  /** The registrable domain its pages are on */
  domain: string;
  /** Whether it is the employer's own site, or another company's that lists its jobs */
  own: boolean;
  /** How its jobs are listed */
  via: 'sitemap' | 'listing' | 'platform' | 'feed' | 'data';
  /** The sitemaps its job pages are listed in */
  sitemapUrls: string[];
  /** A pattern matching its job pages: the path they share */
  urlPattern?: string;
  /** The pages listing its jobs (a site with no sitemap of them) */
  listingUrls: string[];
  /** How its job pages are read: their markup, or their content too */
  extraction: 'markup' | 'page';
  /** A careers platform's list read instead of pages (Zoho Recruit on the employer's host) */
  platform?: 'zoho';
  platformRef?: string;
  /** Job feeds the site publishes, read whole instead of pages */
  feedUrls?: string[];
  /** Job data the site serves itself, read whole instead of pages */
  dataSource?: { kind: 'json' | 'wp' | 'jsonapi' | 'inline'; url: string; pageUrl?: string };
  /** Job pages its sitemaps or listings list (up to the collection cap) */
  jobPages: number;
  /** Pages opened, and those carrying JobPosting markup */
  pagesRead: number;
  withMarkup: number;
  /** Postings on the pages read: all, in India, and in India posted within 45 days */
  postings: number;
  india: number;
  freshIndia: number;
  /** India jobs across every job page, scaled from the pages read when not all were */
  indiaEstimate: number;
  freshIndiaEstimate: number;
  /** The hiring organisation the markup names */
  employer: string | null;
}

/** The careers-site reader: a JSON-LD source in sites mode, unless removed. */
export function careersSiteSource(): Promise<JobSource | null> {
  return prisma.jobSource.findFirst({
    where: {
      kind: JobSourceKind.JSONLD,
      status: { notIn: [JobSourceStatus.REMOVED, JobSourceStatus.PURGING] },
      config: { path: ['mode'], equals: 'sites' },
    },
    orderBy: { createdAt: 'asc' },
  });
}

/** A scope's hosts, whatever the path: where its sitemaps may be */
function hostsOf(scope: LinkScope): LinkScope {
  return { ...scope, pathPrefix: undefined };
}

/** Job-page URLs from a site's sitemaps (indexes followed, job-looking sitemaps first). */
async function jobPageUrls(
  http: IngestHttpClient,
  roots: string[],
  scope: LinkScope
): Promise<Array<{ url: string; sitemap: string }>> {
  const queue = [...roots];
  const seen = new Set<string>();
  const out: Array<{ url: string; sitemap: string }> = [];
  let reads = 0;
  while (queue.length && reads < MAX_SITEMAPS && out.length < MAX_URLS) {
    const jobish = queue.findIndex((u) => JOBISH_SITEMAP.test(u));
    const sitemap = queue.splice(Math.max(jobish, 0), 1)[0]!;
    if (seen.has(sitemap) || !inScope(sitemap, hostsOf(scope))) continue;
    seen.add(sitemap);
    reads++;
    const res = await http.request(sitemap, {
      accept: 'application/xml, text/xml;q=0.9, */*;q=0.5',
      maxBytes: 20 * 1024 * 1024,
      timeoutMs: 60_000,
    });
    if (res.outcome !== 'ok' || !res.body) continue;
    const isIndex = /<sitemapindex[\s>]/i.test(res.body.slice(0, 5000));
    await streamXmlItems(xmlChunks({ text: res.body }), isIndex ? 'sitemap' : 'url', (node) => {
      const loc = xmlGetter(node, 'loc');
      const url = typeof loc === 'string' ? loc.trim() : null;
      if (!url) return;
      if (isIndex) {
        if (queue.length < 200) queue.push(url);
        return;
      }
      if (out.length < MAX_URLS && inScope(url, scope) && JOB_PAGE_PATH.test(url)) {
        out.push({ url, sitemap });
      }
    });
  }
  return out;
}

/** The section a job page sits in: its path up to the first job segment ("/en/careers/"). */
function sectionOf(url: string): string | null {
  try {
    const path = new URL(url).pathname;
    const m = JOB_SECTION.exec(path);
    return m ? path.slice(0, m.index + m[0].length) : null;
  } catch {
    return null;
  }
}

/** Up to `n` items spread across a list: first, last and evenly between. */
function spread<T>(items: T[], n: number, skip: Set<T> = new Set()): T[] {
  const pool = items.filter((i) => !skip.has(i));
  if (pool.length <= n) return pool;
  const picks: T[] = [];
  for (let k = 0; k < n; k++) {
    const item = pool[Math.round((k * (pool.length - 1)) / Math.max(n - 1, 1))]!;
    if (!picks.includes(item)) picks.push(item);
  }
  return picks;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The job pages' pattern: the section, or the longer path the confirmed pages share. */
function patternFor(section: string, confirmed: string[]): string {
  let shared = section;
  if (confirmed.length >= 2) {
    const paths = confirmed.map((u) => new URL(u).pathname);
    let common = paths[0]!;
    for (const p of paths.slice(1)) {
      while (!p.startsWith(common)) common = common.slice(0, -1);
    }
    common = common.slice(0, common.lastIndexOf('/') + 1);
    if (common.length > section.length && common.startsWith(section)) shared = common;
  }
  return `^https?://[^/]+${escapeRegex(shared)}[^?#]*[a-z0-9]`;
}

async function readPage(
  http: IngestHttpClient,
  url: string
): Promise<{ url: string; html: string } | null> {
  const res = await http.request(url, {
    accept: 'text/html,application/xhtml+xml',
    maxBytes: 5 * 1024 * 1024,
    timeoutMs: 45_000,
  });
  if (res.outcome !== 'ok' || !res.body) return null;
  return { url: res.url || url, html: res.body };
}

/** What one job page holds: its postings' summaries, and whether they are markup */
interface PageRead {
  postings: JobPostingSummary[];
  markup: boolean;
}

/** A page's jobs: its markup, else (when allowed) the one role its content describes */
function jobsOn(page: { url: string; html: string }, pageText: boolean): PageRead {
  const markup = extractJobPostings(page.html, page.url);
  if (markup.length > 0 || !pageText) return { postings: markup, markup: true };
  const read = jobFromPageText(page.html, page.url);
  if (read.closed) return { postings: [], markup: false };
  // A page listing several roles (a location's openings), as the reader reads it
  const roles = rolesOnPage(page.html, page.url);
  if (roles.length < 2 && read.posting) {
    return { postings: [summarisePosting(read.posting)], markup: false };
  }
  return { postings: roles.map((r) => summarisePosting(r)), markup: false };
}

async function readJobs(
  http: IngestHttpClient,
  url: string,
  pageText: boolean
): Promise<PageRead | null> {
  const page = await readPage(http, url);
  return page ? jobsOn(page, pageText) : null;
}

/** India counts of the postings read; a posting naming no place counts for an Indian employer */
function counts(
  postings: JobPostingSummary[],
  indiaDefault: boolean
): { india: number; freshIndia: number } {
  const now = Date.now();
  const india = postings.filter(
    (p) => p.india || (indiaDefault && p.countries.length === 0 && p.places.length === 0)
  );
  const freshIndia = india.filter((p) => {
    const posted = Date.parse(p.datePosted ?? '');
    return Number.isFinite(posted) && now - posted <= FRESH_DAYS * 86_400_000;
  });
  return { india: india.length, freshIndia: freshIndia.length };
}

interface Confirmed {
  read: Map<string, PageRead>;
  extraction: 'markup' | 'page';
}

/**
 * Open a few of a list of job pages: markup on one of them confirms the list;
 * failing that, on the employer's own site, at least two reading as jobs from
 * their content. Then a few more are read to count the jobs.
 */
async function confirmJobPages(
  http: IngestHttpClient,
  urls: string[],
  own: boolean,
  hiringOrganisationNeeded: boolean
): Promise<Confirmed | null> {
  const read = new Map<string, PageRead>();
  for (const url of spread(urls, CONFIRM_PAGES)) {
    const page = await readJobs(http, url, own);
    if (page) read.set(url, page);
  }
  const pages = [...read.values()];
  const withMarkup = pages.filter((p) => p.markup && p.postings.length > 0);
  let extraction: 'markup' | 'page';
  if (withMarkup.length > 0) {
    if (
      hiringOrganisationNeeded &&
      !withMarkup.some((p) => p.postings.some((x) => x.hiringOrganization))
    ) {
      return null;
    }
    extraction = 'markup';
  } else {
    const fromText = pages.filter((p) => !p.markup && p.postings.length > 0).length;
    if (!own || fromText < Math.min(PAGE_TEXT_CONFIRMED, urls.length)) return null;
    extraction = 'page';
  }
  for (const url of spread(urls, COUNT_PAGES - read.size, new Set(read.keys()))) {
    const page = await readJobs(http, url, extraction === 'page');
    if (page) read.set(url, page);
  }
  return { read, extraction };
}

interface SiteContext {
  domain: string;
  careersUrl: string | null;
  careersPage: { url: string; html: string } | null;
  indiaDefault: boolean;
}

function finding(
  candidate: CareersSiteCandidate,
  site: SiteContext,
  parts: {
    via: CareersSiteFinding['via'];
    sitemapUrls?: string[];
    urlPattern?: string;
    listingUrls?: string[];
    extraction: 'markup' | 'page';
    jobPages: number;
    read: PageRead[];
    readJobPages: number;
    platform?: 'zoho';
    platformRef?: string;
  }
): CareersSiteFinding {
  const postings = parts.read.flatMap((p) => p.postings);
  const { india, freshIndia } = counts(postings, site.indiaDefault);
  const scale =
    parts.readJobPages >= parts.jobPages ? 1 : parts.jobPages / Math.max(parts.readJobPages, 1);
  return {
    boardKey: candidate.boardKey,
    domain:
      getDomain(candidate.scope.host ?? candidate.scope.domain ?? '')?.toLowerCase() ?? site.domain,
    own: candidate.own,
    via: parts.via,
    sitemapUrls: parts.sitemapUrls ?? [],
    urlPattern: parts.urlPattern,
    listingUrls: parts.listingUrls ?? [],
    extraction: parts.extraction,
    platform: parts.platform,
    platformRef: parts.platformRef,
    jobPages: parts.jobPages,
    pagesRead: parts.read.length,
    withMarkup: parts.read.filter((p) => p.markup && p.postings.length > 0).length,
    postings: postings.length,
    india,
    freshIndia,
    indiaEstimate: Math.round(india * scale),
    freshIndiaEstimate: Math.round(freshIndia * scale),
    employer: postings.find((p) => p.hiringOrganization)?.hiringOrganization ?? null,
  };
}

/** A careers site found by its sitemaps: their job pages, by section, the biggest first */
async function bySitemaps(
  http: IngestHttpClient,
  candidate: CareersSiteCandidate,
  site: SiteContext
): Promise<CareersSiteFinding | null> {
  const careersUrl = site.careersPage?.url ?? site.careersUrl;
  const roots = await siteSitemaps(http, { scope: candidate.scope, careersUrl });
  const pages = await jobPageUrls(http, roots, candidate.scope);
  if (pages.length === 0) return null;
  const sections = new Map<string, Array<{ url: string; sitemap: string }>>();
  for (const page of pages) {
    const section = sectionOf(page.url);
    if (!section) continue;
    const members = sections.get(section);
    if (members) members.push(page);
    else sections.set(section, [page]);
  }
  const ranked = [...sections.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 2);
  for (const [section, members] of ranked) {
    const urls = members.map((m) => m.url);
    const confirmed = await confirmJobPages(http, urls, candidate.own, !candidate.own);
    if (!confirmed) continue;
    const withJobs = [...confirmed.read.entries()]
      .filter(([, p]) => p.postings.length > 0)
      .map(([url]) => url);
    const urlPattern = patternFor(section, withJobs);
    const match = new RegExp(urlPattern, 'i');
    const inSection = members.filter((m) => match.test(m.url));
    const fromSitemaps = [...new Set(inSection.map((m) => m.sitemap))];
    return finding(candidate, site, {
      via: 'sitemap',
      // The job sitemaps themselves when the site has them, else where reading starts.
      sitemapUrls: (fromSitemaps.every((u) => JOBISH_SITEMAP.test(u)) ? fromSitemaps : roots).slice(
        0,
        20
      ),
      urlPattern,
      extraction: confirmed.extraction,
      jobPages: inSection.length,
      read: [...confirmed.read.values()],
      readJobPages: [...confirmed.read.keys()].filter((url) => match.test(url)).length,
    });
  }
  return null;
}

/** Links on a page to more of its jobs ("View all jobs", "Current openings"), inside a scope */
function openingsLinks(page: { url: string; html: string }, scope: LinkScope): string[] {
  const $ = cheerio.load(page.html);
  const out: string[] = [];
  for (const el of $('a[href]').toArray()) {
    const text = $(el).text().replace(/\s+/g, ' ').trim();
    if (!OPENINGS_TEXT.test(text)) continue;
    try {
      const url = new URL($(el).attr('href') ?? '', page.url).toString().split('#')[0]!;
      if (url !== page.url && inScope(url, scope) && !out.includes(url)) out.push(url);
    } catch {
      // not a URL
    }
  }
  return out.slice(0, 3);
}

/**
 * A careers site found by its listing: the careers page (or the ATS's job
 * list), and one page onward from it, read for links to job pages; or, when
 * the listing links to none, for jobs it holds itself as markup.
 */
async function byListing(
  http: IngestHttpClient,
  candidate: CareersSiteCandidate,
  site: SiteContext
): Promise<CareersSiteFinding | null> {
  const starts = candidate.listingUrls?.length
    ? candidate.listingUrls
    : site.careersPage && inScope(site.careersPage.url, candidate.scope)
      ? [site.careersPage.url]
      : [];
  const queue = [...starts];
  const seen = new Set<string>();
  for (let n = 0; queue.length && n < LISTING_PAGES; n++) {
    const url = queue.shift()!;
    if (seen.has(url)) {
      n--;
      continue;
    }
    seen.add(url);
    const page =
      site.careersPage && url === site.careersPage.url
        ? site.careersPage
        : await readPage(http, url);
    if (!page) continue;
    // Its "View openings" links, read next unless this page's own links are the jobs
    for (const next of openingsLinks(page, candidate.scope)) {
      if (!seen.has(next) && !queue.includes(next)) queue.push(next);
    }
    const jobs = jobLinks(page.html, page.url, candidate.scope).jobs;
    if (jobs.length > 0) {
      const confirmed = await confirmJobPages(http, jobs, candidate.own, !candidate.own);
      if (!confirmed) continue;
      return finding(candidate, site, {
        via: 'listing',
        listingUrls: [url],
        extraction: confirmed.extraction,
        jobPages: jobs.length,
        read: [...confirmed.read.values()],
        readJobPages: confirmed.read.size,
      });
    }
    // The listing holds its jobs itself, as markup
    const own = jobsOn(page, false);
    if (
      own.postings.length > 0 &&
      (candidate.own || own.postings.some((p) => p.hiringOrganization))
    ) {
      return finding(candidate, site, {
        via: 'listing',
        listingUrls: [url],
        extraction: 'markup',
        jobPages: own.postings.length,
        read: [own],
        readJobPages: own.postings.length,
      });
    }
    // …or as roles listed one after another (the employer's own page only)
    if (candidate.own) {
      const roles = rolesOnPage(page.html, page.url).map((p) => summarisePosting(p));
      if (roles.length > 0) {
        return finding(candidate, site, {
          via: 'listing',
          listingUrls: [url],
          extraction: 'page',
          jobPages: roles.length,
          read: [{ postings: roles, markup: false }],
          readJobPages: roles.length,
        });
      }
    }
  }
  return null;
}

/** India counts of raw items (a platform's list, a feed): an item naming no place counts for an Indian employer */
function rawCounts(items: RawJob[], indiaDefault: boolean): { india: number; freshIndia: number } {
  const now = Date.now();
  const india = items.filter((j) => {
    const locs = j.fields.locations ?? [];
    const named = locs.some((l) => l.city || l.region || l.country || l.text);
    return named
      ? isIndiaJob({
          countries: locs.map((l) => l.country ?? null),
          texts: locs.map((l) => l.text ?? [l.city, l.region].filter(Boolean).join(', ')),
        })
      : indiaDefault;
  });
  const freshIndia = india.filter((j) => {
    const posted = Date.parse(String(j.fields.postedAt ?? ''));
    return Number.isFinite(posted) && now - posted <= FRESH_DAYS * 86_400_000;
  });
  return { india: india.length, freshIndia: freshIndia.length };
}

/** A finding read whole from one list (a platform's, a feed, the site's data): every job counted */
function wholeFinding(
  site: SiteContext,
  parts: {
    boardKey: string;
    via: 'platform' | 'feed' | 'data';
    jobs: number;
    india: number;
    freshIndia: number;
    employer?: string | null;
    platform?: 'zoho';
    platformRef?: string;
    feedUrls?: string[];
    dataSource?: CareersSiteFinding['dataSource'];
  }
): CareersSiteFinding {
  return {
    boardKey: parts.boardKey,
    domain: site.domain,
    own: true,
    via: parts.via,
    sitemapUrls: [],
    listingUrls: [],
    extraction: 'markup',
    platform: parts.platform,
    platformRef: parts.platformRef,
    feedUrls: parts.feedUrls,
    dataSource: parts.dataSource,
    jobPages: parts.jobs,
    pagesRead: 1,
    withMarkup: 0,
    postings: parts.jobs,
    india: parts.india,
    freshIndia: parts.freshIndia,
    indiaEstimate: parts.india,
    freshIndiaEstimate: parts.freshIndia,
    employer: parts.employer ?? null,
  };
}

/** Zoho Recruit portal addresses: /jobs/{portal}/{id}/… (a job's), or /jobs/{portal} */
const ZOHO_JOB_PATH = /^\/jobs\/([^/?#]+)\/\d{10,}(\/|$)/;
const ZOHO_PORTAL_PATH = /^\/jobs\/([A-Za-z][\w-]*)\/?$/;

/**
 * A Zoho Recruit careers portal on a host of the employer's own (Solverminds'
 * careers.solverminds.com, Torq's careers.torqcommodities.com): the careers
 * page is one, or links to one. The page must carry Zoho's openings.
 */
async function zohoPortal(
  http: IngestHttpClient,
  site: SiteContext
): Promise<CareersSiteFinding | null> {
  const careers = site.careersPage;
  if (!careers) return null;
  let portalPage: { url: string; html: string } | null = null;
  let portal: string | undefined;
  if (hasZohoOpenings(careers.html)) {
    portalPage = careers;
    portal = /^\/jobs\/([^/?#]+)/.exec(new URL(careers.url).pathname)?.[1];
  } else {
    const $ = cheerio.load(careers.html);
    for (const el of $('a[href]').toArray()) {
      let url: URL;
      try {
        url = new URL($(el).attr('href') ?? '', careers.url);
      } catch {
        continue;
      }
      if (!/^https?:$/.test(url.protocol) || /zohorecruit\./i.test(url.hostname)) continue;
      const m = ZOHO_JOB_PATH.exec(url.pathname) ?? ZOHO_PORTAL_PATH.exec(url.pathname);
      if (!m) continue;
      portal = m[1];
      portalPage = await readPage(http, `${url.origin}/jobs/${portal}`);
      break;
    }
    if (!portalPage || !hasZohoOpenings(portalPage.html)) return null;
  }
  const host = new URL(portalPage.url).hostname.toLowerCase();
  const name = portal ? decodeURIComponent(portal) : 'Careers';
  let jobs: RawJob[];
  try {
    jobs = zohoRawJobs(portalPage.html, host, name);
  } catch {
    return null;
  }
  if (jobs.length === 0) return null;
  return wholeFinding(site, {
    boardKey: host,
    via: 'platform',
    jobs: jobs.length,
    ...rawCounts(jobs, site.indiaDefault),
    platform: 'zoho',
    platformRef: name,
  });
}

/** The job feeds a careers page names, each read once: the first that lists jobs */
async function byFeeds(
  http: IngestHttpClient,
  site: SiteContext
): Promise<CareersSiteFinding | null> {
  const careers = site.careersPage;
  if (!careers) return null;
  for (const url of jobFeedLinks(careers.html, careers.url).slice(0, 3)) {
    const res = await http.request(url, {
      accept:
        'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5',
      maxBytes: 10 * 1024 * 1024,
      timeoutMs: 60_000,
    });
    if (res.outcome !== 'ok' || !res.body) continue;
    const read = await jobsFromFeed(res.body, url).catch(() => null);
    if (!read?.jobFeed || read.items.length === 0) continue;
    return wholeFinding(site, {
      boardKey: new URL(url).hostname.toLowerCase().replace(/^www\./, ''),
      via: 'feed',
      jobs: read.items.length,
      ...rawCounts(read.items, site.indiaDefault),
      feedUrls: [url],
    });
  }
  return null;
}

/** A data finding: its jobs, as postings, counted */
function dataFinding(
  site: SiteContext,
  list: JobList,
  dataSource: NonNullable<CareersSiteFinding['dataSource']>
): CareersSiteFinding {
  const listUrl = dataSource.pageUrl ?? site.careersPage?.url ?? dataSource.url;
  const summaries = list.items.map((raw) => summarisePosting(postingFromData(raw, listUrl)));
  const { india, freshIndia } = counts(summaries, site.indiaDefault);
  return wholeFinding(site, {
    boardKey: new URL(listUrl).hostname.toLowerCase().replace(/^www\./, ''),
    via: 'data',
    jobs: list.items.length,
    india,
    freshIndia,
    dataSource,
  });
}

async function readJson(http: IngestHttpClient, url: string): Promise<unknown> {
  const res = await http.request(url, {
    accept: 'application/json, application/vnd.api+json;q=0.9',
    maxBytes: 10 * 1024 * 1024,
    timeoutMs: 45_000,
  });
  if (res.outcome !== 'ok' || !res.body) return undefined;
  try {
    return JSON.parse(res.body) as unknown;
  } catch {
    return undefined;
  }
}

/** Content types that hold jobs, by their name */
const JOB_TYPE = /job|vacanc|opening|position|requisition|recruit|career/i;
/** …and those that hold a careers site's other pages */
const NOT_JOB_TYPE =
  /^(page|post|attachment|nav_menu_item|wp_block|wp_template)$|page|question|choice|path|banner|faq|testimonial|blog|article|story|news|event|benefit|culture|team/i;

/**
 * A WordPress careers site's content type of jobs (`/wp-json/wp/v2/types`):
 * the WP Job Openings plugin's `awsm_job_openings`, WP Job Manager's
 * `job_listing`, a theme's `jobs` or `current-opening`.
 */
async function byWordPress(
  http: IngestHttpClient,
  site: SiteContext
): Promise<CareersSiteFinding | null> {
  const careers = site.careersPage;
  if (!careers) return null;
  const $ = cheerio.load(careers.html);
  const api = $('link[rel="https://api.w.org/"]').attr('href');
  if (!api) return null;
  let base: string;
  try {
    base = new URL(api.replace(/\/?$/, '/'), careers.url).toString();
  } catch {
    return null;
  }
  const types = await readJson(http, `${base}wp/v2/types`);
  if (!types || typeof types !== 'object') return null;
  const jobTypes = Object.values(types as Record<string, unknown>)
    .map((t) => (t && typeof t === 'object' ? (t as Record<string, unknown>) : {}))
    .filter((t) => typeof t.rest_base === 'string' && typeof t.slug === 'string')
    .filter((t) => {
      const name = `${String(t.slug)} ${String(t.rest_base)} ${typeof t.name === 'string' ? t.name : ''}`;
      return JOB_TYPE.test(name) && !NOT_JOB_TYPE.test(String(t.slug));
    })
    .slice(0, 2);
  for (const type of jobTypes) {
    const url = `${base}wp/v2/${String(type.rest_base)}`;
    const items = await readJson(http, `${url}?per_page=100`);
    const list = Array.isArray(items) ? jobsInJson(items, { trusted: true }) : null;
    if (list && list.items.length > 0) {
      return dataFinding(site, list, { kind: 'wp', url, pageUrl: careers.url });
    }
  }
  return null;
}

/** A Drupal careers site's content type of jobs (`/jsonapi`), on a host its careers page names */
async function byDrupal(
  http: IngestHttpClient,
  site: SiteContext
): Promise<CareersSiteFinding | null> {
  const careers = site.careersPage;
  if (!careers) return null;
  const origins = new Set<string>();
  for (const m of careers.html.matchAll(/https?:\/\/[a-z0-9.-]+\/jsonapi\//gi)) {
    try {
      const u = new URL(m[0]);
      if (getDomain(u.hostname)?.toLowerCase() === site.domain) {
        origins.add(`https://${u.hostname}`);
      }
    } catch {
      // not a URL
    }
  }
  for (const origin of [...origins].slice(0, 2)) {
    const index = await readJson(http, `${origin}/jsonapi`);
    const links =
      index && typeof index === 'object' ? (index as { links?: unknown }).links : undefined;
    if (!links || typeof links !== 'object') continue;
    const resources = Object.entries(links as Record<string, unknown>)
      .filter(
        ([name]) => /^node--/.test(name) && JOB_TYPE.test(name) && !NOT_JOB_TYPE.test(name.slice(6))
      )
      .slice(0, 2);
    for (const [, link] of resources) {
      const href = link && typeof link === 'object' ? (link as { href?: unknown }).href : undefined;
      if (typeof href !== 'string') continue;
      const doc = await readJson(http, href);
      const data = doc && typeof doc === 'object' ? (doc as { data?: unknown }).data : undefined;
      const list = Array.isArray(data) ? jobsInJson(data, { trusted: true }) : null;
      if (list && list.items.length > 0) {
        return dataFinding(site, list, { kind: 'jsonapi', url: href, pageUrl: careers.url });
      }
    }
  }
  return null;
}

/** Jobs a careers page writes into itself as JSON (`__NEXT_DATA__`, a state object) */
function byPageData(site: SiteContext): CareersSiteFinding | null {
  const careers = site.careersPage;
  if (!careers) return null;
  const best = jsonInPage(careers.html)
    .map((data) => jobsInJson(data))
    .filter((l): l is JobList => Boolean(l))
    .sort((a, b) => b.items.length - a.items.length)[0];
  return best ? dataFinding(site, best, { kind: 'inline', url: careers.url }) : null;
}

/** The JSON addresses a careers page's script files name (fingerprint.ts), read once each */
async function byEndpoints(
  http: IngestHttpClient,
  site: SiteContext,
  endpoints: string[]
): Promise<CareersSiteFinding | null> {
  for (const url of endpoints.slice(0, 5)) {
    const data = await readJson(http, url);
    if (data === undefined) continue;
    const list = jobsInJson(data, { context: JOB_TYPE.test(new URL(url).pathname) });
    if (list && list.items.length > 0) {
      return dataFinding(site, list, {
        kind: 'json',
        url,
        ...(site.careersPage ? { pageUrl: site.careersPage.url } : {}),
      });
    }
  }
  return null;
}

/**
 * Whether an employer's website has a careers site the careers-site reader
 * can read, and what discovery saw there. Null when it has none: no job pages
 * listed in a sitemap or on its careers page, or none reading as a job.
 * `careersPage` is the page the website check read (no second request);
 * `dataEndpoints` the JSON addresses its script files name; `atsHosts` the
 * employer's accounts on ATSs the engine has no reader for, tried last.
 * `indiaDefault`: the employer is Indian, so a job naming no place counts as
 * India's (the pipeline decides each job's place).
 */
export async function findCareersSite(
  http: IngestHttpClient,
  site: {
    website: string;
    careersUrl?: string | null;
    careersPage?: { url: string; html: string } | null;
    dataEndpoints?: string[];
    atsHosts?: CareersSiteCandidate[];
    indiaDefault?: boolean;
  }
): Promise<CareersSiteFinding | null> {
  let domain: string | null;
  try {
    domain = getDomain(new URL(site.website).hostname)?.toLowerCase() ?? null;
  } catch {
    return null;
  }
  if (!domain) return null;
  const context: SiteContext = {
    domain,
    careersUrl: site.careersUrl ?? null,
    careersPage: site.careersPage ?? null,
    indiaDefault: site.indiaDefault ?? false,
  };
  // Whole lists first: one request a run, and a job no longer listed closes
  const whole =
    (await zohoPortal(http, context)) ??
    (await byFeeds(http, context)) ??
    (await byWordPress(http, context)) ??
    (await byDrupal(http, context)) ??
    byPageData(context) ??
    (await byEndpoints(http, context, site.dataEndpoints ?? []));
  if (whole) return whole;

  const candidates: CareersSiteCandidate[] = [];
  const careersAt = site.careersPage?.url ?? site.careersUrl;
  if (careersAt) {
    try {
      const host = new URL(careersAt).hostname.toLowerCase().replace(/^www\./, '');
      const hostDomain = getDomain(host)?.toLowerCase();
      if (hostDomain && host !== hostDomain) {
        // careers.asianpaints.com; careers.accor.com for a Novotel
        candidates.push({ boardKey: host, scope: { host }, own: hostDomain === domain });
      } else if (hostDomain && hostDomain !== domain) {
        candidates.push({ boardKey: hostDomain, scope: { domain: hostDomain }, own: false });
      }
    } catch {
      // not a URL
    }
  }
  candidates.push({ boardKey: domain, scope: { domain }, own: true });
  candidates.push(...(site.atsHosts ?? []));
  for (const candidate of candidates) {
    const found =
      (candidate.sitemaps === false ? null : await bySitemaps(http, candidate, context)) ??
      (await byListing(http, candidate, context));
    if (found) return found;
  }
  return null;
}
