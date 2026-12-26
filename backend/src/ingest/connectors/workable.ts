import fs from 'fs';
import path from 'path';
import { SaxesParser } from 'saxes';
import { z } from 'zod';
import { JobSourceKind, JobSourceMedium, Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import type { BoardRef, RawJob, RawLocation } from '../types';
import { isIndiaJob } from '../geo/india-location';
import { detectJobBoard } from '../discovery/ats-fingerprints';
import { normaliseSeedWebsite } from '../discovery/seed-website';
import { isHeld } from '../http/held';
import {
  FetchError,
  arr,
  bool,
  failFrom,
  obj,
  sampleOf,
  str,
  type FetchContext,
  type SourceConnector,
} from './types';

/**
 * Workable (R1, free-routes §4.1)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Live source: each account's widget API,
 * `GET https://apply.workable.com/api/v1/widget/accounts/{account}?details=true`
 * (the employer's name, every published job with its HTML description,
 * locations, employment type, seniority, education, function and dates),
 * read hourly per board. Job and apply URLs are never altered.
 *
 * Discovery (DISCOVER, once a day, off-peak): the global feed
 * `https://www.workable.com/boards/workable.xml` (~860 MB, every customer) is
 * used only to find accounts with India jobs. Measured by the census: no Range
 * support, a compressed read ends silently at ~100 MB, uncompressed reads
 * were cut at 593 and 705 MB, and quick retries earn a 429 with an hour-long
 * Retry-After. In production every uncompressed download was cut too (7 of 7
 * from 31 Oct to 5 Nov 2026, at about 656 MB), so it is asked for compressed
 * (an eighth of the bytes) and written to disk decoded, on its own connection;
 * as a cut compressed read ends without an error, only its closing `</source>`
 * says it is whole. Then it is parsed from the file; an incomplete download is
 * never retried inline.
 *
 * Workable's server ends every download of the feed about 61 seconds after the
 * request, whatever is left (measured 17 Nov 2026, from the server and from an
 * Indian broadband line alike: gzip about 130 MB in all, some 20 seconds before
 * the first byte, then 1.5–3 MB a second; its brotli is larger). So no download
 * is ever whole: 10 of 10 discovery runs failed from 7 to 16 Nov. A cut download
 * is read as far as it got (MIN_PARTIAL_FEED_BYTES). The feed lists jobs oldest
 * first, so the part that arrives names the accounts with jobs up to a few weeks
 * old; an account whose India jobs are all newer waits until the cut reaches them.
 *
 * Each account the feed names that we don't know yet costs one request (the
 * redirect that gives its board name), so a run looks up at most
 * MAX_ACCOUNT_LOOKUPS of them, the most India jobs first; the next day's run
 * goes on from there, as the accounts found are known by name by then.
 */

export const WORKABLE_FEED_URL = 'https://www.workable.com/boards/workable.xml';

/** New accounts looked up per discovery run (one request each, a second apart). */
export const MAX_ACCOUNT_LOOKUPS = 300;

/**
 * A cut download this large (decoded) is read: Workable's server cuts every one
 * (see above). Below it the cut came too early to be worth a run.
 */
export const MIN_PARTIAL_FEED_BYTES = 50 * 1024 * 1024;

/**
 * Workable's own job search lists the newest jobs in India on pages its
 * sitemap names (`/search/india/{role}-jobs`, 30 in Nov 2026; its robots.txt
 * allows `/search/*` without a query string). Each job names its employer and
 * the employer's own website, though not its Workable account. So each
 * discovery run reads them and files the employers it doesn't know as
 * discovery seeds: website checks find their careers pages' ATS (Workable or
 * any other), and name probes try their Workable account. These are the
 * newest jobs, which the cut feed never reaches.
 */
export const WORKABLE_SEARCH_SITEMAP = 'https://jobs.workable.com/sitemap.xml';
const INDIA_SEARCH_PAGES_MAX = 60;

/** The employers on a Workable search page: the `company` objects of its job list. */
export function workableSearchCompanies(html: string): Array<{ name: string; website: string }> {
  const out = new Map<string, { name: string; website: string }>();
  for (const m of html.matchAll(/"company":(\{[^{}]*\})/g)) {
    try {
      const c = JSON.parse(m[1]) as { title?: unknown; website?: unknown };
      const name = typeof c.title === 'string' ? c.title.trim() : '';
      const website = typeof c.website === 'string' ? c.website.trim() : '';
      if (name.length >= 2 && /^https?:\/\//i.test(website)) {
        out.set(name.toLowerCase(), { name, website });
      }
    } catch {
      // Not a whole object: skipped
    }
  }
  return [...out.values()];
}

/**
 * Read Workable's India search pages and file their employers as discovery
 * seeds, each marked as listed (`workableListedAt`): Workable's name probes try
 * only these employers (discovery/discover.ts PACED_PROBES). One already known
 * by its website is marked too.
 */
export async function seedFromIndiaSearch(ctx: FetchContext): Promise<void> {
  const map = await ctx.http.request(WORKABLE_SEARCH_SITEMAP, {
    accept: 'application/xml,text/xml',
    maxBytes: 20 * 1024 * 1024,
  });
  ctx.observe({ bytes: map.bytes, status: map.status || map.outcome });
  if (map.outcome !== 'ok') {
    ctx.log(`Workable's search sitemap: ${map.error ?? map.outcome}`);
    return;
  }
  const pages = [
    ...new Set(
      [
        ...map.body.matchAll(
          /<loc>\s*(https:\/\/jobs\.workable\.com\/search\/india\/[^<\s]+)\s*<\/loc>/g
        ),
      ].map((m) => m[1])
    ),
  ].slice(0, INDIA_SEARCH_PAGES_MAX);
  const companies = new Map<string, { name: string; website: string }>();
  for (const url of pages) {
    const page = await ctx.http.request(url, {
      accept: 'text/html,application/xhtml+xml',
      maxBytes: 5 * 1024 * 1024,
    });
    ctx.observe({ bytes: page.bytes, status: page.status || page.outcome });
    if (page.outcome !== 'ok') continue;
    for (const c of workableSearchCompanies(page.body)) companies.set(c.name.toLowerCase(), c);
  }
  let added = 0;
  let known = 0;
  const listedAt = new Date();
  for (const c of companies.values()) {
    const { website, domain } = normaliseSeedWebsite(c.website);
    if (!website || !domain || detectJobBoard(website)) continue;
    try {
      await prisma.ingestDiscoverySeed.create({
        data: {
          name: c.name.slice(0, 200),
          website,
          domain,
          scope: 'INDIA',
          origin: 'workable-search',
          workableListedAt: listedAt,
        },
      });
      added++;
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
      // A website already known keeps its name and origin, and is marked as listed
      const marked = await prisma.ingestDiscoverySeed.updateMany({
        where: { domain },
        data: { workableListedAt: listedAt },
      });
      known += marked.count;
    }
  }
  ctx.log(
    `Workable's India search: ${pages.length} pages, ${companies.size} employers, ` +
      `${added} new discovery seeds, ${known} known ones marked for Workable's name probes`
  );
}

const configSchema = z
  .object({
    discoveryFeedUrl: z.string().url().optional(),
    testBoardKey: z.string().max(100).optional(),
  })
  .passthrough();

function widgetUrl(account: string): string {
  return `https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(account)}?details=true`;
}

export function workableItem(j: unknown, companyName: string | null): RawJob | null {
  const job = obj(j);
  const code = str(job.shortcode);
  if (!code) return null;
  const locations: RawLocation[] = arr(job.locations)
    .map(obj)
    .filter((l) => bool(l.hidden) !== true)
    .map((l) => ({
      city: str(l.city),
      region: str(l.region),
      country: str(l.countryCode) ?? str(l.country),
    }));
  if (locations.length === 0 && (str(job.city) || str(job.country))) {
    locations.push({ city: str(job.city), region: str(job.state), country: str(job.country) });
  }
  return {
    externalId: code,
    raw: job,
    fields: {
      title: str(job.title),
      companyName,
      description: str(job.description),
      descriptionIsHtml: true,
      locations,
      remote: bool(job.telecommuting),
      employmentType: str(job.employment_type),
      department: str(job.department),
      category: str(job.function),
      industry: str(job.industry),
      experienceLevel: str(job.experience),
      educationText: str(job.education),
      postedAt: str(job.published_on) ?? str(job.created_at),
      applyUrl: str(job.application_url) ?? str(job.url),
      sourceUrl: str(job.url) ?? str(job.shortlink),
    },
  };
}

const placeKey = (l: RawLocation) =>
  [l.text, l.city, l.region, l.country].map((v) => (v ?? '').toLowerCase()).join('|');

/**
 * The widget API lists a job open in several cities once per city, under one
 * shortcode (Rentokil Initial: 29 jobs, 61 extra entries): one item per job,
 * with every city, so the job keeps them all and its id stays unique.
 */
export function mergeRepeatedJobs(items: RawJob[]): RawJob[] {
  const byCode = new Map<string, RawJob>();
  for (const item of items) {
    const code = item.externalId ?? '';
    const first = byCode.get(code);
    if (!first) {
      byCode.set(code, item);
      continue;
    }
    const locations = first.fields.locations ?? [];
    const have = new Set(locations.map(placeKey));
    for (const l of item.fields.locations ?? []) {
      if (have.has(placeKey(l))) continue;
      have.add(placeKey(l));
      locations.push(l);
    }
    first.fields.locations = locations;
  }
  return [...byCode.values()];
}

async function readAccount(
  ctx: FetchContext,
  account: string
): Promise<{ name: string | null; jobs: unknown[] }> {
  const { res, data } = await ctx.http.getJson<unknown>(widgetUrl(account), {
    maxBytes: 40 * 1024 * 1024,
    ratePerMinute: ctx.ratePerMinute,
  });
  ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
  if (res.outcome !== 'ok') failFrom(res, `Workable account ${account}`);
  const body = obj(data);
  if (!Array.isArray(body.jobs)) {
    throw new FetchError(`Workable account ${account} not found`, 'not_found', res.status);
  }
  return { name: str(body.name), jobs: body.jobs };
}

interface FeedCompany {
  name: string;
  indiaJobs: number;
  freshIndiaJobs: number;
  sampleUrl: string;
}

/**
 * Stream the downloaded feed and tally India jobs per company. A cut file is
 * read up to its last whole job. `jobs` counts the jobs read, `reached` is the
 * posting date of the last one (the feed is oldest first).
 */
export async function tallyFeed(
  file: string,
  now: number,
  maxAgeDays: number
): Promise<{ companies: Map<string, FeedCompany>; jobs: number; reached: string | null }> {
  const companies = new Map<string, FeedCompany>();
  let jobs = 0;
  let reached: string | null = null;
  const parser = new SaxesParser();
  const kept = new Set(['date', 'url', 'company', 'city', 'state', 'country']);
  let job: Record<string, string> | null = null;
  let field: string | null = null;
  let text = '';
  parser.on('error', () => {
    /* a malformed job is skipped */
  });
  parser.on('opentag', (tag) => {
    if (tag.name === 'job') job = {};
    else if (job && kept.has(tag.name)) {
      field = tag.name;
      text = '';
    }
  });
  const onText = (t: string) => {
    if (field) text += t;
  };
  parser.on('text', onText);
  parser.on('cdata', onText);
  parser.on('closetag', (tag) => {
    if (tag.name === 'job' && job) {
      const j = job;
      job = null;
      jobs++;
      if (j.date) reached = j.date;
      if (!isIndiaJob({ countries: [j.country], texts: j.country ? [] : [j.city, j.state] })) {
        return;
      }
      const name = (j.company ?? '').trim();
      if (!name || !j.url) return;
      const posted = j.date ? Date.parse(j.date) : NaN;
      const fresh = Number.isFinite(posted) && now - posted <= maxAgeDays * 86_400_000;
      const key = name.toLowerCase();
      const c = companies.get(key) ?? { name, indiaJobs: 0, freshIndiaJobs: 0, sampleUrl: j.url };
      c.indiaJobs++;
      if (fresh) {
        c.freshIndiaJobs++;
        c.sampleUrl = j.url;
      }
      companies.set(key, c);
      return;
    }
    if (job && field === tag.name) {
      job[field] = text.trim();
      field = null;
    }
  });
  const decoder = new TextDecoder('utf-8');
  for await (const chunk of fs.createReadStream(file)) {
    parser.write(decoder.decode(chunk as Buffer, { stream: true }));
  }
  parser.write(decoder.decode());
  // A cut file leaves its last job open: closing reports it, and it is dropped
  parser.close();
  return { companies, jobs, reached };
}

export const workableConnector: SourceConnector = {
  kind: JobSourceKind.WORKABLE_FEED,
  mediums: [JobSourceMedium.JSON_API],
  label: 'Workable',
  available: true,
  configSchema,
  multiBoard: true,
  capabilities: () => ({
    snapshot: 'complete',
    expirySignal: 'absence',
    fullDescription: true,
    multiBoard: true,
    clickUrlIsTracking: false,
  }),
  boardUrl: (boardKey) => `https://apply.workable.com/${encodeURIComponent(boardKey)}/`,

  async *fetch(ctx) {
    const account = ctx.info.board?.boardKey;
    if (!account) throw new FetchError('A Workable run needs a board (account)', 'config');
    const { name, jobs } = await readAccount(ctx, account);
    const company = name ?? ctx.info.board?.displayName ?? account;
    yield* mergeRepeatedJobs(
      jobs.map((j) => workableItem(j, company)).filter((item): item is RawJob => item !== null)
    );
  },

  async *listBoards(ctx) {
    // The newest India jobs first: the cut feed never reaches them
    try {
      await seedFromIndiaSearch(ctx);
    } catch (err) {
      if (isHeld(err)) throw err;
      ctx.log(`Workable's India search: ${err instanceof Error ? err.message : String(err)}`);
    }
    const feedUrl = str(ctx.info.config.discoveryFeedUrl) ?? WORKABLE_FEED_URL;
    const file = path.join(ctx.workDir, `workable-feed-${Date.now()}.xml`);
    ctx.log(`Downloading the Workable feed to ${file}`);
    const dl = await ctx.http.download(feedUrl, file, {
      timeoutMs: 90 * 60_000,
      maxBytes: 2 * 1024 * 1024 * 1024,
      compressed: true,
      complete: (tail) => tail.includes('</source>'),
    });
    ctx.observe({ bytes: dl.bytes, status: dl.status || dl.outcome });
    ctx.log(
      `Workable feed: ${dl.outcome}, ${Math.round(dl.bytes / 1_048_576)} MB written` +
        (dl.encoding ? `, sent ${dl.encoding}` : ', sent uncompressed')
    );
    // Workable's server cuts every download after about a minute: what arrived is read
    const cut =
      dl.outcome === 'network_error' && dl.status === 200 && dl.bytes >= MIN_PARTIAL_FEED_BYTES;
    if (dl.outcome !== 'ok' && !cut) {
      fs.rmSync(file, { force: true });
      throw new FetchError(
        `Workable feed: ${dl.error ?? dl.outcome}`,
        dl.outcome,
        dl.status,
        dl.retryAfterMs
      );
    }
    try {
      const maxAgeDays = 45;
      const { companies, jobs, reached } = await tallyFeed(file, Date.now(), maxAgeDays);
      ctx.log(
        cut
          ? `Workable feed: cut by the server after ${Math.round(dl.bytes / 1_048_576)} MB ` +
              `(${dl.error ?? 'connection closed'}); read ${jobs} jobs, posted up to ${reached ?? 'an unknown date'}: ` +
              `${companies.size} companies with India jobs`
          : `Workable feed: ${jobs} jobs, ${companies.size} companies with India jobs`
      );
      // Accounts already known by name need no redirect lookup.
      const known = await prisma.jobSourceBoard.findMany({
        where: { source: { kind: JobSourceKind.WORKABLE_FEED } },
        select: { boardKey: true, displayName: true },
      });
      const byName = new Map(
        known.filter((b) => b.displayName).map((b) => [b.displayName!.toLowerCase(), b.boardKey])
      );
      const ordered = [...companies.values()].sort(
        (a, b) => b.freshIndiaJobs - a.freshIndiaJobs || b.indiaJobs - a.indiaJobs
      );
      let lookups = 0;
      let deferred = 0;
      for (const company of ordered) {
        let account = byName.get(company.name.toLowerCase()) ?? null;
        if (!account) {
          if (lookups >= MAX_ACCOUNT_LOOKUPS) {
            deferred++;
            continue;
          }
          lookups++;
          // One redirect gives the account: /j/{code} → /{account}/j/{code}.
          const res = await ctx.http.request(company.sampleUrl, { maxRedirects: 0, retries: 1 });
          ctx.observe({ status: res.status || res.outcome });
          account =
            res.location?.match(/^(?:https?:\/\/[^/]+)?\/([^/]+)\/j\//)?.[1]?.toLowerCase() ?? null;
        }
        if (!account) continue;
        const ref: BoardRef = {
          boardKey: account,
          displayName: company.name,
          discoveredVia: 'workable-feed',
          indiaJobs: company.indiaJobs,
          freshIndiaJobs: company.freshIndiaJobs,
        };
        yield ref;
      }
      if (deferred > 0) {
        ctx.log(
          `Workable feed: looked up ${lookups} new accounts; ${deferred} wait for the next run`
        );
      }
    } finally {
      fs.rmSync(file, { force: true });
    }
  },

  async testConnection(ctx) {
    const account = ctx.info.board?.boardKey ?? str(ctx.info.config.testBoardKey);
    if (!account) return { ok: false, message: 'Give a board (Workable account) to test with' };
    try {
      const { name, jobs } = await readAccount(ctx, account);
      const items = jobs.map((j) => workableItem(j, name)).filter((i): i is RawJob => i !== null);
      return {
        ok: true,
        message: `Workable answered: ${items.length} jobs on ${name ?? account}`,
        itemCount: items.length,
        sample: sampleOf(items),
      };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
  },
};
