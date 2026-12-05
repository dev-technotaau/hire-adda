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
 * the companies, the combination pages and the community posts each fill one
 * file, or 16, or 256, or 4,096 (4 Dec 2026), as their count calls for, and a
 * file is a fixed range of keys: a job, a company or a post by its id, a
 * landing page by a hash of its address (the backend's
 * utils/sitemap-buckets.ts does the splitting). A file read its list by offset
 * before, so when the list changed between the renders of two neighbouring
 * files a page at the boundary could be missing from both until the later one
 * rendered again; now every page is in exactly one file of a level, whenever
 * each renders. A file's number names its range for good:
 *
 *   0  static pages                  6  popular searches, all in one
 *   1  curated pages, places, all in one  7  company reviews, all in one
 *   2  jobs, all in one              8  vendors, all in one
 *   3  companies, all in one         9  help articles
 *   4  combinations, all in one      10  news articles
 *                                    11  community posts, all in one
 *   base + n          16 files     base + 100 + n    256 files
 *   base × 10 + n     4,096 files
 *   where the base is 1000 jobs, 2000 companies, 3000 combinations,
 *   4000 community posts, and since 4 Dec 2026 5000 curated pages and places,
 *   6000 popular searches, 7000 company reviews, 8000 vendors
 *
 * The curated pages and places, the popular searches, the company reviews
 * and the vendors were one file each, each stopped at 50,000, until 4 Dec
 * 2026. The reviews and the vendor profiles split by company and vendor id;
 * the rest by a hash of each address, as the landing catalogue does.
 *
 * The community posts split by post id as the jobs do (4 Dec 2026), and have
 * no file at all while there are none to list (the feed is off, or empty).
 * 4,096 files hold about 40 million at 10,000 a file (4 Dec 2026).
 *
 * The index lists each family's files at the level its count calls for. A pod
 * also serves the next level up, and the one down while those files stay
 * small, so while two pods' counts disagree about a level (a count crossing
 * 10,000, 144,000 or 2,304,000) each one serves the files the other one lists.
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
 * The sitemap spec's limit, 50,000 URLs a file: a split file's guard against a
 * feed that never ends, and the cap of what's still read whole (the curated
 * combinations fallback, help articles, and a one-file list from a backend
 * from before its split). Since 4 Dec 2026 the curated pages and places, the
 * popular searches, the reviews and the vendors split too (2,248 and 1,520 in
 * the curated and reviews files that day).
 */
export const SITEMAP_MAX_URLS = 50_000;

/** Files whose number and content never move. */
export const STATIC_FILE_ID = 0;
export const HELP_FILE_ID = 9;
export const NEWS_ARTICLES_FILE_ID = 10;
/** The one file of the lists split since 4 Dec 2026 (OwnFamily), while each is under 10,000 */
export const CURATED_FILE_ID = 1;
export const POPULAR_FILE_ID = 6;
export const REVIEWS_FILE_ID = 7;
export const VENDORS_FILE_ID = 8;
/** The community posts' one file; only there while it has posts to list, so it's never empty */
export const COMMUNITY_FILE_ID = 11;

/** The lists split across files by key, always listed, from the shard map's counts. */
export type CountedFamily = 'jobs' | 'companies' | 'combinations';
export const SPLIT_FAMILIES: ReadonlyArray<CountedFamily> = ['jobs', 'companies', 'combinations'];
/**
 * The lists that were one file each until 4 Dec 2026 (each capped at 50,000):
 * the curated pages with the places and the company place and industry pages,
 * popular searches, company reviews and vendors. Each is counted on its own
 * (readOwnTotals), and one whose count can't be read keeps its last count.
 */
export type OwnFamily = 'curated' | 'popular' | 'reviews' | 'vendors';
const OWN_FAMILIES: ReadonlyArray<OwnFamily> = ['curated', 'popular', 'reviews', 'vendors'];
/**
 * Every list split across files by key: those, and the community posts, whose
 * count is read on its own (communityFiles).
 */
export type SplitFamily = CountedFamily | OwnFamily | 'community';
const ALL_FAMILIES: ReadonlyArray<SplitFamily> = [...SPLIT_FAMILIES, ...OWN_FAMILIES, 'community'];

/** The landing catalogue's place pages, which the curated files list */
export const PLACE_KINDS = ['city', 'district', 'state'] as const;

/**
 * 0: one file; 1: 16, by the key's first hex digit; 2: 256, by its first two;
 * 3: 4,096, by its first three (4 Dec 2026).
 */
export type SplitLevel = 0 | 1 | 2 | 3;
const LEVELS: ReadonlyArray<SplitLevel> = [0, 1, 2, 3];
const FILES_AT: Record<SplitLevel, number> = { 0: 1, 1: 16, 2: 256, 3: 4096 };

/** A split file: which list, how finely split, which range of it. */
export interface SplitFile {
  family: SplitFamily;
  level: SplitLevel;
  bucket: number;
}

/**
 * Each family's one file, and where its 16 (base + n), 256 (base + 100 + n)
 * and 4,096 (base × 10 + n) begin.
 */
const FAMILY_IDS: Record<SplitFamily, { single: number; base: number }> = {
  jobs: { single: 2, base: 1000 },
  companies: { single: 3, base: 2000 },
  combinations: { single: 4, base: 3000 },
  community: { single: COMMUNITY_FILE_ID, base: 4000 },
  curated: { single: CURATED_FILE_ID, base: 5000 },
  popular: { single: POPULAR_FILE_ID, base: 6000 },
  reviews: { single: REVIEWS_FILE_ID, base: 7000 },
  vendors: { single: VENDORS_FILE_ID, base: 8000 },
};
const LEVEL_2_OFFSET = 100;
/** The 4,096 files start at ten times the family's base: past every other number */
const LEVEL_3_FACTOR = 10;

/** A split file's number. */
export function fileIdOf({ family, level, bucket }: SplitFile): number {
  const ids = FAMILY_IDS[family];
  if (level === 0) return ids.single;
  if (level === 3) return ids.base * LEVEL_3_FACTOR + bucket;
  return ids.base + (level === 2 ? LEVEL_2_OFFSET : 0) + bucket;
}

/** The split file a number names, or null for any other number. */
export function fileOf(id: number): SplitFile | null {
  for (const family of ALL_FAMILIES) {
    const ids = FAMILY_IDS[family];
    if (id === ids.single) return { family, level: 0, bucket: 0 };
    if (id >= ids.base && id < ids.base + FILES_AT[1]) {
      return { family, level: 1, bucket: id - ids.base };
    }
    const second = ids.base + LEVEL_2_OFFSET;
    if (id >= second && id < second + FILES_AT[2]) {
      return { family, level: 2, bucket: id - second };
    }
    const third = ids.base * LEVEL_3_FACTOR;
    if (id >= third && id < third + FILES_AT[3]) {
      return { family, level: 3, bucket: id - third };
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
 * Average a file may hold before the family moves to the next level: random
 * keys spread so evenly that the fullest of 16 (or 256) files stays within a
 * few hundred of the average, well under SHARD_PAGE_SIZE.
 */
const SPLIT_AVERAGE = 9_000;

/**
 * The level a family's count calls for: one file up to 10,000, 16 up to
 * 144,000, 256 up to 2,304,000, 4,096 past it.
 */
export function splitLevel(total: number): SplitLevel {
  if (total <= SHARD_PAGE_SIZE) return 0;
  if (total <= FILES_AT[1] * SPLIT_AVERAGE) return 1;
  if (total <= FILES_AT[2] * SPLIT_AVERAGE) return 2;
  return 3;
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
  totals: Record<CountedFamily, number>;
  levels: Record<CountedFamily, SplitLevel>;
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
 * The community posts' files while the feed is on and has posts to list: one,
 * 16 or 256, as their count calls for, the way the jobs' are (4 Dec 2026);
 * none otherwise. Their count isn't kept with the others: every pod reads it
 * from the shared cache, which a change clears, so they all list and serve
 * the files from the same moment. If it can't be read, the last count this
 * process read stands. `servable`: the levels around it too (servableLevels).
 */
async function communityFiles(servable = false): Promise<number[]> {
  const total = await readTotal(`${apiRoot()}/public/sitemap/community?limit=1`, [
    COMMUNITY_TAG,
    COMMUNITY_SETTINGS_TAG,
  ]);
  if (total !== null) communityTotal = total;
  if (communityTotal <= 0) return [];
  const levels = servable ? servableLevels(communityTotal) : [splitLevel(communityTotal)];
  return levels.flatMap((level) => familyFileIds('community', level));
}

/** A JSON body: undefined when it answers 404 (a list the backend doesn't have), null when it can't be read */
async function readJson<T>(url: string, init: RequestInit): Promise<T | null | undefined> {
  try {
    const res = await fetch(url, init);
    if (res.status === 404) return undefined;
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch (err) {
    unstable_rethrow(err);
    return null;
  }
}

type Lists = Record<string, unknown[] | undefined>;
const sizeOf = (lists: Lists | undefined) =>
  Object.values(lists ?? {}).reduce((n, list) => n + (Array.isArray(list) ? list.length : 0), 0);

/**
 * The curated files' addresses, at most (some are left out as thin, or shown
 * under another address): the curated pages, the catalogue's places, and the
 * company place and industry pages. Read as the files read them.
 */
async function curatedTotal(): Promise<number | null> {
  const api = apiRoot();
  const cached = { next: { revalidate: 600 } };
  const places = new URLSearchParams({ kinds: PLACE_KINDS.join(','), offset: '0', limit: '1' });
  const [placeTotal, menu, collections, departments, companies] = await Promise.all([
    readTotal(`${api}/public/sitemap/job-landings?${places.toString()}`),
    readJson<{ data?: Lists }>(`${api}/public/curated/menu`, cached),
    readJson<{ data?: { items?: unknown[] } }>(
      `${api}/public/curated/JOB_COLLECTION?limit=100`,
      cached,
    ),
    readJson<{ data?: { items?: unknown[] } }>(
      `${api}/public/curated/JOB_DEPARTMENT?limit=100`,
      cached,
    ),
    readJson<{ data?: Lists }>(`${api}/public/sitemap/company-landings`, {
      headers: serverRenderHeaders(),
      ...cached,
    }),
  ]);
  if (placeTotal === null || [menu, collections, departments, companies].includes(null))
    return null;
  return (
    placeTotal +
    sizeOf(menu?.data) +
    (collections?.data?.items?.length ?? 0) +
    (departments?.data?.items?.length ?? 0) +
    sizeOf(companies?.data)
  );
}

/**
 * Popular searches: the different pages people searched, from the backend's
 * split feed (4 Dec 2026); from a backend without it (a rollout), its top
 * 5,000 as before, and none from one without either.
 */
async function popularTotal(): Promise<number | null> {
  const feed = await readJson<{ data?: { pagination?: { total?: number } } }>(
    `${apiRoot()}/public/sitemap/popular-searches?limit=1`,
    { headers: serverRenderHeaders(), next: { revalidate: 600 } },
  );
  if (feed === null) return null;
  if (feed !== undefined) return Number(feed.data?.pagination?.total ?? 0) || 0;
  const top = await readJson<{ data?: { items?: unknown[] } }>(
    `${apiRoot()}/public/search-aggregates?limit=5000`,
    { next: { revalidate: 7 * 24 * 60 * 60 } },
  );
  return top === null ? null : (top?.data?.items?.length ?? 0);
}

/** Company reviews: 2 addresses for each company with review pages */
async function reviewsTotal(): Promise<number | null> {
  const companies = await readTotal(`${apiRoot()}/public/sitemap/company-reviews?limit=1`);
  return companies === null ? null : companies * 2;
}

/** Vendors: each one the directory lists, and the places they cover */
async function vendorsTotal(): Promise<number | null> {
  const [profiles, places] = await Promise.all([
    readTotal(`${apiRoot()}/public/sitemap/vendors?limit=1`),
    readJson<{ data?: { places?: unknown[] } }>(`${apiRoot()}/public/sitemap/vendor-landings`, {
      headers: serverRenderHeaders(),
      next: { revalidate: 600 },
    }),
  ]);
  if (profiles === null || places === null) return null;
  return profiles + (places?.data?.places?.length ?? 0);
}

const ownTotals: Record<OwnFamily, number> = { curated: 0, popular: 0, reviews: 0, vendors: 0 };

/**
 * How many addresses each of the lists split since 4 Dec 2026 has. One whose
 * count can't be read keeps the last count this process read (none read yet:
 * one file, as before the split), and never stops the others or the index: a
 * backend from before their feeds (a rollout) has no count to give.
 */
async function readOwnTotals(): Promise<Record<OwnFamily, number>> {
  const read = await Promise.all([curatedTotal(), popularTotal(), reviewsTotal(), vendorsTotal()]);
  OWN_FAMILIES.forEach((family, i) => {
    const total = read[i];
    if (total !== null) ownTotals[family] = total;
  });
  return { ...ownTotals };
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
  const totals: Record<CountedFamily, number> = {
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
  const [m, own, community] = await Promise.all([getShardMap(), readOwnTotals(), communityFiles()]);
  const at = (family: OwnFamily) => familyFileIds(family, splitLevel(own[family]));
  return [
    STATIC_FILE_ID,
    ...at('curated'),
    ...SPLIT_FAMILIES.flatMap((family) => familyFileIds(family, m.levels[family])),
    ...at('popular'),
    ...at('reviews'),
    ...at('vendors'),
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
  const [m, own, community] = await Promise.all([
    getShardMap(),
    readOwnTotals(),
    communityFiles(true),
  ]);
  const around = (family: SplitFamily, total: number) =>
    servableLevels(total).flatMap((level) => familyFileIds(family, level));
  return [
    STATIC_FILE_ID,
    ...around('curated', own.curated),
    ...SPLIT_FAMILIES.flatMap((family) => around(family, m.totals[family])),
    ...around('popular', own.popular),
    ...around('reviews', own.reviews),
    ...around('vendors', own.vendors),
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
 * When the jobs or the companies search engines may list last changed: the
 * newest `updatedAt` among them, as the index's lastmod has it. Null when it
 * can't be read. The /jobs and /companies pages' Dataset `dateModified` (5
 * Dec 2026), which said "now" on every load whether anything changed or not.
 */
export async function listChangedAt(list: 'jobs' | 'companies'): Promise<string | null> {
  return (await fetchSitemapLastmods())[list];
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
    community: at(lm.community),
    curated: at(lm.jobLandings ?? lm.curated),
    popular: at(lm.searchAggregates),
    reviews: at(lm.reviews),
    vendors: at(lm.vendors),
  };
  const fixed: Record<number, string> = {
    // Static marketing/legal/auth pages — hardcoded in sitemap.ts, so deploy-time.
    [STATIC_FILE_ID]: PROCESS_START_ISO,
    // Help + news articles have no backing public endpoint yet, so their shards
    // are empty; the deploy stamp is the only honest signal available.
    [HELP_FILE_ID]: PROCESS_START_ISO,
    [NEWS_ARTICLES_FILE_ID]: PROCESS_START_ISO,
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
