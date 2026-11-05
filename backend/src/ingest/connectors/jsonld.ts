import { getDomain } from 'tldts';
import { z } from 'zod';
import { JobSourceKind, JobSourceMedium } from '@prisma/client';
import type { RawJob } from '../types';
import { extractJobPostingNodes } from '../extract/jobposting-jsonld';
import { placeVerdict } from '../geo/india-location';
import { JOBPOSTING_JSON_MAP, jsonGetter, mapItem } from '../mediums/field-map';
import { streamXmlItems, xmlChunks, xmlGetter } from '../mediums/xml';
import { AUTH_CREDENTIAL_FIELDS, authConfigSchema, authParts, withQuery } from '../mediums/auth';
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
 * Google. A page without it is skipped, never parsed as HTML (D25).
 * Sites mode (D31): the source reads one board per employer careers site,
 * found by discovery or added by hand, listed by default like a public-API
 * board. A board's job pages come from its sitemaps (its own, else those its
 * robots.txt lists, else /sitemap.xml) and its job-page pattern. A job closes
 * when its own page says so, never by absence: a sitemap may be partial.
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
  })
  .passthrough();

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

/**
 * A careers site's sitemaps: the board's own; else the Sitemap lines in the
 * robots.txt of its careers page's host and of its domain; else /sitemap.xml.
 */
export async function siteSitemaps(
  http: FetchContext['http'],
  site: { domain: string; careersUrl?: string | null },
  own: string[] = []
): Promise<string[]> {
  if (own.length) return own;
  const origins = new Set<string>();
  if (site.careersUrl) {
    try {
      origins.add(new URL(site.careersUrl).origin);
    } catch {
      // not a URL
    }
  }
  origins.add(`https://${site.domain}`);
  const listed: string[] = [];
  for (const origin of origins) {
    for (const url of await http.sitemaps(origin)) {
      if (allowed(url, [site.domain]) && !listed.includes(url)) listed.push(url);
    }
  }
  return listed.length ? listed.slice(0, 20) : [`https://${site.domain}/sitemap.xml`];
}

/** Job page URLs from sitemaps (following sitemap indexes one level deep). */
export async function sitemapUrls(
  ctx: FetchContext,
  roots: string[],
  opts: { domains: string[]; pattern?: RegExp; max: number }
): Promise<Array<{ url: string; lastmod: string | null }>> {
  const out: Array<{ url: string; lastmod: string | null }> = [];
  const queue = [...roots];
  const seen = new Set<string>();
  while (queue.length && out.length < opts.max) {
    const sitemap = queue.shift()!;
    if (seen.has(sitemap) || !allowed(sitemap, opts.domains)) continue;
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
      if (!allowed(url, opts.domains)) return;
      if (opts.pattern && !opts.pattern.test(url)) return;
      const lastmod = xmlGetter(node, 'lastmod');
      if (out.length < opts.max) {
        out.push({ url, lastmod: typeof lastmod === 'string' ? lastmod : null });
      }
    });
  }
  return out;
}

/** Read one job page's JobPosting markup into raw items (one page may hold several). */
export async function readJobPage(ctx: FetchContext, url: string): Promise<RawJob[] | 'gone'> {
  const res = await ctx.http.request(url, {
    accept: 'text/html,application/xhtml+xml',
    maxBytes: 5 * 1024 * 1024,
    timeoutMs: 60_000,
    ratePerMinute: ctx.ratePerMinute,
  });
  ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
  if (res.outcome === 'http_error' && (res.status === 404 || res.status === 410)) return 'gone';
  if (res.outcome !== 'ok') failFrom(res, `Job page ${url}`);
  const postings = extractJobPostingNodes(res.body);
  if (postings.length === 0) return 'gone';
  return postings.map((node) => {
    const item = mapItem(node, JOBPOSTING_JSON_MAP, jsonGetter, { sourceUrl: url });
    item.externalId = item.externalId ?? url;
    if (!item.fields.applyUrl) item.fields.applyUrl = url;
    const types = Array.isArray(node.jobLocationType)
      ? node.jobLocationType
      : [node.jobLocationType];
    const remote = types.some((t) => typeof t === 'string' && /telecommute/i.test(t));
    if (remote) item.fields.remote = true;
    return item;
  });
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
 * Sites mode: one careers-site board's job pages. A page that can't be read is
 * an issue, not the end of the run, unless the site refuses us (the circuit
 * opens) or no page could be read at all. A site whose last run found no job
 * in India is read for a sample first (QUIET_SAMPLE_PAGES): 29 US-only sites
 * cost 88,000 page reads a week for nothing (5 Nov 2026). Sites mode is a
 * delta, so the pages left unread close nothing.
 */
async function* readCareersSite(
  ctx: FetchContext,
  config: JsonLdConfig,
  max: number
): AsyncIterable<RawJob> {
  const board = ctx.info.board;
  if (!board) throw new FetchError('A careers-site run needs a board (the site)', 'config');
  const site = careersSiteBoardSchema.parse(board.config ?? {});
  const domain = (getDomain(board.boardKey) ?? board.boardKey).toLowerCase();
  const roots = await siteSitemaps(
    ctx.http,
    { domain, careersUrl: board.careersUrl },
    site.sitemapUrls
  );
  const pages = await sitemapUrls(ctx, roots, {
    domains: [domain],
    pattern: site.urlPattern ? urlPatternOf(site.urlPattern) : JOB_PAGE_PATH,
    max: Math.min(config.maxPages, max === Infinity ? config.maxPages : max * 2),
  });
  let yielded = 0;
  let unreadable = 0;
  let read = 0;
  const sampleFirst = board.lastIndiaCount === 0;
  let indiaLikely = false;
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
      items = await readJobPage(ctx, page.url);
    } catch (err) {
      if (err instanceof FetchError && err.blocked) throw err;
      unreadable++;
      ctx.issue({
        stage: 'FETCH',
        code: 'PAGE_UNREADABLE',
        message: err instanceof Error ? err.message : String(err),
        externalId: page.url,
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
