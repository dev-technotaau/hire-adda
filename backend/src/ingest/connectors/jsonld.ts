import { getDomain } from 'tldts';
import { z } from 'zod';
import { JobSourceKind, JobSourceMedium } from '@prisma/client';
import type { RawJob } from '../types';
import { extractJobPostingNodes } from '../extract/jobposting-jsonld';
import { jobFromPageText } from '../extract/job-page-text';
import { rolesOnPage } from '../extract/job-roles-inline';
import { jobsFromFeed } from '../extract/job-feed';
import { jobsInJson, jsonInPage, postingFromData } from '../extract/job-data';
import { inScope, jobLinks, type LinkScope } from '../discovery/job-links';
import { placeVerdict } from '../geo/india-location';
import { isHeld } from '../http/held';
import { JOBPOSTING_JSON_MAP, jsonGetter, mapItem } from '../mediums/field-map';
import { streamXmlItems, xmlChunks, xmlGetter } from '../mediums/xml';
import { AUTH_CREDENTIAL_FIELDS, authConfigSchema, authParts, withQuery } from '../mediums/auth';
import { readPlatformBoard } from './careers-platforms';
import {
  FetchError,
  arr,
  failFrom,
  obj,
  sampleOf,
  type FetchContext,
  type SourceConnector,
} from './types';

/**
 * schema.org JobPosting: careers-site sitemaps and JSON feeds
 * (medium SITEMAP_JSONLD; free-routes §9.2, §6.1, §4.6)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Sitemap mode (the JSON-LD careers-site reader, D21): allow-listed domains
 * only, added per employer, consent first. The sitemap lists job pages; each
 * page is read for its JobPosting JSON-LD, the markup employers publish for
 * Google. A page without it is skipped (D25).
 * Sites mode (D31): the source reads one board per employer careers site,
 * found by discovery or added by hand, listed by default like a public-API
 * board. A board's job pages come from its sitemaps (its own, else those its
 * robots.txt lists, else /sitemap.xml) and its job-page pattern, or from the
 * pages listing its jobs (`listingUrls`). Each page is read for its JobPosting
 * in any form (JSON-LD, microdata, RDFa) and, on a board set to `page`, for the
 * job its own content describes when it carries none (owner decision, 19 Nov
 * 2026: "whichever format they use"; extract/job-page-text.ts). A job closes
 * when its own page says so, never by absence: a sitemap may be partial. A
 * listing that lists its roles itself, one after another with no page each, is
 * read for them on a `page` board (extract/job-roles-inline.ts). A board can
 * instead read, whole, so that a job no longer listed closes: a careers
 * platform's public list of the employer's jobs (Keka, Zoho Recruit, Taleo;
 * connectors/careers-platforms.ts), the job feeds the site publishes
 * (`feedUrls`: RSS, Atom, Indeed-style XML; extract/job-feed.ts), or the job
 * data the site serves itself (`dataSource`: its own JSON, a WordPress or
 * Drupal content type of jobs, or JSON in its page; extract/job-data.ts).
 * Feed mode (R3 pull feeds): a JSON document of JobPosting objects.
 * The same reader serves Workday careers sites (WORKDAY_SITEMAP, D7).
 */

export const jsonLdConfigSchema = z
  .object({
    /** sitemap: one site; sites: one board per careers site (D31); feed: a JSON feed */
    mode: z.enum(['sitemap', 'feed', 'sites']).default('sitemap'),
    /** Sitemap mode: sitemap or sitemap-index URLs on the allowed domains */
    sitemapUrls: z.array(z.string().url()).max(20).default([]),
    /** Only page URLs matching this pattern are read (e.g. "/jobs/") */
    urlPattern: z.string().max(300).optional(),
    /** The domains this source may read (sitemap mode); never discovered */
    allowedDomains: z.array(z.string().trim().min(3).max(200)).max(50).default([]),
    /** Robots and terms review done per domain (§9.2): the date it was recorded */
    termsReviewedAt: z.string().optional(),
    /** Feed mode: a JSON array of JobPosting, or an object holding one */
    feedUrl: z.string().url().optional(),
    itemsPath: z.string().max(200).default('$'),
    /** Pages read per run at most (a sitemap can be huge); per board in sites mode */
    maxPages: z.number().int().min(1).max(20_000).default(2_000),
    /** Sites mode: the careers site a connection test reads (its domain) */
    testBoardKey: z.string().max(200).optional(),
    auth: authConfigSchema,
  })
  .passthrough();

export type JsonLdConfig = z.infer<typeof jsonLdConfigSchema>;

/** A careers-site board's settings (sites mode): where its job pages are listed. */
export const careersSiteBoardSchema = z
  .object({
    /** The site's sitemaps; empty: those its robots.txt lists, else /sitemap.xml */
    sitemapUrls: z.array(z.string().url()).max(20).default([]),
    /** Only page URLs matching this pattern are job pages; empty: the usual job paths */
    urlPattern: z.string().max(300).optional(),
    /**
     * Pages that list the jobs, each linking to a job's own page (a site with no
     * sitemap of its jobs). Read with their next pages; their sitemaps only when
     * `sitemapUrls` names them.
     */
    listingUrls: z.array(z.string().url()).max(10).default([]),
    /**
     * How a job page is read: `markup`, its JobPosting in any form; `page`, its
     * own content too when it carries none (extract/job-page-text.ts).
     */
    extraction: z.enum(['markup', 'page']).default('markup'),
    /** A careers platform whose public list of the employer's jobs is read instead */
    platform: z.enum(['keka', 'zoho', 'taleo']).optional(),
    /**
     * The platform's id for that list: Keka's portal id, Zoho's careers portal,
     * Taleo's `{career section}|{portal id}`
     */
    platformRef: z.string().max(200).optional(),
    /** Discovery's count of a platform board: its list alone, not each job's page */
    listOnly: z.boolean().optional(),
    /** Job feeds the site publishes (RSS, Atom, Indeed-style XML), read whole */
    feedUrls: z.array(z.string().url()).max(5).default([]),
    /** Job data the site serves itself, read whole */
    dataSource: z
      .object({
        /**
         * `json`: its own JSON; `wp`: a WordPress content type of jobs
         * (`…/wp-json/wp/v2/{type}`); `jsonapi`: a Drupal one (`…/jsonapi/node/{type}`);
         * `inline`: JSON written into its careers page (`url`)
         */
        kind: z.enum(['json', 'wp', 'jsonapi', 'inline']),
        url: z.string().url(),
        /** The page that lists these jobs: their address when the data gives none */
        pageUrl: z.string().url().optional(),
      })
      .optional(),
  })
  .passthrough();

export type CareersSiteBoard = z.infer<typeof careersSiteBoardSchema>;

/**
 * Where a careers-site board's pages may be, by its key: a registrable domain
 * (or its www host) reaches every host of the domain ("bergerpaints.com"); any
 * other host only itself ("careers.asianpaints.com"); a host and a path only
 * the pages under that path ("jobs.jobvite.com/aryaka").
 */
export function boardScope(boardKey: string): LinkScope {
  const key = boardKey
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/+$/, '');
  const slash = key.indexOf('/');
  if (slash > 0) return { host: key.slice(0, slash), pathPrefix: `${key.slice(slash)}/` };
  const domain = getDomain(key);
  if (!domain || domain === key.replace(/^www\./, '')) return { domain: domain ?? key };
  return { host: key };
}

/** The host a scope's pages start from: its host, else its domain */
export function scopeHome(scope: LinkScope): string {
  return (scope.host ?? scope.domain ?? '').replace(/^www\./, '');
}

const JOB_SEGMENT =
  '(jobs?|careers?|vacanc(y|ies)|openings?|positions?|requisitions?|opportunit(y|ies)|join-?us)';
/** The path segment a careers site's job pages sit under ("/careers/", "/jobs/"…). */
export const JOB_SECTION = new RegExp(`/${JOB_SEGMENT}/`, 'i');
/** Job-page paths most careers sites use, for a board without a pattern of its own. */
export const JOB_PAGE_PATH = new RegExp(`/${JOB_SEGMENT}/[^?#]*[a-z0-9]`, 'i');

function allowed(url: string, domains: string[]): boolean {
  const domain = getDomain(url)?.toLowerCase();
  return Boolean(domain && domains.some((d) => (getDomain(d) ?? d).toLowerCase() === domain));
}

function urlPatternOf(pattern: string): RegExp {
  try {
    return new RegExp(pattern, 'i');
  } catch {
    throw new FetchError('The URL pattern is not a valid regular expression', 'config');
  }
}

/** A scope's hosts, whatever the path: where its sitemaps may be */
function hostsOf(scope: LinkScope): LinkScope {
  return { ...scope, pathPrefix: undefined };
}

/**
 * A careers site's sitemaps: the board's own; else the Sitemap lines in the
 * robots.txt of its careers page's host and of its own host or domain; else
 * /sitemap.xml. Only sitemaps inside the board's reach (boardScope).
 */
export async function siteSitemaps(
  http: FetchContext['http'],
  site: { scope: LinkScope; careersUrl?: string | null },
  own: string[] = []
): Promise<string[]> {
  if (own.length) return own;
  const hosts = hostsOf(site.scope);
  const origins = new Set<string>();
  if (site.careersUrl) {
    try {
      const careers = new URL(site.careersUrl);
      if (inScope(careers.toString(), hosts)) origins.add(careers.origin);
    } catch {
      // not a URL
    }
  }
  origins.add(`https://${scopeHome(site.scope)}`);
  const listed: string[] = [];
  for (const origin of origins) {
    for (const url of await http.sitemaps(origin)) {
      if (inScope(url, hosts) && !listed.includes(url)) listed.push(url);
    }
  }
  return listed.length ? listed.slice(0, 20) : [`https://${scopeHome(site.scope)}/sitemap.xml`];
}

/**
 * Job page URLs from sitemaps (following sitemap indexes one level deep):
 * pages on the allowed domains (sitemap mode) or inside a board's reach
 * (sites mode).
 */
export async function sitemapUrls(
  ctx: FetchContext,
  roots: string[],
  opts: { domains?: string[]; scope?: LinkScope; pattern?: RegExp; max: number }
): Promise<Array<{ url: string; lastmod: string | null }>> {
  const scope = opts.scope;
  const sitemapAllowed = (url: string) =>
    scope ? inScope(url, hostsOf(scope)) : allowed(url, opts.domains ?? []);
  const pageAllowed = (url: string) =>
    scope ? inScope(url, scope) : allowed(url, opts.domains ?? []);
  const out: Array<{ url: string; lastmod: string | null }> = [];
  const queue = [...roots];
  const seen = new Set<string>();
  while (queue.length && out.length < opts.max) {
    const sitemap = queue.shift()!;
    if (seen.has(sitemap) || !sitemapAllowed(sitemap)) continue;
    seen.add(sitemap);
    const res = await ctx.http.request(sitemap, {
      accept: 'application/xml, text/xml;q=0.9, */*;q=0.5',
      maxBytes: 50 * 1024 * 1024,
      timeoutMs: 120_000,
      ratePerMinute: ctx.ratePerMinute,
    });
    ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
    if (res.outcome !== 'ok') failFrom(res, `Sitemap ${sitemap}`);
    const isIndex = /<sitemapindex[\s>]/i.test(res.body.slice(0, 5000));
    await streamXmlItems(xmlChunks({ text: res.body }), isIndex ? 'sitemap' : 'url', (node) => {
      const loc = xmlGetter(node, 'loc');
      const url = typeof loc === 'string' ? loc.trim() : null;
      if (!url) return;
      if (isIndex) {
        if (seen.size < 50) queue.push(url);
        return;
      }
      if (!pageAllowed(url)) return;
      if (opts.pattern && !opts.pattern.test(url)) return;
      const lastmod = xmlGetter(node, 'lastmod');
      if (out.length < opts.max) {
        out.push({ url, lastmod: typeof lastmod === 'string' ? lastmod : null });
      }
    });
  }
  return out;
}

function titleSlug(title: string | null | undefined): string {
  return (title ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
}

/**
 * The jobs one page holds, as raw items: its JobPosting in any form (JSON-LD,
 * microdata, RDFa; one page may hold several), else, with `pageText`, the one
 * job its own content describes (extract/job-page-text.ts). 'gone': none, or
 * the page says its job closed. A posting with no id of its own takes its
 * page's address; one of several takes its own address, else the page's and
 * its title.
 */
export function jobsOnPage(
  html: string,
  url: string,
  opts: { pageText?: boolean; finalUrl?: string } = {}
): RawJob[] | 'gone' {
  let postings = extractJobPostingNodes(html, opts.finalUrl || url);
  if (postings.length === 0 && opts.pageText) {
    const read = jobFromPageText(html, url);
    if (!read.closed) {
      // A page listing several roles (a location's openings): each at its anchor
      const roles = rolesOnPage(html, url);
      if (roles.length >= 2) return rawFromPostings(roles, url, { ownAddress: true });
      if (read.posting) postings = [read.posting];
      else if (roles.length === 1) return rawFromPostings(roles, url, { ownAddress: true });
    }
  }
  if (postings.length === 0) return 'gone';
  return rawFromPostings(postings, url);
}

/**
 * JobPosting-shaped objects (markup, page content, a page's roles, a site's
 * data) as raw items. A posting with no id of its own takes its page's
 * address; one of several takes its own address, else the page's and its title.
 * A job read from its own page is that page's (`sourceUrl`, where its checks
 * read it); with `ownAddress`, a posting that names its own address is there
 * (a site's data names each job's page; a listed role is the page's anchor).
 */
export function rawFromPostings(
  postings: Array<Record<string, unknown>>,
  url: string,
  opts: { ownAddress?: boolean } = {}
): RawJob[] {
  const many = postings.length > 1;
  return postings.map((node) => {
    const postingUrl = typeof node.url === 'string' && node.url.trim() ? node.url.trim() : null;
    const keepOwn = Boolean(opts.ownAddress && postingUrl);
    const item = mapItem(node, JOBPOSTING_JSON_MAP, jsonGetter, keepOwn ? {} : { sourceUrl: url });
    const ownUrl = postingUrl && postingUrl !== url ? postingUrl : null;
    item.externalId =
      item.externalId ?? (many ? (ownUrl ?? `${url}#${titleSlug(item.fields.title)}`) : url);
    if (!item.fields.applyUrl) item.fields.applyUrl = item.fields.sourceUrl ?? url;
    const types = Array.isArray(node.jobLocationType)
      ? node.jobLocationType
      : [node.jobLocationType];
    const remote = types.some((t) => typeof t === 'string' && /telecommute/i.test(t));
    if (remote) item.fields.remote = true;
    return item;
  });
}

/** Read one job page into raw items (jobsOnPage); 'gone' for a page that is gone. */
export async function readJobPage(
  ctx: FetchContext,
  url: string,
  opts: { pageText?: boolean } = {}
): Promise<RawJob[] | 'gone'> {
  const res = await ctx.http.request(url, {
    accept: 'text/html,application/xhtml+xml',
    maxBytes: 5 * 1024 * 1024,
    timeoutMs: 60_000,
    ratePerMinute: ctx.ratePerMinute,
  });
  ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
  if (res.outcome === 'http_error' && (res.status === 404 || res.status === 410)) return 'gone';
  if (res.outcome !== 'ok') failFrom(res, `Job page ${url}`);
  return jobsOnPage(res.body, url, { pageText: opts.pageText, finalUrl: res.url });
}

/** Listing pages read per run at most: a listing's first page and its next pages */
export const MAX_LISTING_PAGES = 25;

function refused(res: { outcome: string; status: number }): boolean {
  return (
    res.outcome === 'challenge' ||
    res.outcome === 'robots_disallowed' ||
    (res.outcome === 'http_error' && res.status === 403)
  );
}

/**
 * The job pages a board's listing pages link to (discovery/job-links.ts), with
 * each listing's next pages, up to `pages` listing pages. A listing that links
 * to no job page may hold its jobs itself: as JobPosting markup, or, on a
 * `pageText` board, as roles listed one after another (job-roles-inline.ts).
 * Those come back as `postings`. A listing refusing us fails the run (the
 * circuit opens); so does a run where no listing page could be read. `whole`:
 * every listing page was read, none left for a later run.
 */
export async function listedJobPages(
  ctx: FetchContext,
  listingUrls: string[],
  opts: { scope: LinkScope; pattern?: RegExp; max: number; pages?: number; pageText?: boolean }
): Promise<{ jobs: string[]; postings: RawJob[]; read: number; whole: boolean }> {
  const queue = [...listingUrls];
  const seen = new Set<string>();
  const jobs = new Set<string>();
  const postings: RawJob[] = [];
  let read = 0;
  let firstFailure: Parameters<typeof failFrom>[0] | null = null;
  while (queue.length && seen.size < (opts.pages ?? MAX_LISTING_PAGES) && jobs.size < opts.max) {
    const url = queue.shift()!;
    if (seen.has(url)) continue;
    seen.add(url);
    const res = await ctx.http.request(url, {
      accept: 'text/html,application/xhtml+xml',
      maxBytes: 5 * 1024 * 1024,
      timeoutMs: 60_000,
      ratePerMinute: ctx.ratePerMinute,
    });
    ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
    if (res.outcome !== 'ok') {
      if (refused(res)) failFrom(res, `Job listing ${url}`);
      firstFailure ??= res;
      ctx.issue({
        stage: 'FETCH',
        code: 'PAGE_UNREADABLE',
        message: `Job listing ${url}: ${res.error ?? res.outcome}`,
        externalId: url,
      });
      continue;
    }
    read++;
    const found = jobLinks(res.body, res.url || url, opts.scope);
    const linked = found.jobs.filter((job) => !opts.pattern || opts.pattern.test(job));
    for (const job of linked) {
      if (jobs.size >= opts.max) break;
      jobs.add(job);
    }
    if (linked.length === 0) {
      const own = jobsOnPage(res.body, url, { finalUrl: res.url });
      if (own !== 'gone') postings.push(...own);
      else if (opts.pageText) {
        const roles = rolesOnPage(res.body, url);
        if (roles.length) postings.push(...rawFromPostings(roles, url, { ownAddress: true }));
      }
    }
    for (const next of found.more) {
      if (!seen.has(next) && !queue.includes(next)) queue.push(next);
    }
  }
  if (read === 0 && firstFailure) failFrom(firstFailure, `Job listing ${listingUrls[0]}`);
  const whole = !firstFailure && queue.length === 0 && jobs.size < opts.max;
  return { jobs: [...jobs], postings, read, whole };
}

/**
 * Pages a careers site that had no job in India at its last run is read for:
 * when they hold none either, the rest of its pages wait for the next run.
 */
export const QUIET_SAMPLE_PAGES = 300;

/**
 * Whether a job may be in India: anything but a place that is surely elsewhere
 * ("Irvine, CA, US"). A job that names no place counts, as the pipeline decides.
 */
export function mayBeInIndia(item: RawJob): boolean {
  const locations = item.fields.locations ?? [];
  if (locations.length === 0) return true;
  return locations.some((l) => {
    if (/^(in|ind|india)$/i.test((l.country ?? '').trim())) return true;
    const text = [l.text, l.city, l.region, l.country].filter(Boolean).join(', ');
    return placeVerdict(text) !== 'elsewhere';
  });
}

/**
 * A board on the job feeds its site publishes: each read whole (RSS, Atom,
 * Indeed-style XML). A feed that is no longer one, or no longer of jobs, fails
 * the run (nothing closes); one that lists nothing lists no open job.
 */
async function* readJobFeeds(ctx: FetchContext, feedUrls: string[]): AsyncIterable<RawJob> {
  for (const url of feedUrls) {
    const res = await ctx.http.request(url, {
      accept:
        'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5',
      maxBytes: 30 * 1024 * 1024,
      timeoutMs: 120_000,
      ratePerMinute: ctx.ratePerMinute,
    });
    ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
    if (res.outcome !== 'ok') failFrom(res, `Job feed ${url}`);
    const read = await jobsFromFeed(res.body, url);
    if (!read.feed) throw new FetchError(`${url} is not a feed`, 'parse_error');
    if (!read.jobFeed) throw new FetchError(`${url} no longer lists jobs`, 'parse_error');
    for (const item of read.items) yield item;
  }
  ctx.wholeListing?.();
}

/** Pages of a WordPress or Drupal content type read per run at most (100 a page) */
const SITE_DATA_PAGES = 10;

async function getJson(ctx: FetchContext, url: string, what: string): Promise<unknown> {
  const res = await ctx.http.request(url, {
    accept: 'application/json, application/vnd.api+json;q=0.9, */*;q=0.5',
    maxBytes: 20 * 1024 * 1024,
    timeoutMs: 90_000,
    ratePerMinute: ctx.ratePerMinute,
  });
  ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
  if (res.outcome !== 'ok') failFrom(res, what);
  try {
    return JSON.parse(res.body) as unknown;
  } catch {
    throw new FetchError(`${what} is not JSON`, 'parse_error');
  }
}

/**
 * The jobs a site's own data holds (careers-site board `dataSource`):
 *  - `wp`, `jsonapi`: a content type of jobs, page by page; every item with a
 *    title is a job, and an empty type lists no open job;
 *  - `json`, `inline`: data found to hold a job list (extract/job-data.ts);
 *    data that no longer does fails the run, so nothing closes.
 */
export async function siteDataJobs(
  ctx: FetchContext,
  source: NonNullable<CareersSiteBoard['dataSource']>
): Promise<Array<Record<string, unknown>>> {
  if (source.kind === 'wp') {
    const items: Array<Record<string, unknown>> = [];
    for (let page = 1; page <= SITE_DATA_PAGES; page++) {
      const url = `${source.url}${source.url.includes('?') ? '&' : '?'}per_page=100&page=${page}`;
      const res = await ctx.http.request(url, {
        accept: 'application/json',
        maxBytes: 20 * 1024 * 1024,
        timeoutMs: 90_000,
        ratePerMinute: ctx.ratePerMinute,
      });
      ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
      // WordPress answers 400 for a page past the last
      if (page > 1 && res.outcome === 'http_error' && res.status === 400) break;
      if (res.outcome !== 'ok') failFrom(res, `WordPress jobs ${source.url}`);
      let data: unknown;
      try {
        data = JSON.parse(res.body) as unknown;
      } catch {
        throw new FetchError(`WordPress jobs ${source.url} is not JSON`, 'parse_error');
      }
      if (!Array.isArray(data)) {
        throw new FetchError(`WordPress jobs ${source.url} is no list`, 'parse_error');
      }
      items.push(...(jobsInJson(data, { trusted: true })?.items ?? []));
      if (data.length < 100) break;
    }
    return items;
  }
  if (source.kind === 'jsonapi') {
    const items: Array<Record<string, unknown>> = [];
    let next: string | undefined = source.url;
    const origin = new URL(source.url).origin;
    for (let page = 0; next && page < SITE_DATA_PAGES; page++) {
      const doc = obj(await getJson(ctx, next, `Drupal jobs ${source.url}`));
      if (!Array.isArray(doc.data)) {
        throw new FetchError(`Drupal jobs ${source.url} is no list`, 'parse_error');
      }
      items.push(...(jobsInJson(doc.data, { trusted: true })?.items ?? []));
      const href = obj(obj(doc.links).next).href;
      next = typeof href === 'string' && href.startsWith(origin) ? href : undefined;
    }
    return items;
  }
  if (source.kind === 'json') {
    const found = jobsInJson(await getJson(ctx, source.url, `Job data ${source.url}`), {
      context: true,
    });
    if (!found) throw new FetchError(`${source.url} no longer holds a job list`, 'parse_error');
    return found.items;
  }
  const res = await ctx.http.request(source.url, {
    accept: 'text/html,application/xhtml+xml',
    maxBytes: 5 * 1024 * 1024,
    timeoutMs: 60_000,
    ratePerMinute: ctx.ratePerMinute,
  });
  ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
  if (res.outcome !== 'ok') failFrom(res, `Careers page ${source.url}`);
  const lists = jsonInPage(res.body)
    .map((data) => jobsInJson(data, { context: true }))
    .filter((l): l is NonNullable<typeof l> => Boolean(l))
    .sort((a, b) => b.items.length - a.items.length);
  if (!lists[0]) throw new FetchError(`${source.url} no longer holds a job list`, 'parse_error');
  return lists[0].items;
}

/** A board on its site's own job data, read whole */
async function* readSiteData(
  ctx: FetchContext,
  source: NonNullable<CareersSiteBoard['dataSource']>,
  careersUrl: string | null
): AsyncIterable<RawJob> {
  const listUrl = source.pageUrl ?? careersUrl ?? source.url;
  const items = await siteDataJobs(ctx, source);
  const postings = items.map((raw) => postingFromData(raw, listUrl));
  for (const item of rawFromPostings(postings, listUrl, { ownAddress: true })) yield item;
  ctx.wholeListing?.();
}

/**
 * Sites mode: one careers-site board's job pages. A page that can't be read is
 * an issue, not the end of the run, unless the site refuses us (the circuit
 * opens) or no page could be read at all. A site whose last run found no job
 * in India is read for a sample first (QUIET_SAMPLE_PAGES): 29 US-only sites
 * cost 88,000 page reads a week for nothing (5 Nov 2026). Sites mode is a
 * delta, so the pages left unread close nothing. A board on a careers platform,
 * on the site's job feeds or on the site's own job data reads that whole list
 * instead (readPlatformBoard, readJobFeeds, readSiteData).
 */
async function* readCareersSite(
  ctx: FetchContext,
  config: JsonLdConfig,
  max: number
): AsyncIterable<RawJob> {
  const board = ctx.info.board;
  if (!board) throw new FetchError('A careers-site run needs a board (the site)', 'config');
  const site = careersSiteBoardSchema.parse(board.config ?? {});
  let yielded = 0;
  const whole = (items: AsyncIterable<RawJob>) =>
    (async function* () {
      for await (const item of items) {
        if (yielded++ >= max) return;
        yield item;
      }
    })();
  if (site.platform) {
    const host = board.boardKey.split('/')[0]!.toLowerCase();
    yield* whole(
      readPlatformBoard(ctx, site.platform, host, site.platformRef, { listOnly: site.listOnly })
    );
    return;
  }
  if (site.feedUrls.length > 0) {
    yield* whole(readJobFeeds(ctx, site.feedUrls));
    return;
  }
  if (site.dataSource) {
    yield* whole(readSiteData(ctx, site.dataSource, board.careersUrl));
    return;
  }
  const scope = boardScope(board.boardKey);
  const cap = Math.min(config.maxPages, max === Infinity ? config.maxPages : max * 2);
  const ownPattern = site.urlPattern ? urlPatternOf(site.urlPattern) : undefined;
  const pages: string[] = [];
  if (site.sitemapUrls.length > 0 || site.listingUrls.length === 0) {
    const roots = await siteSitemaps(
      ctx.http,
      { scope, careersUrl: board.careersUrl },
      site.sitemapUrls
    );
    const listed = await sitemapUrls(ctx, roots, {
      scope,
      pattern: ownPattern ?? JOB_PAGE_PATH,
      max: cap,
    });
    for (const page of listed) pages.push(page.url);
  }
  let indiaLikely = false;
  let listingHoldsAll = false;
  if (site.listingUrls.length > 0 && pages.length < cap) {
    const listed = await listedJobPages(ctx, site.listingUrls, {
      scope,
      pattern: ownPattern,
      max: cap - pages.length,
      pageText: site.extraction === 'page',
    });
    const known = new Set(pages);
    for (const url of listed.jobs) if (!known.has(url)) pages.push(url);
    // Jobs a listing holds itself, with no page of their own: read whole, a job
    // no longer on it has closed (its "page", the listing, still carries others)
    listingHoldsAll = listed.whole && pages.length === 0 && listed.postings.length > 0;
    for (const item of listed.postings) {
      if (!indiaLikely && mayBeInIndia(item)) indiaLikely = true;
      if (yielded++ >= max) return;
      yield item;
    }
  }
  const pageText = site.extraction === 'page';
  let unreadable = 0;
  let read = 0;
  const sampleFirst = board.lastIndiaCount === 0;
  for (const page of pages) {
    if (sampleFirst && !indiaLikely && read >= QUIET_SAMPLE_PAGES) {
      if (unreadable === read) {
        throw new FetchError(`None of the first ${read} job pages could be read`, 'network_error');
      }
      ctx.log(
        `No job in India in its first ${read} pages, as at its last run: the other ${pages.length - read} wait`
      );
      return;
    }
    read++;
    let items: RawJob[] | 'gone';
    try {
      items = await readJobPage(ctx, page, { pageText });
    } catch (err) {
      if (isHeld(err) || (err instanceof FetchError && err.blocked)) throw err;
      unreadable++;
      ctx.issue({
        stage: 'FETCH',
        code: 'PAGE_UNREADABLE',
        message: err instanceof Error ? err.message : String(err),
        externalId: page,
      });
      continue;
    }
    if (items === 'gone') continue;
    for (const item of items) {
      if (!indiaLikely && mayBeInIndia(item)) indiaLikely = true;
      if (yielded++ >= max) return;
      yield item;
    }
  }
  if (pages.length > 0 && unreadable === pages.length) {
    throw new FetchError(`None of the ${pages.length} job pages could be read`, 'network_error');
  }
  if (listingHoldsAll) ctx.wholeListing?.();
}

export async function* readJsonLdSource(
  ctx: FetchContext,
  config: JsonLdConfig,
  limit?: number
): AsyncIterable<RawJob> {
  const max = limit ?? ctx.itemLimit ?? Infinity;
  if (config.mode === 'sites') {
    yield* readCareersSite(ctx, config, max);
    return;
  }
  let yielded = 0;
  if (config.mode === 'feed') {
    if (!config.feedUrl) throw new FetchError('A JobPosting feed needs its URL', 'config');
    const auth = await authParts(ctx, config.auth);
    const res = await ctx.http.request(withQuery(config.feedUrl, auth.query), {
      accept: 'application/json, application/ld+json',
      headers: auth.headers,
      etag: ctx.conditional.etag,
      lastModified: ctx.conditional.lastModified,
      maxBytes: 100 * 1024 * 1024,
      timeoutMs: 180_000,
      ratePerMinute: ctx.ratePerMinute,
    });
    ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
    if (res.outcome === 'not_modified') {
      ctx.conditional.notModified();
      return;
    }
    if (res.outcome !== 'ok') failFrom(res, `Feed ${config.feedUrl}`);
    ctx.conditional.set(res.etag ?? null, res.lastModified ?? null);
    let data: unknown;
    try {
      data = JSON.parse(res.body);
    } catch {
      throw new FetchError('The JobPosting feed is not JSON', 'parse_error');
    }
    const found = config.itemsPath === '$' ? data : jsonGetter(data, config.itemsPath);
    const items = Array.isArray(found)
      ? found
      : arr(obj(data)['@graph']).length
        ? arr(obj(data)['@graph'])
        : [];
    for (const node of items) {
      if (yielded++ >= max) return;
      yield mapItem(node, JOBPOSTING_JSON_MAP, jsonGetter);
    }
    return;
  }
  if (config.allowedDomains.length === 0) {
    throw new FetchError('A careers-site source needs its allow-listed domains', 'config');
  }
  if (!config.termsReviewedAt) {
    throw new FetchError(
      "Record the domain's robots and terms review before the first fetch",
      'config'
    );
  }
  const pattern = config.urlPattern ? urlPatternOf(config.urlPattern) : undefined;
  const pages = await sitemapUrls(ctx, config.sitemapUrls, {
    domains: config.allowedDomains,
    pattern,
    max: Math.min(config.maxPages, max === Infinity ? config.maxPages : max * 2),
  });
  for (const page of pages) {
    const items = await readJobPage(ctx, page.url).catch((err: unknown) => {
      if (isHeld(err)) throw err;
      ctx.issue({
        stage: 'FETCH',
        code: 'PAGE_UNREADABLE',
        message: err instanceof Error ? err.message : String(err),
        externalId: page.url,
      });
      return null;
    });
    if (items === null) {
      throw new FetchError(`A job page could not be read: ${page.url}`, 'network_error');
    }
    if (items === 'gone') continue;
    for (const item of items) {
      if (yielded++ >= max) return;
      yield item;
    }
  }
}

export const jsonLdConnector: SourceConnector = {
  kind: JobSourceKind.JSONLD,
  mediums: [JobSourceMedium.SITEMAP_JSONLD],
  label: 'schema.org JobPosting (careers sites, a sitemap or a JSON feed)',
  available: true,
  configSchema: jsonLdConfigSchema,
  credentialFields: AUTH_CREDENTIAL_FIELDS,
  // The kind is one site or feed per source; sites mode reads boards (its capabilities say so).
  multiBoard: false,
  readsJobByJob: true,
  capabilities: (config) =>
    config.mode === 'sites'
      ? {
          snapshot: 'delta',
          expirySignal: 'explicit',
          fullDescription: true,
          multiBoard: true,
          clickUrlIsTracking: false,
        }
      : {
          snapshot: 'complete',
          expirySignal: 'absence',
          fullDescription: true,
          multiBoard: false,
          clickUrlIsTracking: false,
        },
  fetch: (ctx) => readJsonLdSource(ctx, jsonLdConfigSchema.parse(ctx.info.config)),
  async testConnection(ctx) {
    const parsed = jsonLdConfigSchema.safeParse(ctx.info.config);
    if (!parsed.success) {
      return { ok: false, message: parsed.error.issues[0]?.message ?? 'Invalid config' };
    }
    // Sites mode reads one board: the one asked about, else the configured test site.
    const site = parsed.data.mode === 'sites' && !ctx.info.board ? parsed.data.testBoardKey : null;
    if (parsed.data.mode === 'sites' && !ctx.info.board && !site) {
      return { ok: false, message: 'Give a careers site (its domain) to test with' };
    }
    const testCtx: FetchContext = site
      ? {
          ...ctx,
          info: {
            ...ctx.info,
            board: {
              id: 'test',
              boardKey: site,
              etag: null,
              lastModified: null,
              careersUrl: null,
              primaryDomain: null,
              displayName: null,
            },
          },
        }
      : ctx;
    try {
      const items: RawJob[] = [];
      for await (const item of readJsonLdSource(testCtx, parsed.data, 10)) items.push(item);
      return {
        ok: items.length > 0,
        message: items.length
          ? `Read ${items.length} JobPosting items`
          : 'No JobPosting markup found',
        itemCount: items.length,
        sample: sampleOf(items),
      };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
  },
  boardUrl: (boardKey) => `https://${boardKey}`,
};
