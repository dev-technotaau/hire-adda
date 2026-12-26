import type { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { platformNames } from './http/pacing';
import { websiteOf } from './limits';

/**
 * The websites contacted before the limit on new ones (26 Dec 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * "IngestWebsite" holds every website the crawler has contacted, so that a new
 * one counts toward the day's limit (limits.ts). It began empty while thousands
 * had been read for weeks: every board that has been read, or whose jobs were
 * counted when it was found (989 careers sites approved on 19 Nov 2026 and
 * waiting for their first run since), every employer website discovery checked,
 * the pages jobs were read from, and the companies' websites looked at for a
 * logo. Those are filled in once, as contacted on no particular day, or the
 * boards' first round would have run out of new websites in an hour.
 */

const MARKER = 'ingest.websites.known';
const BATCH = 5_000;

/** The host in an address, or in a board's key ("careers.acme.in", "jobs.jobvite.com/acme"). */
function hostIn(value: string | null | undefined): string | null {
  const text = value?.trim();
  if (!text) return null;
  try {
    const host = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`).hostname;
    return host.includes('.') ? host.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** Every address in a careers-site board's settings: its sitemaps, listings, feeds and data. */
function hostsInSettings(config: Prisma.JsonValue): string[] {
  const text = JSON.stringify(config ?? {});
  return [...text.matchAll(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi)].map((m) => m[1]!);
}

/** Fill the websites already contacted, once. Returns how many were added. */
export async function rememberContactedWebsites(): Promise<number> {
  if (await prisma.systemConfig.findUnique({ where: { key: MARKER }, select: { key: true } })) {
    return 0;
  }
  const hosts = new Set<string>();
  const add = (value: string | null | undefined) => {
    const host = hostIn(value);
    if (host) hosts.add(host);
  };

  const boards = await prisma.jobSourceBoard.findMany({
    where: { OR: [{ lastFetchAt: { not: null } }, { lastIndiaCount: { not: null } }] },
    select: { boardKey: true, careersUrl: true, config: true },
  });
  for (const board of boards) {
    // "acme.in", "careers.acme.in", "acme.fa.ocs.oraclecloud.com|CX_1"; a plain account name has no dot
    add(board.boardKey.split('|')[0]);
    add(board.careersUrl);
    for (const host of hostsInSettings(board.config)) hosts.add(host.toLowerCase());
  }

  const seeds = await prisma.ingestDiscoverySeed.findMany({
    where: { lastFingerprintAt: { not: null } },
    select: { website: true, careersUrl: true },
  });
  for (const seed of seeds) {
    add(seed.website);
    add(seed.careersUrl);
  }

  const pages = await prisma.$queryRaw<Array<{ host: string | null }>>`
    SELECT DISTINCT lower(substring("sourceUrl" from '^https?://([^/:?#]+)')) AS host
    FROM "ExternalJobLink"`;
  for (const { host } of pages) add(host);

  const companies = await prisma.$queryRaw<Array<{ url: string | null }>>`
    SELECT DISTINCT "externalBranding"->'websiteCheck'->>'url' AS url
    FROM "CompanyProfile"
    WHERE "externalBranding"->'websiteCheck'->>'url' IS NOT NULL`;
  for (const { url } of companies) add(url);

  // The platforms' own APIs (no job page is on them), and Wikipedia
  hosts.add('en.wikipedia.org');
  const sites = [...new Set([...platformNames(), ...[...hosts].map(websiteOf)])];
  let added = 0;
  for (let i = 0; i < sites.length; i += BATCH) {
    const { count } = await prisma.ingestWebsite.createMany({
      data: sites.slice(i, i + BATCH).map((site) => ({ site, purpose: 'before' })),
      skipDuplicates: true,
    });
    added += count;
  }
  const value = { websites: added, at: new Date().toISOString() };
  await prisma.systemConfig.upsert({
    where: { key: MARKER },
    create: { key: MARKER, value, updatedBy: 'system' },
    update: { value, updatedBy: 'system' },
  });
  logger.info(`Crawler: ${added} websites contacted before today are known`);
  return added;
}
