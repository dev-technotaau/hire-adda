import type { Prisma } from '@prisma/client';
import * as cheerio from 'cheerio';
import { getDomain, getDomainWithoutSuffix } from 'tldts';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { ingestHttp, type IngestHttpClient } from '../http/client';
import { decodeEntities } from '../pipeline/text';
import { detectJobBoard } from './ats-fingerprints';
import { looksParked } from './fingerprint';
import { normaliseSeedWebsite } from './seed-website';

/**
 * Websites for discovery seeds that have none (owner decision, 5 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * 2,435 of the census's 3,307 India seeds (NSE listings mostly) came without a
 * website, so fingerprinting never reached them. A company's Wikipedia article
 * names its website in the infobox: each such seed's name is looked up as an
 * article title (`/wiki/…` pages, which Wikipedia's robots.txt allows; its APIs
 * and Special: pages are not used), and a company infobox's Website row becomes
 * the seed's website. The hourly fingerprinting then checks it like any other
 * (discover.ts). India seeds first; each seed is looked up once (`probedKinds`
 * holds WIKIPEDIA), at most three titles, through the engine's robots-checked,
 * paced HTTP client.
 */

export const WIKIPEDIA_LOOKUP = 'WIKIPEDIA';
const WIKI = 'https://en.wikipedia.org/wiki/';
const MAX_TITLES = 3;

/**
 * Article titles to try for a company name: the name as it is, the name with
 * "Limited" (how many Indian companies' articles are titled), and an all-caps
 * name in title case ("JINDAL STEEL" → "Jindal Steel"; short words stay
 * capitals: "NTPC").
 */
export function wikipediaTitles(name: string): string[] {
  const clean = name.trim().replace(/\s+/g, ' ');
  if (clean.length < 2) return [];
  const titled =
    clean === clean.toUpperCase() && /[A-Z]{3}/.test(clean)
      ? clean
          .split(' ')
          .map((w) => (w.length <= 4 ? w : w.charAt(0) + w.slice(1).toLowerCase()))
          .join(' ')
      : clean;
  const out: string[] = [];
  const push = (t: string) => {
    if (!out.includes(t)) out.push(t);
  };
  push(titled);
  if (!/\b(limited|ltd\.?)$/i.test(titled)) push(`${titled} Limited`);
  // "The Indian Hotels Company" is titled "Indian Hotels Company Limited".
  const withoutThe = titled.replace(/^The\s+/i, '');
  if (withoutThe !== titled) push(`${withoutThe} Limited`);
  if (titled !== clean) push(clean);
  return out.slice(0, MAX_TITLES);
}

/** The /wiki/ URL of an article title. */
export function wikipediaUrl(title: string): string {
  return `${WIKI}${encodeURIComponent(title.replace(/ /g, '_')).replace(/%2C/g, ',')}`;
}

/** An infobox's opening tag. */
const INFOBOX_TAG = /<table[^>]*class="([^"]*\binfobox\b[^"]*)"[^>]*>/i;
/** How far past an infobox's start its rows are looked for (it may hold nested tables). */
const INFOBOX_WINDOW = 60_000;
const WEBSITE_ROW =
  /<th[^>]*>(?:\s*<[^>]+>)*\s*Website\s*(?:<[^>]+>\s*)*<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/i;
/** Rows a company's infobox has and a person's or a place's doesn't. */
const COMPANY_ROWS = />\s*(Industry|Traded\s+as|Founded|Headquarters|Key\s+people|Revenue)\s*</i;

/**
 * The website a Wikipedia article's company infobox names, or null: no
 * infobox, not a company's (no industry, listing, founding or headquarters
 * row), a disambiguation page, or no website link.
 */
export function websiteFromWikipediaHtml(html: string): string | null {
  if (/id="disambigbox"|class="[^"]*\bdisambig/i.test(html)) return null;
  const tag = INFOBOX_TAG.exec(html);
  if (!tag) return null;
  const box = html.slice(tag.index, tag.index + INFOBOX_WINDOW);
  const isCompany = /\bib-company\b/i.test(tag[1] ?? '') || COMPANY_ROWS.test(box);
  if (!isCompany) return null;
  const cell = WEBSITE_ROW.exec(box)?.[1];
  if (!cell) return null;
  const href = /href="(https?:\/\/[^"]+)"/i.exec(cell)?.[1];
  if (!href) return null;
  const url = decodeEntities(href);
  return /(^|\.)(wikipedia|wikimedia|wikidata)\.org/i.test(new URL(url).hostname) ? null : url;
}

/** The website Wikipedia names for a company, trying its likely titles. */
export async function lookUpWebsite(
  http: IngestHttpClient,
  name: string
): Promise<{ website: string; title: string } | null> {
  for (const title of wikipediaTitles(name)) {
    const res = await http.request(wikipediaUrl(title), {
      accept: 'text/html,application/xhtml+xml',
      maxBytes: 3 * 1024 * 1024,
      timeoutMs: 30_000,
      retries: 1,
    });
    // 404: no article by that title; anything else: try the next one.
    if (res.outcome !== 'ok' || !res.body) continue;
    let website: string | null = null;
    try {
      website = websiteFromWikipediaHtml(res.body);
    } catch {
      website = null;
    }
    if (website) return { website, title };
  }
  return null;
}

/**
 * One batch: seeds with no website and not yet looked up, India first. A
 * website found is stored when it isn't a job board's and no other seed has
 * its domain; the seed is then due for fingerprinting.
 */
export async function findSeedWebsites(
  opts: { batch?: number; http?: IngestHttpClient } = {}
): Promise<{ looked: number; found: number }> {
  const take = opts.batch ?? 50;
  const http = opts.http ?? ingestHttp;
  const pending: Prisma.IngestDiscoverySeedWhereInput = {
    website: null,
    NOT: { probedKinds: { has: WIKIPEDIA_LOOKUP } },
  };
  const india = await prisma.ingestDiscoverySeed.findMany({
    where: { ...pending, scope: 'INDIA' },
    orderBy: { createdAt: 'asc' },
    take,
    select: { id: true, name: true },
  });
  const seeds =
    india.length < take
      ? [
          ...india,
          ...(await prisma.ingestDiscoverySeed.findMany({
            where: { ...pending, scope: { not: 'INDIA' } },
            orderBy: { createdAt: 'asc' },
            take: take - india.length,
            select: { id: true, name: true },
          })),
        ]
      : india;
  let found = 0;
  for (const seed of seeds) {
    const tried = { probedKinds: { push: WIKIPEDIA_LOOKUP }, lastProbeAt: new Date() };
    try {
      const hit = await lookUpWebsite(http, seed.name);
      const { website, domain } = normaliseSeedWebsite(hit?.website);
      const usable =
        website &&
        domain &&
        !detectJobBoard(website) &&
        !(await prisma.ingestDiscoverySeed.findUnique({ where: { domain }, select: { id: true } }));
      await prisma.ingestDiscoverySeed.update({
        where: { id: seed.id },
        data: usable ? { ...tried, website, domain, lastFingerprintAt: null } : tried,
      });
      if (usable) found++;
    } catch (err) {
      // One seed's trouble (a domain another seed took meanwhile) never stops the batch.
      logger.debug('Seed website lookup failed', {
        seed: seed.name,
        err: err instanceof Error ? err.message : err,
      });
      await prisma.ingestDiscoverySeed
        .update({ where: { id: seed.id }, data: tried })
        .catch(() => undefined);
    }
  }
  if (found > 0) {
    logger.info('Discovery: websites found for seeds on Wikipedia', {
      looked: seeds.length,
      found,
    });
  }
  return { looked: seeds.length, found };
}

// ── Websites that no longer exist (19 Nov 2026) ─────────────────────────

/**
 * Seeds whose website's name no longer resolves, at its www host either
 * (`lastError` ENOTFOUND: 43 of 60 "unreachable" seeds sampled on 19 Nov
 * 2026), are looked up once more: the company may have moved. Its Wikipedia
 * article first (as above), then its name at the usual other endings
 * (acmeinfotech.in gone → acmeinfotech.com, .co.in, …), taken only when that
 * site answers, isn't a parked "for sale" page and names the company.
 */
export const DEAD_WEBSITE_RELOOKUP = 'WEBSITE_RELOOKUP';

/** Words of a company's name that don't tell it from others */
const NAME_STOP = new Set(
  'pvt private ltd limited llp inc incorporated co company corporation corp the and of for india indian group services service solutions solution technologies technology tech industries industry enterprises enterprise international global systems system infotech consultants consultancy consulting ventures holdings trading traders exports imports products manufacturing engineering engineers works associates foundation trust society'.split(
    ' '
  )
);

/** The words of a company's name that tell it apart ("Acme Infotech Pvt Ltd" → ["acme"]) */
export function distinctiveWords(name: string): string[] {
  return [
    ...new Set(
      name
        .toLowerCase()
        .replace(/&/g, ' ')
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 3 && !NAME_STOP.has(w))
    ),
  ];
}

/** Whether a page names the company: its title, site name or heading holds the name's own words */
export function namesCompany(html: string, name: string): boolean {
  const words = distinctiveWords(name);
  if (words.length === 0) return false;
  const $ = cheerio.load(html);
  const said = [
    $('title').first().text(),
    $('meta[property="og:site_name"]').attr('content') ?? '',
    $('meta[property="og:title"]').attr('content') ?? '',
    $('h1').first().text(),
    $('footer').text().slice(0, 2_000),
  ]
    .join(' ')
    .toLowerCase();
  const has = (w: string) => new RegExp(`\\b${w}\\b`).test(said);
  const found = words.filter(has).length;
  return words.length <= 2 ? found === words.length : found >= 2 && has(words[0]!);
}

/** The addresses a dead domain's name may have moved to: the same name at the usual endings */
export function domainVariants(deadDomain: string): string[] {
  const label = getDomainWithoutSuffix(deadDomain)?.toLowerCase();
  if (!label || label.length < 3) return [];
  const dead = deadDomain.toLowerCase();
  return [`${label}.com`, `${label}.in`, `${label}.co.in`, `${label}india.com`, `${label}.net`]
    .filter((d) => d !== dead)
    .slice(0, 5);
}

/** The company's site at an address, when it answers there as the company's own */
async function answersAs(
  http: IngestHttpClient,
  website: string,
  name: string,
  checkName: boolean
): Promise<string | null> {
  const res = await http.request(website, {
    accept: 'text/html,application/xhtml+xml',
    maxBytes: 3 * 1024 * 1024,
    timeoutMs: 30_000,
    retries: 0,
  });
  if (res.outcome !== 'ok' || !res.body || looksParked(res.body)) return null;
  if (checkName && !namesCompany(res.body, name)) return null;
  return res.url || website;
}

/**
 * One batch: seeds whose website's name no longer resolves, not yet looked up
 * again, India first. A new website found is stored when it isn't a job
 * board's and no other seed has its domain; the seed is then due for a check.
 */
export async function relookDeadWebsites(
  opts: { batch?: number; http?: IngestHttpClient } = {}
): Promise<{ looked: number; found: number }> {
  const take = opts.batch ?? 100;
  const http = opts.http ?? ingestHttp;
  const dead: Prisma.IngestDiscoverySeedWhereInput = {
    website: { not: null },
    lastStatus: 'unreachable',
    lastError: { contains: 'ENOTFOUND' },
    NOT: { probedKinds: { has: DEAD_WEBSITE_RELOOKUP } },
  };
  const select = { id: true, name: true, domain: true } as const;
  const india = await prisma.ingestDiscoverySeed.findMany({
    where: { ...dead, scope: 'INDIA' },
    orderBy: { createdAt: 'asc' },
    take,
    select,
  });
  const seeds =
    india.length < take
      ? [
          ...india,
          ...(await prisma.ingestDiscoverySeed.findMany({
            where: { ...dead, scope: { not: 'INDIA' } },
            orderBy: { createdAt: 'asc' },
            take: take - india.length,
            select,
          })),
        ]
      : india;
  let found = 0;
  for (const seed of seeds) {
    const tried = { probedKinds: { push: DEAD_WEBSITE_RELOOKUP }, lastProbeAt: new Date() };
    try {
      let website: string | null = null;
      const wiki = await lookUpWebsite(http, seed.name);
      const wikiSite = normaliseSeedWebsite(wiki?.website);
      if (wikiSite.website && wikiSite.domain && wikiSite.domain !== seed.domain) {
        website = await answersAs(http, wikiSite.website, seed.name, false);
      }
      for (const variant of seed.domain && !website ? domainVariants(seed.domain) : []) {
        website = await answersAs(http, `https://${variant}/`, seed.name, true);
        if (website) break;
      }
      const next = normaliseSeedWebsite(website);
      const usable =
        next.website &&
        next.domain &&
        next.domain !== seed.domain &&
        getDomain(next.domain) &&
        !detectJobBoard(next.website) &&
        !(await prisma.ingestDiscoverySeed.findUnique({
          where: { domain: next.domain },
          select: { id: true },
        }));
      await prisma.ingestDiscoverySeed.update({
        where: { id: seed.id },
        data: usable
          ? {
              ...tried,
              website: next.website,
              domain: next.domain,
              lastFingerprintAt: null,
              lastStatus: null,
              lastError: null,
            }
          : tried,
      });
      if (usable) found++;
    } catch (err) {
      logger.debug('Dead website lookup failed', {
        seed: seed.name,
        err: err instanceof Error ? err.message : err,
      });
      await prisma.ingestDiscoverySeed
        .update({ where: { id: seed.id }, data: tried })
        .catch(() => undefined);
    }
  }
  if (found > 0) {
    logger.info('Discovery: new websites found for seeds whose website no longer exists', {
      looked: seeds.length,
      found,
    });
  }
  return { looked: seeds.length, found };
}
