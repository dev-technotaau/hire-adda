import { getDomain } from 'tldts';
import { JobSourceKind, JobSourceStatus, type JobSource } from '@prisma/client';
import { prisma } from '../../config/prisma';
import type { IngestHttpClient } from '../http/client';
import { extractJobPostings, type JobPostingSummary } from '../extract/jobposting-jsonld';
import { JOB_PAGE_PATH, JOB_SECTION, siteSitemaps } from '../connectors/jsonld';
import { streamXmlItems, xmlChunks, xmlGetter } from '../mediums/xml';

/**
 * Employers' own careers sites for board discovery (owner decision D31)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A careers site counts when its job pages carry the schema.org JobPosting
 * markup employers publish for Google. Its sitemaps (the robots.txt Sitemap
 * lines, else /sitemap.xml) are read for job-page URLs, a few of the pages
 * are opened, and a JobPosting on one of them makes the site a candidate
 * board of the careers-site reader, with the sitemaps and the job-page
 * pattern it was found by. Only the markup is read, never the page (D25);
 * every request is robots-checked and paced by the engine's HTTP client.
 */

/** Sitemap documents read per site, job-looking ones first */
const MAX_SITEMAPS = 8;
/** Job-page URLs collected per site */
const MAX_URLS = 2_000;
/** Pages opened to confirm the markup (per section), and in all to count the jobs */
const CONFIRM_PAGES = 3;
const COUNT_PAGES = 20;
const FRESH_DAYS = 45;
const JOBISH_SITEMAP = /(job|career|vacanc|position|opening|requisition)/i;

export interface CareersSiteFinding {
  domain: string;
  /** The sitemaps its job pages are listed in */
  sitemapUrls: string[];
  /** A pattern matching its job pages: the path they share */
  urlPattern: string;
  /** Job pages its sitemaps list (up to the collection cap) */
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

function onDomain(url: string, domain: string): boolean {
  try {
    return getDomain(new URL(url).hostname)?.toLowerCase() === domain;
  } catch {
    return false;
  }
}

/** Job-page URLs from a site's sitemaps (indexes followed, job-looking sitemaps first). */
async function jobPageUrls(
  http: IngestHttpClient,
  roots: string[],
  domain: string
): Promise<Array<{ url: string; sitemap: string }>> {
  const queue = [...roots];
  const seen = new Set<string>();
  const out: Array<{ url: string; sitemap: string }> = [];
  let reads = 0;
  while (queue.length && reads < MAX_SITEMAPS && out.length < MAX_URLS) {
    const jobish = queue.findIndex((u) => JOBISH_SITEMAP.test(u));
    const sitemap = queue.splice(Math.max(jobish, 0), 1)[0]!;
    if (seen.has(sitemap) || !onDomain(sitemap, domain)) continue;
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
      if (out.length < MAX_URLS && onDomain(url, domain) && JOB_PAGE_PATH.test(url)) {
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

async function postingsOn(
  http: IngestHttpClient,
  url: string
): Promise<JobPostingSummary[] | null> {
  const res = await http.request(url, {
    accept: 'text/html,application/xhtml+xml',
    maxBytes: 5 * 1024 * 1024,
    timeoutMs: 45_000,
  });
  if (res.outcome !== 'ok' || !res.body) return null;
  return extractJobPostings(res.body);
}

/**
 * Whether an employer's website has a careers site the JSON-LD reader can
 * read, and what discovery saw there. Null when it has none (no sitemap, no
 * job pages in it, or none carrying the markup).
 */
export async function findCareersSite(
  http: IngestHttpClient,
  site: { website: string; careersUrl?: string | null }
): Promise<CareersSiteFinding | null> {
  let domain: string | null;
  try {
    domain = getDomain(new URL(site.website).hostname)?.toLowerCase() ?? null;
  } catch {
    return null;
  }
  if (!domain) return null;
  const roots = await siteSitemaps(http, { domain, careersUrl: site.careersUrl });
  const pages = await jobPageUrls(http, roots, domain);
  if (pages.length === 0) return null;

  // The biggest sections first: a careers site's job pages share one.
  const sections = new Map<string, Array<{ url: string; sitemap: string }>>();
  for (const page of pages) {
    const section = sectionOf(page.url);
    if (!section) continue;
    const members = sections.get(section);
    if (members) members.push(page);
    else sections.set(section, [page]);
  }
  const ranked = [...sections.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 2);
  const now = Date.now();
  for (const [section, members] of ranked) {
    const urls = members.map((m) => m.url);
    const read = new Map<string, JobPostingSummary[]>();
    for (const url of spread(urls, CONFIRM_PAGES)) {
      const postings = await postingsOn(http, url);
      if (postings) read.set(url, postings);
    }
    if (![...read.values()].some((p) => p.length > 0)) continue;
    // Found: read a few more of its pages to count the jobs.
    for (const url of spread(urls, COUNT_PAGES - read.size, new Set(read.keys()))) {
      const postings = await postingsOn(http, url);
      if (postings) read.set(url, postings);
    }
    const confirmed = [...read.entries()].filter(([, p]) => p.length > 0).map(([url]) => url);
    const urlPattern = patternFor(section, confirmed);
    const match = new RegExp(urlPattern, 'i');
    const inSection = members.filter((m) => match.test(m.url));
    const postings = [...read.values()].flat();
    const india = postings.filter((p) => p.india);
    const freshIndia = india.filter((p) => {
      const posted = Date.parse(p.datePosted ?? '');
      return Number.isFinite(posted) && now - posted <= FRESH_DAYS * 86_400_000;
    });
    // Scaled from the job pages read to every job page the sitemaps list.
    const readJobPages = [...read.keys()].filter((url) => match.test(url)).length;
    const scale =
      readJobPages >= inSection.length ? 1 : inSection.length / Math.max(readJobPages, 1);
    const fromSitemaps = [...new Set(inSection.map((m) => m.sitemap))];
    return {
      domain,
      // The job sitemaps themselves when the site has them, else where reading starts.
      sitemapUrls: (fromSitemaps.every((u) => JOBISH_SITEMAP.test(u)) ? fromSitemaps : roots).slice(
        0,
        20
      ),
      urlPattern,
      jobPages: inSection.length,
      pagesRead: read.size,
      withMarkup: confirmed.length,
      postings: postings.length,
      india: india.length,
      freshIndia: freshIndia.length,
      indiaEstimate: Math.round(india.length * scale),
      freshIndiaEstimate: Math.round(freshIndia.length * scale),
      employer: postings.find((p) => p.hiringOrganization)?.hiringOrganization ?? null,
    };
  }
  return null;
}
