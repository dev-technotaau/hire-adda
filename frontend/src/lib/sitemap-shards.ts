/**
 * Single source of truth for the sitemap shard layout.
 *
 * Two files consume this module:
 *
 *   - `app/sitemap.ts`            → Next.js's `generateSitemaps()` +
 *                                    default `sitemap()` route handler.
 *                                    Picks the SHARD content per id.
 *   - `app/sitemap-index.xml/route.ts` → The canonical top-level
 *                                    `<sitemapindex>` (robots primary) that
 *                                    references every shard + the news sitemap.
 *
 * Before this module both files duplicated `SHARD_PAGE_SIZE`,
 * `JOBS_SHARD_BASE`, `fetchPublicCount`, and the entire shard-ID
 * computation. Any change to one file silently drifted from the other,
 * orphaning new shards from the sitemap index.
 *
 * Files split by key, not by position (owner decision, 6 Nov 2026). The jobs,
 * the companies and the combination pages each fill one file, or 16, or 256,
 * as their count calls for, and a file is a fixed range of keys: a job or a
 * company by its id, a landing page by a hash of its address (the backend's
 * utils/sitemap-buckets.ts does the splitting). A file read its list by offset
 * before, so when the list changed between the renders of two neighbouring
 * files a page at the boundary could be missing from both until the later one
 * rendered again; now every page is in exactly one file of a level, whenever
 * each renders. A file's number names its range for good:
 *
 *   0  static pages            6  popular searches
 *   1  curated pages, places   7  company reviews
 *   2  jobs, all in one        8  vendors
 *   3  companies, all in one   9  help articles
 *   4  combinations, all in one  10  news articles
 *                              11  community posts, while there are any
 *   1000 + n, 2000 + n, 3000 + n         jobs, companies, combinations: 16 files
 *   1100 + n, 2100 + n, 3100 + n         the same: 256 files
 *
 * The index lists each family's files at the level its count calls for. A pod
 * also serves the next level up, and the one down while those files stay
 * small, so while two pods' counts disagree about a level (a count crossing
 * 10,000 or 144,000) each one serves the files the other one lists.
 *
 * @see https://www.sitemaps.org/protocol.html
 */
import { unstable_rethrow } from 'next/navigation';
import { COMMUNITY_SETTINGS_TAG, COMMUNITY_TAG } from '@/lib/cache-tags';
import { serverRenderHeaders } from '@/lib/server-api';

/**
 * The most URLs a sitemap file is meant to hold (owner decision, 6 Nov 2026).
 * The sitemap spec allows 50,000, but rendering a 50,000-URL file (21 MB) took
 * a frontend pod past its memory limit: next-server was OOM-killed at 10:51
 * IST on 6 Nov. A family up to this many is one file; past it, 16.
 */
export const SHARD_PAGE_SIZE = 10_000;

/**
 * The sitemap spec's limit, 50,000 URLs a file: the safety cap of the files
 * that aren't split (the curated file's places, the curated combinations
 * fallback, reviews, vendors), so none is ever cut short. Each holds far fewer
 * (1,077 in the curated file and 528 in the reviews file on 6 Nov).
 */
export const SITEMAP_MAX_URLS = 50_000;

/** Files whose number and content never move. */
export const STATIC_FILE_ID = 0;
export const CURATED_FILE_ID = 1;
export const POPULAR_FILE_ID = 6;
export const REVIEWS_FILE_ID = 7;
export const VENDORS_FILE_ID = 8;
export const HELP_FILE_ID = 9;
export const NEWS_ARTICLES_FILE_ID = 10;
/** Only there while the community feed has posts to list, so it's never empty */
export const COMMUNITY_FILE_ID = 11;

/** The lists split across files by key. */
export type SplitFamily = 'jobs' | 'companies' | 'combinations';
export const SPLIT_FAMILIES: ReadonlyArray<SplitFamily> = ['jobs', 'companies', 'combinations'];

/** 0: one file; 1: 16, by the key's first hex digit; 2: 256, by its first two. */
export type SplitLevel = 0 | 1 | 2;
const LEVELS: ReadonlyArray<SplitLevel> = [0, 1, 2];
const FILES_AT: Record<SplitLevel, number> = { 0: 1, 1: 16, 2: 256 };

/** A split file: which list, how finely split, which range of it. */
export interface SplitFile {
  family: SplitFamily;
  level: SplitLevel;
  bucket: number;
}

/** Each family's one file, and where its 16 (base + n) and 256 (base + 100 + n) begin. */
const FAMILY_IDS: Record<SplitFamily, { single: number; base: number }> = {
  jobs: { single: 2, base: 1000 },
  companies: { single: 3, base: 2000 },
  combinations: { single: 4, base: 3000 },
};
const LEVEL_2_OFFSET = 100;

/** A split file's number. */
export function fileIdOf({ family, level, bucket }: SplitFile): number {
  const ids = FAMILY_IDS[family];
  if (level === 0) return ids.single;
  return ids.base + (level === 2 ? LEVEL_2_OFFSET : 0) + bucket;
}

/** The split file a number names, or null for any other number. */
export function fileOf(id: number): SplitFile | null {
  for (const family of SPLIT_FAMILIES) {
    const ids = FAMILY_IDS[family];
    if (id === ids.single) return { family, level: 0, bucket: 0 };
    if (id >= ids.base && id < ids.base + FILES_AT[1]) {
      return { family, level: 1, bucket: id - ids.base };
    }
    const second = ids.base + LEVEL_2_OFFSET;
    if (id >= second && id < second + FILES_AT[2]) {
      return { family, level: 2, bucket: id - second };
    }
  }
  return null;
}

/** Every file number of a family at a level. */
export function familyFileIds(family: SplitFamily, level: SplitLevel): number[] {
  return Array.from({ length: FILES_AT[level] }, (_, bucket) =>
    fileIdOf({ family, level, bucket }),
  );
}

/**
 * Average a file of 16 may hold before the family moves to 256: random keys
 * spread so evenly that the fullest of 16 files stays within a few hundred of
 * the average, well under SHARD_PAGE_SIZE.
 */
const SPLIT_AVERAGE = 9_000;

/** The level a family's count calls for: one file up to 10,000, 16 up to 144,000, 256 past it. */
export function splitLevel(total: number): SplitLevel {
  if (total <= SHARD_PAGE_SIZE) return 0;
  if (total <= FILES_AT[1] * SPLIT_AVERAGE) return 1;
  return 2;
}

/**
 * The most URLs a file of the level below may hold and still be served while
 * pods disagree about the level: under a third of the 50,000-URL file whose
 * render took a pod past its memory limit.
 */
const SERVABLE_MAX_URLS = 15_000;

/**
 * The levels a pod serves a family's files at: the one its count calls for,
 * the next one up, and the one below while its files stay under
 * SERVABLE_MAX_URLS. So an old link to the one combination file (the whole
 * catalogue, 21 MB at 96,000 pages) is never rendered.
 */
export function servableLevels(total: number): SplitLevel[] {
  const current = splitLevel(total);
  return LEVELS.filter(
    (level) =>
      level === current ||
      level === current + 1 ||
      (level === current - 1 && total / FILES_AT[level] <= SERVABLE_MAX_URLS),
  );
}

/**
 * The landing pages the combination files list: every kind in the landing
 * catalogue but places, which the curated file lists. Biggest first.
 */
export const COMBINATION_KINDS = [
  'role',
  'role-city',
  'role-experience',
  'experience',
  'company',
] as const;

/** The live counts of the split families, and the level each calls for. */
export interface ShardMap {
  totals: Record<SplitFamily, number>;
  levels: Record<SplitFamily, SplitLevel>;
}

/**
 * Standalone sitemap files — live at the root of the site rather than
 * under the `/sitemap/{id}.xml` shard scheme. Currently just the
 * Google News sitemap, which uses a distinct XML namespace + 5-minute
 * refresh cadence so it can't share the shard layout.
 */
export const STANDALONE_SITEMAP_PATHS: ReadonlyArray<string> = ['/sitemap-news.xml'];

const apiRoot = () =>
  process.env.BACKEND_INTERNAL_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:5000/api/v1';

/**
 * The total a server-render feed reports (`pagination.total`; a feed that
 * reports none lists nothing), or null when the feed can't be read.
 */
async function readTotal(url: string, tags?: string[]): Promise<number | null> {
  try {
    // Server renders only (lib/server-api.ts).
    const res = await fetch(url, {
      headers: serverRenderHeaders(),
      next: { revalidate: 600, ...(tags ? { tags } : {}) },
    });
    if (!res.ok) return null;
    const body = await res.json();
    return Number(body?.data?.pagination?.total ?? 0) || 0;
  } catch (err) {
    unstable_rethrow(err);
    return null;
  }
}

/** The total a sitemap feed lists, or null when it can't be read. */
function readPublicTotal(path: string): Promise<number | null> {
  return readTotal(`${apiRoot()}${path}?limit=1&page=1`);
}

/**
 * The total a sitemap feed will list (0 when it can't be read). The shard map
 * itself reads the totals through `readPublicTotal`, which tells a failure
 * from an empty feed.
 */
export async function fetchPublicCount(path: string): Promise<number> {
  return (await readPublicTotal(path)) ?? 0;
}

/** How many combination pages the landing catalogue lists (null when it can't be read). */
function fetchCombinationTotal(): Promise<number | null> {
  const qs = new URLSearchParams({ kinds: COMBINATION_KINDS.join(','), offset: '0', limit: '1' });
  return readTotal(`${apiRoot()}/public/sitemap/job-landings?${qs.toString()}`);
}

let communityTotal = 0;

/**
 * The community posts' file, while the feed is on and there are posts to list.
 * Its count isn't kept with the others: every pod reads it from the shared
 * cache, which a change clears, so they all list and serve the file from the
 * same moment. If it can't be read, the last count this process read stands.
 */
async function communityFile(): Promise<number[]> {
  const total = await readTotal(`${apiRoot()}/public/sitemap/community?limit=1`, [
    COMMUNITY_TAG,
    COMMUNITY_SETTINGS_TAG,
  ]);
  if (total !== null) communityTotal = total;
  return communityTotal > 0 ? [COMMUNITY_FILE_ID] : [];
}

/**
 * Module-level cache so two parallel imports (sitemap.ts + sitemap.xml
 * route handler) share the same shard map within a single Next.js
 * server process. Caching is keyed only on time — the underlying
 * counts come from the public API which is itself cached for 10min.
 */
let shardMapCache: { map: ShardMap; expires: number } | null = null;

const SHARD_CACHE_TTL_MS = 10 * 60 * 1000;

/** How soon a process that kept its map over an unreadable count reads the counts again. */
const SHARD_RETRY_MS = 60 * 1000;

/**
 * The live counts, and the level each split family's files are listed at.
 * A count that can't be read never counts as 0, which would list a level its
 * files can't hold: the process keeps the map it last read and reads the
 * counts again a minute later; with none read yet it fails (the sitemaps
 * answer 500 and a crawler asks again later).
 */
export async function getShardMap(): Promise<ShardMap> {
  if (shardMapCache && shardMapCache.expires > Date.now()) {
    return shardMapCache.map;
  }
  const [jobsTotal, companiesTotal, combinationTotal] = await Promise.all([
    readPublicTotal('/public/sitemap/jobs'),
    readPublicTotal('/public/sitemap/companies'),
    fetchCombinationTotal(),
  ]);
  if (jobsTotal === null || companiesTotal === null || combinationTotal === null) {
    if (shardMapCache) {
      shardMapCache = { map: shardMapCache.map, expires: Date.now() + SHARD_RETRY_MS };
      return shardMapCache.map;
    }
    throw new Error('Sitemap shard map: a sitemap feed total could not be read');
  }
  const totals: Record<SplitFamily, number> = {
    jobs: jobsTotal,
    companies: companiesTotal,
    combinations: combinationTotal,
  };
  const map: ShardMap = {
    totals,
    levels: {
      jobs: splitLevel(totals.jobs),
      companies: splitLevel(totals.companies),
      combinations: splitLevel(totals.combinations),
    },
  };
  shardMapCache = { map, expires: Date.now() + SHARD_CACHE_TTL_MS };
  return map;
}

/**
 * Every file the index lists, in order: the static and curated files, each
 * split family's files at its level, then the files that never move. The
 * index (sitemap-index.xml/route.ts) and the hourly refresh
 * (lib/sitemap-refresh.ts) iterate this.
 */
export async function getShardIds(): Promise<number[]> {
  const [m, community] = await Promise.all([getShardMap(), communityFile()]);
  return [
    STATIC_FILE_ID,
    CURATED_FILE_ID,
    ...SPLIT_FAMILIES.flatMap((family) => familyFileIds(family, m.levels[family])),
    POPULAR_FILE_ID,
    REVIEWS_FILE_ID,
    VENDORS_FILE_ID,
    HELP_FILE_ID,
    NEWS_ARTICLES_FILE_ID,
    ...community,
  ];
}

/**
 * Every file this process serves (`generateSitemaps()`, which Next.js checks
 * each requested number against): the listed ones, and each split family's
 * files at its other servable levels (servableLevels).
 */
export async function getServableIds(): Promise<number[]> {
  const [m, community] = await Promise.all([getShardMap(), communityFile()]);
  return [
    STATIC_FILE_ID,
    CURATED_FILE_ID,
    ...SPLIT_FAMILIES.flatMap((family) =>
      servableLevels(m.totals[family]).flatMap((level) => familyFileIds(family, level)),
    ),
    POPULAR_FILE_ID,
    REVIEWS_FILE_ID,
    VENDORS_FILE_ID,
    HELP_FILE_ID,
    NEWS_ARTICLES_FILE_ID,
    ...community,
  ];
}

/* ------------------------------------------------------------------ */
/* Per-shard <lastmod>                                                 */
/* ------------------------------------------------------------------ */

/**
 * Deploy stamp for content that only changes when we ship.
 *
 * Process start, not `new Date()` at call time. That matters: the sitemap index
 * revalidates every 10 minutes, and a `lastmod` recomputed per render told
 * crawlers that every shard had just changed, every 10 minutes — which teaches
 * Google to disregard `lastmod` and re-crawl unchanged shards. Process start is
 * stable for the life of the pod and moves on deploy, which is exactly the
 * semantics for the static/marketing shard.
 *
 * Pods started at different times report slightly different values for these
 * shards. That is harmless — it is a coarse "changed at deploy" signal either
 * way — and far better than a timestamp that always says "now".
 */
const PROCESS_START_ISO = new Date().toISOString();

/** Datasets the backend reports a newest-`updatedAt` for. */
interface SitemapLastmods {
  jobs: string | null;
  companies: string | null;
  curated: string | null;
  reviews: string | null;
  vendors: string | null;
  searchAggregates: string | null;
  /** When the landing catalogue was built */
  jobLandings: string | null;
  community: string | null;
}

let lastmodCache: { data: SitemapLastmods; expires: number } | null = null;

/**
 * Fetch the per-dataset newest `updatedAt` from the backend.
 *
 * Failure is non-fatal and returns all-nulls: callers fall back to the deploy
 * stamp, so a backend blip degrades `lastmod` precision rather than breaking the
 * sitemap index.
 */
async function fetchSitemapLastmods(): Promise<SitemapLastmods> {
  const empty: SitemapLastmods = {
    jobs: null,
    companies: null,
    curated: null,
    reviews: null,
    vendors: null,
    searchAggregates: null,
    jobLandings: null,
    community: null,
  };
  if (lastmodCache && lastmodCache.expires > Date.now()) return lastmodCache.data;

  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  try {
    const res = await fetch(`${apiBase}/public/sitemap-lastmod`, { next: { revalidate: 600 } });
    if (!res.ok) return empty;
    const body = await res.json();
    const data = { ...empty, ...(body?.data ?? {}) } as SitemapLastmods;
    lastmodCache = { data, expires: Date.now() + SHARD_CACHE_TTL_MS };
    return data;
  } catch {
    return empty;
  }
}

/**
 * `shard id → <lastmod>` for every shard in the index.
 *
 * Each shard is stamped with the freshness of the data it actually contains:
 * a jobs shard moves when a job is edited, the reviews shard when a review is
 * approved, and the static shard only on deploy. Shards whose dataset is empty
 * or unreachable fall back to the deploy stamp — never to "now".
 */
export async function getShardLastmods(): Promise<Record<number, string>> {
  const [ids, lm] = await Promise.all([getShardIds(), fetchSitemapLastmods()]);
  const at = (value: string | null) => value ?? PROCESS_START_ISO;
  // The curated file lists the curated pages and the catalogue's places; the
  // combination files list the catalogue, rebuilt hourly.
  const byFamily: Record<SplitFamily, string> = {
    jobs: at(lm.jobs),
    companies: at(lm.companies),
    combinations: at(lm.jobLandings ?? lm.curated),
  };
  const fixed: Record<number, string> = {
    // Static marketing/legal/auth pages — hardcoded in sitemap.ts, so deploy-time.
    [STATIC_FILE_ID]: PROCESS_START_ISO,
    [CURATED_FILE_ID]: at(lm.jobLandings ?? lm.curated),
    [POPULAR_FILE_ID]: at(lm.searchAggregates),
    [REVIEWS_FILE_ID]: at(lm.reviews),
    [VENDORS_FILE_ID]: at(lm.vendors),
    // Help + news articles have no backing public endpoint yet, so their shards
    // are empty; the deploy stamp is the only honest signal available.
    [HELP_FILE_ID]: PROCESS_START_ISO,
    [NEWS_ARTICLES_FILE_ID]: PROCESS_START_ISO,
    [COMMUNITY_FILE_ID]: at(lm.community),
  };
  const out: Record<number, string> = {};
  for (const id of ids) {
    const file = fileOf(id);
    out[id] = file ? byFamily[file.family] : (fixed[id] ?? PROCESS_START_ISO);
  }
  return out;
}

/** Deploy stamp, for standalone sitemaps that have no dataset of their own. */
export function getDeployStamp(): string {
  return PROCESS_START_ISO;
}
