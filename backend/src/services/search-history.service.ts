/**
 * Search-history service.
 *
 * Backs the chip-strip on the homepage hero, the listing-page chip
 * carousel, and the candidate dashboard "recent searches" widget.
 *
 * Distinct from `SavedSearch` (which is an explicit, user-named save):
 *   - SearchHistory auto-records every search the user runs.
 *   - SearchHistory dedupes by `filtersHash` so re-running the same
 *     search (its filters, words and place: `searchIdentity`) increments
 *     `hits` and bumps `updatedAt` instead of creating a new row.
 *   - SearchHistory supports guest sessions (sessionId → cookie).
 *   - Each row keeps the page its search shows (`pagePath`, `pageHash`),
 *     which the popular searches sitemap lists (4 Dec 2026).
 *
 * On login, `migrateGuestHistory(sessionId, userId)` merges the guest
 * rows into the user's history (dedup by the search each holds).
 */
import crypto from 'node:crypto';
import { prisma } from '../config/prisma';
import { Prisma, type SearchHistoryType } from '@prisma/client';
import logger from '../config/logger';
import { isFeatureEnabled } from '../config/feature-flags';
import { buildCompanySearchUrl, buildJobSearchUrl, kebabize } from '../lib/slugs';
import { keyHash } from '../utils/sitemap-buckets';
import { searchService } from './search.service';

// Cap entries per (user/session) — anything older gets pruned by a
// background job. Keeps the chip carousel fast and the table small.
const MAX_ENTRIES_PER_OWNER = 50;

// ─── Canonical hash helpers ────────────────────────────────────────────

/**
 * Build a deterministic JSON string from a filter blob — keys sorted,
 * nested objects sorted recursively, undefined/empty values stripped.
 * Two equivalent searches produce the same string regardless of input
 * ordering.
 */
function canonicalJsonString(value: unknown): string {
  if (value == null) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJsonString).join(',')}]`;
  }
  const keys = Object.keys(value as object).sort();
  const parts: string[] = [];
  for (const k of keys) {
    const v = (value as Record<string, unknown>)[k];
    if (v === undefined || v === '' || v === null) continue;
    parts.push(`${JSON.stringify(k)}:${canonicalJsonString(v)}`);
  }
  return `{${parts.join(',')}}`;
}

export function computeFiltersHash(filters: unknown): string {
  return crypto.createHash('sha256').update(canonicalJsonString(filters)).digest('hex');
}

// ─── A search: what makes it one, and the page it shows (4 Dec 2026) ───

/** What a search is made of, as recorded */
interface SearchFields {
  searchType: SearchHistoryType;
  filters: unknown;
  query?: string | null;
  location?: string | null;
}

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/**
 * What makes two searches the same one, which `filtersHash` hashes: the
 * filters, with the words and the place searched as `q` and `location`, the
 * way the listing pages' filters already hold them (so their searches hash as
 * before). The homepage search box sends those two apart from its filters,
 * so until 4 Dec 2026 its searches were told apart by experience alone: a
 * second one replaced the first in the person's history, and the popular
 * searches counted them all as one.
 */
export function searchIdentity(
  search: Pick<SearchFields, 'filters' | 'query' | 'location'>
): Record<string, unknown> {
  return {
    ...asRecord(search.filters),
    ...(search.query ? { q: search.query } : {}),
    ...(search.location ? { location: search.location } : {}),
  };
}

/** Text an address can be made from: something left once it's made an address part */
const addressText = (value: unknown): string | undefined =>
  typeof value === 'string' && kebabize(value) ? value.trim() : undefined;

/** Whole years of experience: a number (the homepage's) or its text (the listing pages') */
function wholeYears(value: unknown): number | undefined {
  const years =
    typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? +value : NaN;
  return Number.isInteger(years) && years >= 0 ? years : undefined;
}

/**
 * The page a search shows, by its landing page's address (lib/slugs): /jobs or
 * /companies when it has none, and '' for any other kind of search. Searches
 * that differ only in what the address leaves out (salary, sort, a typed
 * word's capitals) show the same page.
 */
export function searchPagePath(search: SearchFields): string {
  const f = asRecord(search.filters);
  const place = addressText(search.location) ?? addressText(f.location);
  if (search.searchType === 'COMPANY') {
    return buildCompanySearchUrl({
      category: addressText(f.category),
      industry: addressText(f.industry),
      city: place,
      collection: addressText(f.collection),
    });
  }
  if (search.searchType !== 'JOB') return '';
  return buildJobSearchUrl({
    role: addressText(search.query),
    city: place,
    category: addressText(f.category) ?? addressText(f.roleCategory),
    department: addressText(f.department),
    qualification: addressText(f.qualification),
    collection: addressText(f.collection),
    experienceYears: wholeYears(f.experienceMin),
    curatedPreset: addressText(f.preset),
  });
}

/** A search's page and the hash its sitemap file is chosen by (utils/sitemap-buckets) */
function searchPage(search: SearchFields): { pagePath: string; pageHash: string } {
  const pagePath = searchPagePath(search);
  return { pagePath, pageHash: keyHash(pagePath) };
}

// ─── Public API ────────────────────────────────────────────────────────

export interface RecordSearchInput {
  userId?: string;
  sessionId?: string;
  searchType: SearchHistoryType;
  filters: Record<string, unknown>;
  query?: string;
  location?: string;
  resultsCount?: number;
}

/**
 * How many open jobs match a keyword job search (in its location), stored
 * with the search as `matchCount` for the admin "searches that found nothing"
 * card. Other filters are left out on purpose: the card is about demand
 * nothing meets, not about a salary filter set too high.
 *
 * Null when there's no keyword or it can't be counted (search engine off or
 * failing), so a failed lookup is never mistaken for "found nothing".
 */
async function countKeywordMatches(input: RecordSearchInput): Promise<number | null> {
  const query = input.query?.trim();
  if (input.searchType !== 'JOB' || !query) return null;
  if (!(await isFeatureEnabled('enableElasticsearch'))) return null;
  try {
    const result = await searchService.searchJobs(
      query,
      { location: input.location?.trim() || undefined, from: 0, size: 1 },
      { track: false }
    );
    return typeof result.total === 'number' ? result.total : null;
  } catch (err) {
    logger.warn('search-history: counting keyword matches failed', err);
    return null;
  }
}

/**
 * Record a search. Idempotent on (owner, type, filtersHash) — increments
 * `hits` + bumps `lastSeenAt`/`updatedAt` if the same search (its filters,
 * words and place) was recorded before. Also enforces the per-owner cap by
 * pruning the oldest rows over MAX_ENTRIES_PER_OWNER.
 */
export async function recordSearch(input: RecordSearchInput) {
  if (!input.userId && !input.sessionId) {
    // Without an owner, there's no chip to display anyway. Skip.
    return null;
  }
  const filtersHash = computeFiltersHash(searchIdentity(input));
  const now = new Date();
  const matchCount = await countKeywordMatches(input);
  await adoptEarlierRow(input, filtersHash);

  // Deterministic upsert on the matching unique constraint.
  const baseData = {
    searchType: input.searchType,
    filters: input.filters as object,
    filtersHash,
    query: input.query ?? null,
    location: input.location ?? null,
    resultsCount: input.resultsCount ?? 0,
    matchCount,
    ...searchPage(input),
    lastSeenAt: now,
  };

  let row;
  if (input.userId) {
    row = await prisma.searchHistory.upsert({
      where: {
        user_unique_search: {
          userId: input.userId,
          searchType: input.searchType,
          filtersHash,
        },
      },
      create: { ...baseData, userId: input.userId },
      update: {
        ...baseData,
        hits: { increment: 1 },
      },
    });
  } else {
    row = await prisma.searchHistory.upsert({
      where: {
        session_unique_search: {
          sessionId: input.sessionId!,
          searchType: input.searchType,
          filtersHash,
        },
      },
      create: { ...baseData, sessionId: input.sessionId! },
      update: {
        ...baseData,
        hits: { increment: 1 },
      },
    });
  }

  // Prune stale entries beyond the cap (best-effort, fire-and-forget).
  pruneOverCap({ userId: input.userId, sessionId: input.sessionId }).catch((err) =>
    logger.warn('search-history prune failed', err)
  );

  return row;
}

/**
 * A search the homepage recorded before 4 Dec 2026 is under the hash of its
 * filters alone (searchIdentity). When this owner's row under that hash holds
 * this same search, it takes the search's own hash, so running the search
 * again updates it rather than adding a second row of it. A row holding
 * another search (the homepage's last one before it) stays as it is.
 */
async function adoptEarlierRow(input: RecordSearchInput, filtersHash: string): Promise<void> {
  const earlierHash = computeFiltersHash(input.filters);
  if (earlierHash === filtersHash) return;
  const owner = input.userId ? { userId: input.userId } : { sessionId: input.sessionId };
  const search = { ...owner, searchType: input.searchType };
  try {
    const [current, earlier] = await Promise.all([
      prisma.searchHistory.findFirst({ where: { ...search, filtersHash }, select: { id: true } }),
      prisma.searchHistory.findFirst({
        where: {
          ...search,
          filtersHash: earlierHash,
          query: input.query ?? null,
          location: input.location ?? null,
        },
        select: { id: true },
      }),
    ]);
    if (current || !earlier) return;
    await prisma.searchHistory.update({ where: { id: earlier.id }, data: { filtersHash } });
  } catch (err) {
    // A request recording the same search took the hash first: the upsert
    // updates that row, and this one stays as it was
    logger.debug('search-history: earlier row not adopted', err);
  }
}

async function pruneOverCap(owner: { userId?: string; sessionId?: string }) {
  const ownerWhere = owner.userId ? { userId: owner.userId } : { sessionId: owner.sessionId };
  const overflow = await prisma.searchHistory.findMany({
    where: ownerWhere,
    orderBy: { lastSeenAt: 'desc' },
    skip: MAX_ENTRIES_PER_OWNER,
    select: { id: true },
  });
  if (overflow.length === 0) return;
  await prisma.searchHistory.deleteMany({
    where: { id: { in: overflow.map((r) => r.id) } },
  });
}

export interface ListRecentInput {
  userId?: string;
  sessionId?: string;
  searchType: SearchHistoryType;
  limit?: number;
}

/**
 * Return the most-recent N searches for the chip carousel, each
 * enriched with a `newCount` delta — count of jobs (or companies)
 * matching the filters that were created/posted since `lastSeenAt`.
 */
export async function listRecent(input: ListRecentInput) {
  const limit = Math.min(input.limit ?? 12, 50);
  const ownerWhere = input.userId
    ? { userId: input.userId }
    : input.sessionId
      ? { sessionId: input.sessionId }
      : null;
  if (!ownerWhere) return [];

  const rows = await prisma.searchHistory.findMany({
    where: { ...ownerWhere, searchType: input.searchType },
    orderBy: { lastSeenAt: 'desc' },
    take: limit,
  });

  // Compute new-job-count delta for each row in parallel.
  const enriched = await Promise.all(
    rows.map(async (r) => {
      const newCount = await deltaSinceForRow(r);
      return { ...r, newCount };
    })
  );
  return enriched;
}

/**
 * Count how many jobs (or companies) match the saved filters and have
 * appeared since `lastSeenAt`. Jobs are counted by the search engine with
 * every saved filter (task 1.19), the Prisma count is the fallback.
 */
async function deltaSinceForRow(row: {
  searchType: SearchHistoryType;
  filters: unknown;
  lastSeenAt: Date;
  query: string | null;
  location: string | null;
}) {
  try {
    if (row.searchType === 'JOB' && (await isFeatureEnabled('enableElasticsearch'))) {
      try {
        const { searchPublicJobs } = await import('./public-jobs.service');
        const result = await searchPublicJobs({
          ...((row.filters ?? {}) as Record<string, unknown>),
          query: row.query ?? undefined,
          location: row.location ?? undefined,
          listedAfter: row.lastSeenAt.toISOString(),
          page: 1,
          limit: 1,
          serverRender: true,
          // Counting a saved search's new jobs: not a search of its own
          track: false,
        });
        return Number(result.pagination?.total ?? 0);
      } catch (err) {
        logger.debug('search-history: search count failed, counting in the database', err);
      }
    }
    if (row.searchType === 'JOB') {
      // Build a minimal Prisma where clause from the filters blob. We
      // intentionally only honour a small subset here (location, query,
      // skills) for cheapness; the chip badge is a "fresh approximation"
      // not a perfect ES count.
      const where: any = {
        publicSearchable: true,
        status: 'OPEN',
        // Went live since the search was last run, not written since.
        publishedAt: { gt: row.lastSeenAt },
      };
      if (row.location) where.location = { contains: row.location, mode: 'insensitive' };
      if (row.query) {
        where.OR = [
          { title: { contains: row.query, mode: 'insensitive' } },
          { description: { contains: row.query, mode: 'insensitive' } },
        ];
      }
      return prisma.jobPost.count({ where });
    }
    if (row.searchType === 'COMPANY') {
      const where: any = {
        publicSearchable: true,
        createdAt: { gt: row.lastSeenAt },
      };
      if (row.query) {
        where.OR = [
          { companyName: { contains: row.query, mode: 'insensitive' } },
          { description: { contains: row.query, mode: 'insensitive' } },
        ];
      }
      return prisma.companyProfile.count({ where });
    }
    return 0;
  } catch (err) {
    logger.warn('deltaSinceForRow failed', err);
    return 0;
  }
}

export interface DeleteHistoryInput {
  id: string;
  userId?: string;
  sessionId?: string;
}

/**
 * Delete a single chip from the user's history. Verifies ownership
 * via either userId or sessionId.
 */
export async function deleteEntry(input: DeleteHistoryInput) {
  const where: any = { id: input.id };
  if (input.userId) where.userId = input.userId;
  else if (input.sessionId) where.sessionId = input.sessionId;
  else return null;

  return prisma.searchHistory.deleteMany({ where });
}

/**
 * On login, merge guest history into the authenticated user's history. A
 * search they both have keeps the user's row, with the guest's hits added and
 * the later lastSeenAt, and the guest's copy is deleted; the rest move to the
 * user. The same search is the same type with the same hash, or with the same
 * search under another hash (searchIdentity: one side recorded it before
 * 4 Dec 2026).
 */
export async function migrateGuestHistory(sessionId: string, userId: string) {
  const guestRows = await prisma.searchHistory.findMany({
    where: { sessionId, userId: null },
  });
  if (guestRows.length === 0) return { migrated: 0, dedup: 0 };

  // The user's rows, by their hash and by the search each holds
  const userRows = await prisma.searchHistory.findMany({
    where: { userId, searchType: { in: [...new Set(guestRows.map((r) => r.searchType))] } },
    select: {
      id: true,
      searchType: true,
      filtersHash: true,
      filters: true,
      query: true,
      location: true,
      lastSeenAt: true,
    },
  });
  type Kept = { id: string; lastSeenAt: Date };
  const byHash = new Map<string, Kept>();
  const bySearch = new Map<string, Kept>();
  const searchKey = (row: (typeof userRows)[number]) =>
    `${row.searchType}:${computeFiltersHash(searchIdentity(row))}`;
  const keep = (row: (typeof userRows)[number]) => {
    const kept = { id: row.id, lastSeenAt: row.lastSeenAt };
    byHash.set(`${row.searchType}:${row.filtersHash}`, kept);
    bySearch.set(searchKey(row), kept);
  };
  userRows.forEach(keep);

  let migrated = 0;
  let dedup = 0;

  for (const row of guestRows) {
    const existing =
      byHash.get(`${row.searchType}:${row.filtersHash}`) ?? bySearch.get(searchKey(row));
    if (existing) {
      // Already have it — bump existing + delete guest copy.
      const lastSeenAt =
        row.lastSeenAt > existing.lastSeenAt ? row.lastSeenAt : existing.lastSeenAt;
      await prisma.searchHistory.update({
        where: { id: existing.id },
        data: { hits: { increment: row.hits }, lastSeenAt },
      });
      existing.lastSeenAt = lastSeenAt;
      await prisma.searchHistory.delete({ where: { id: row.id } });
      dedup += 1;
    } else {
      await prisma.searchHistory.update({
        where: { id: row.id },
        data: { userId, sessionId: null },
      });
      // A later guest row of the same search merges into this one
      keep(row);
      migrated += 1;
    }
  }
  return { migrated, dedup };
}

// ─── Popular searches: the pages people searched (4 Dec 2026) ──────────

/**
 * Pages that are never a popular search: the plain listings, in the sitemap's
 * main file, and '' (a search with no page).
 */
const NOT_POPULAR_PAGES = ['', '/jobs', '/companies'];

/** A page people searched, and when it was last recorded */
export interface PopularPage {
  path: string;
  updatedAt: Date | null;
}

/** The searches whose pages are listed: those with one, in a range of their hashes */
function popularWhere(
  range: { gte?: string; lt?: string },
  after: string | null
): Prisma.SearchHistoryWhereInput {
  return {
    pageHash: { not: null, ...range, ...(after ? { gt: after } : {}) },
    pagePath: { notIn: NOT_POPULAR_PAGES },
  };
}

/** The pages of grouped searches (one group a page) */
const pagesOf = (
  groups: Array<{ _min: { pagePath: string | null }; _max: { updatedAt: Date | null } }>
): PopularPage[] =>
  groups.flatMap((g) =>
    g._min.pagePath ? [{ path: g._min.pagePath, updatedAt: g._max.updatedAt }] : []
  );

/**
 * One popular searches sitemap file's pages: those whose hash falls in its
 * range (utils/sitemap-buckets.ts), by hash, after the last page's. A page is
 * listed once however many searches show it.
 */
export async function listPopularPagesInBucket({
  range,
  after,
  limit,
}: {
  range: { gte?: string; lt?: string };
  after: string | null;
  limit: number;
}): Promise<{ items: PopularPage[]; cursor: string | null }> {
  const groups = await prisma.searchHistory.groupBy({
    by: ['pageHash'],
    where: popularWhere(range, after),
    _min: { pagePath: true },
    _max: { updatedAt: true },
    orderBy: { pageHash: 'asc' },
    take: limit,
  });
  return {
    items: pagesOf(groups),
    cursor: groups.length === limit ? (groups[groups.length - 1].pageHash ?? null) : null,
  };
}

/** The popular search pages by position, in hash order: the feed's total's page */
export async function listPopularPagesByOffset({
  offset,
  limit,
}: {
  offset: number;
  limit: number;
}): Promise<PopularPage[]> {
  const groups = await prisma.searchHistory.groupBy({
    by: ['pageHash'],
    where: popularWhere({}, null),
    _min: { pagePath: true },
    _max: { updatedAt: true },
    orderBy: { pageHash: 'asc' },
    skip: offset,
    take: limit,
  });
  return pagesOf(groups);
}

/** How many different pages people's searches show (the plain listings left out) */
export async function countPopularPages(): Promise<number> {
  const [row] = await prisma.$queryRaw<Array<{ pages: bigint }>>`
    SELECT count(DISTINCT "pageHash") AS pages
    FROM "SearchHistory"
    WHERE "pageHash" IS NOT NULL
      AND "pagePath" NOT IN (${Prisma.join(NOT_POPULAR_PAGES)})
  `;
  return Number(row?.pages ?? 0);
}

/**
 * The most searched pages, the most searches first: what the sitemap read
 * whole before its split feed (/public/search-aggregates), for one from
 * before it (a rollout).
 */
export async function topPopularPages(limit: number): Promise<PopularPage[]> {
  const groups = await prisma.searchHistory.groupBy({
    by: ['pageHash'],
    where: popularWhere({}, null),
    _sum: { hits: true },
    _min: { pagePath: true },
    _max: { updatedAt: true },
    orderBy: { _sum: { hits: 'desc' } },
    take: limit,
  });
  return pagesOf(groups);
}

/** Rows the sweep gives their page a batch at a time, and at most in one run */
const PAGE_FILL_BATCH = 500;
const PAGE_FILL_MAX = 50_000;

/**
 * Give the rows without a page theirs (searchPage): those recorded before
 * 4 Dec 2026, or by a pod from before then during a rollout. Their dates stay
 * as they were: raw SQL, as Prisma would move `updatedAt`, the page's
 * lastmod. Run by the search-history sweep; returns how many it filled.
 */
export async function fillSearchPages(max = PAGE_FILL_MAX): Promise<number> {
  let filled = 0;
  while (filled < max) {
    const take = Math.min(PAGE_FILL_BATCH, max - filled);
    const rows = await prisma.searchHistory.findMany({
      where: { pageHash: null },
      select: { id: true, searchType: true, filters: true, query: true, location: true },
      orderBy: { id: 'asc' },
      take,
    });
    if (rows.length === 0) break;
    const idsByPage = new Map<string, string[]>();
    for (const row of rows) {
      const path = searchPagePath(row);
      idsByPage.set(path, [...(idsByPage.get(path) ?? []), row.id]);
    }
    for (const [path, ids] of idsByPage) {
      await prisma.$executeRaw`
        UPDATE "SearchHistory"
        SET "pagePath" = ${path}, "pageHash" = ${keyHash(path)}
        WHERE "id" IN (${Prisma.join(ids)}) AND "pageHash" IS NULL
      `;
    }
    filled += rows.length;
    if (rows.length < take) break;
  }
  return filled;
}
