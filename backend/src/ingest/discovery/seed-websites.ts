import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { ingestHttp, type IngestHttpClient } from '../http/client';
import { decodeEntities } from '../pipeline/text';
import { detectJobBoard } from './ats-fingerprints';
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
