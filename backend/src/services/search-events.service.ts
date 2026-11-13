/**
 * Search insights (10 Nov 2026): what people search for, what they open,
 * what finds nothing and where they struggle, from the searches the search
 * pages report (POST /public/search-events, one row per page of results
 * shown and per result opened, SearchEvent) and, for the engine's side,
 * OpenSearch Query Insights (search.service engineInsights).
 *
 * Read only in aggregate at /super-admin/search-insights (permission
 * `analytics.search`): queries, counts and rates; never who searched.
 * Results opened are named by what's public about them (a job's title and
 * company, a company's name; a candidate only by headline). Rows are purged
 * after 180 days (jobs/search-history.worker.ts).
 *
 * "Converted": a signed-in person who opened a job from a search applied to
 * it on Hire Adda, or went on to apply on the employer's site (an external
 * job), within 14 days.
 */
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import type { SearchEventKind, SearchEventSurface } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';

const DAY_MS = 24 * 60 * 60 * 1000;
/** How long rows are kept */
export const SEARCH_EVENT_TTL_DAYS = 180;
/** Opening a job counts as converted when the application follows within this */
const CONVERSION_WINDOW = '14 days';

const SURFACES = ['JOBS', 'CANDIDATE_JOBS', 'CANDIDATES', 'COMPANIES'] as const;

// ═══════════════════════════════════════════════════════════════════════
// Recording what the search pages report
// ═══════════════════════════════════════════════════════════════════════

const text = (max: number) =>
  z.preprocess(
    (v) => (typeof v === 'string' ? v : v === null ? undefined : v),
    z.string().max(max).optional()
  );

/** Ratings a FEEDBACK report may give ("How relevant do you find these jobs?") */
export const RELEVANCE_RATINGS = { NOT_USEFUL: 1, NEUTRAL: 2, VERY_USEFUL: 3 } as const;

/** The most filters one search report keeps, and the longest value */
const MAX_FILTERS = 30;
const MAX_FILTER_VALUE = 200;
/** A filter's name as the search pages write it ("experienceMin", "role") */
const FILTER_NAME = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
/**
 * Never kept as a filter: the words and place (their own columns), paging and
 * order, and where the person is (a "near me" search is kept as `nearMe`).
 */
const NOT_A_FILTER = new Set([
  'q',
  'keyword',
  'location',
  'page',
  'limit',
  'cursor',
  'from',
  'size',
  'sortBy',
  'latitude',
  'longitude',
  'lat',
  'lng',
]);

/**
 * A results page's path as kept: a site path only, without its query or
 * fragment, at most 200 characters; null for anything else.
 */
export function keptPath(path: string | undefined): string | null {
  if (typeof path !== 'string') return null;
  const bare = path.split(/[?#]/)[0].trim();
  if (!/^\/[A-Za-z0-9\-._~/%[\]@!$&'()*+,;=:]*$/.test(bare) || bare.startsWith('//')) return null;
  return bare.slice(0, 200);
}

/**
 * A search's filters as kept: known shapes only, names sorted (so the same
 * filters group as one), values trimmed. {} when it had none.
 */
export function keptFilters(filters: Record<string, string>): Record<string, string> {
  const kept: Record<string, string> = {};
  for (const name of Object.keys(filters).sort()) {
    if (!FILTER_NAME.test(name) || NOT_A_FILTER.has(name)) continue;
    const value = String(filters[name] ?? '')
      .trim()
      .slice(0, MAX_FILTER_VALUE);
    if (value) kept[name] = value;
  }
  return kept;
}

/**
 * One report: a page of results shown, a result opened from them, or how
 * relevant the results felt (FEEDBACK, with its rating and the search it rates).
 */
export const searchEventSchema = z.object({
  kind: z.enum(['SEARCH', 'CLICK', 'FEEDBACK']),
  searchId: z.string().uuid(),
  surface: z.enum(SURFACES),
  query: text(500),
  location: text(200),
  resultCount: z.number().int().min(0).max(100_000_000).nullish(),
  page: z.number().int().min(1).max(100_000).nullish(),
  correctedQuery: text(500),
  relaxed: z.boolean().optional(),
  personalized: z.boolean().optional(),
  resultId: text(64),
  position: z.number().int().min(1).max(1_000_000).nullish(),
  /** FEEDBACK: 1 not useful, 2 neutral, 3 very useful */
  rating: z.number().int().min(1).max(3).nullish(),
  /** The person declined analytics: counted, never identified */
  anonymous: z.boolean().optional(),
  /**
   * SEARCH: the filters it ran with besides its words and place, a landing
   * page's own included (lib/search-analytics.ts searchFiltersOf)
   */
  filters: z
    .record(z.string().max(40), z.string().max(MAX_FILTER_VALUE))
    .refine((f) => Object.keys(f).length <= MAX_FILTERS, 'Too many filters')
    .optional(),
  /** SEARCH that found nothing: what its words found alone (the search response's `wordsAlone`) */
  wordsAlone: z.number().int().min(0).max(100_000_000).nullish(),
  /** SEARCH: the page the results were shown on, its path ("/companies/meesho/jobs") */
  path: text(300),
});
export type SearchEventInput = z.infer<typeof searchEventSchema>;

export const searchEventsBodySchema = z.object({
  events: z.array(searchEventSchema).min(1).max(20),
});

/** Lower case, spaces collapsed, at most 200 characters; null when empty. */
export function normaliseQuery(query: string | null | undefined): string | null {
  if (typeof query !== 'string') return null;
  const q = query.replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 200);
  return q || null;
}

const BOT_AGENT =
  /bot|crawl|spider|slurp|facebookexternalhit|embedly|preview|headless|lighthouse|pingdom|monitor/i;

/**
 * Store what a search page reported. Robots aren't counted; a person who
 * declined analytics is counted without their account or session; a click
 * without what was opened, or where it was, is dropped.
 */
export async function recordSearchEvents(
  events: SearchEventInput[],
  owner: { userId?: string; sessionId?: string },
  userAgent: string | undefined
): Promise<number> {
  if (!userAgent || BOT_AGENT.test(userAgent)) return 0;
  const rows: Prisma.SearchEventCreateManyInput[] = [];
  for (const e of events) {
    const identified = !e.anonymous;
    const base = {
      kind: e.kind as SearchEventKind,
      searchId: e.searchId,
      surface: e.surface as SearchEventSurface,
      query: normaliseQuery(e.query),
      location: e.location?.trim().slice(0, 120) || null,
      page: e.page ?? null,
      userId: identified ? (owner.userId ?? null) : null,
      sessionId: identified && !owner.userId ? (owner.sessionId ?? null) : null,
    };
    if (e.kind === 'SEARCH') {
      const resultCount = e.resultCount ?? 0;
      rows.push({
        ...base,
        resultCount,
        correctedQuery: normaliseQuery(e.correctedQuery),
        relaxed: e.relaxed === true,
        personalized: e.personalized === true,
        // A page older than 12 Nov 2026 sends none: left null (not recorded)
        ...(e.filters ? { filters: keptFilters(e.filters) } : {}),
        path: keptPath(e.path),
        // Only for a search that found nothing: the words alone found this many
        ...(resultCount === 0 && typeof e.wordsAlone === 'number'
          ? { wordsAlone: e.wordsAlone }
          : {}),
      });
    } else if (e.kind === 'FEEDBACK') {
      // How relevant the search's results felt; nothing without an answer
      if (!e.rating) continue;
      rows.push({ ...base, rating: e.rating, resultCount: e.resultCount ?? null });
    } else {
      if (!e.resultId || !e.position) continue;
      rows.push({ ...base, resultId: e.resultId, position: e.position });
    }
  }
  if (rows.length === 0) return 0;
  const { count } = await prisma.searchEvent.createMany({ data: rows });
  return count;
}

/** Rows past their keeping time (the search-history sweep). */
export async function purgeOldSearchEvents(now = new Date()): Promise<number> {
  const { count } = await prisma.searchEvent.deleteMany({
    where: { createdAt: { lt: new Date(now.getTime() - SEARCH_EVENT_TTL_DAYS * DAY_MS) } },
  });
  return count;
}

// ═══════════════════════════════════════════════════════════════════════
// The period and the search asked about
// ═══════════════════════════════════════════════════════════════════════

const instant = z.preprocess(
  (v) => (v === '' || v === null ? undefined : v),
  z
    .string()
    .max(40)
    .refine((v) => !Number.isNaN(Date.parse(v)), 'Not a date')
    .optional()
);

export const searchInsightsQuerySchema = z.object({
  from: instant,
  to: instant,
  surface: z.enum(['ALL', ...SURFACES]).optional(),
  limit: z.coerce.number().int().min(5).max(100).optional(),
});

export interface SearchInsightsScope {
  from: Date;
  to: Date;
  surface: SearchEventSurface | null;
  limit: number;
}

/** The period asked for (the last 30 days by default), the search and the list length. */
export function scopeOf(
  q: z.infer<typeof searchInsightsQuerySchema>,
  now = new Date()
): SearchInsightsScope {
  const to = q.to ? new Date(q.to) : now;
  const from = q.from ? new Date(q.from) : new Date(to.getTime() - 30 * DAY_MS);
  const [a, b] = from <= to ? [from, to] : [to, from];
  return {
    from: a,
    to: b,
    surface: q.surface && q.surface !== 'ALL' ? (q.surface as SearchEventSurface) : null,
    limit: q.limit ?? 25,
  };
}

/** The rows of a scope: its period and, when asked, one search page. */
function where(scope: SearchInsightsScope, alias = ''): Prisma.Sql {
  const col = (name: string) => Prisma.raw(alias ? `${alias}."${name}"` : `"${name}"`);
  return Prisma.sql`${col('createdAt')} >= ${scope.from} AND ${col('createdAt')} <= ${scope.to}${
    scope.surface
      ? Prisma.sql` AND ${col('surface')} = ${scope.surface}::"SearchEventSurface"`
      : Prisma.empty
  }`;
}

const num = (v: unknown): number => {
  if (typeof v === 'bigint') return Number(v);
  if (typeof v === 'number') return v;
  if (v instanceof Prisma.Decimal) return v.toNumber();
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
/** A timestamp from a row as ISO (Prisma gives Date objects). */
const isoOf = (v: unknown): string =>
  v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString();
const share = (part: number, whole: number) => (whole > 0 ? Math.min(1, part / whole) : null);
const jobsSurface = (scope: SearchInsightsScope) =>
  scope.surface === null || scope.surface === 'JOBS' || scope.surface === 'CANDIDATE_JOBS';

// ═══════════════════════════════════════════════════════════════════════
// The overview
// ═══════════════════════════════════════════════════════════════════════

export interface SearchInsightsSummary {
  from: string;
  to: string;
  searches: number;
  /** Different people (signed in, or a guest's session) who searched */
  searchers: number;
  clicks: number;
  /** Searches where something was opened */
  clickedSearches: number;
  clickRate: number | null;
  zeroResultSearches: number;
  zeroResultRate: number | null;
  /**
   * Of the searches, those with words typed, and those of them that found
   * nothing. The rest are results pages browsed without words (the job
   * search, a landing page, a place's page).
   */
  wordSearches: number;
  wordSearchesNothing: number;
  wordNothingRate: number | null;
  /** Results pages browsed without words, and those that showed nothing */
  browsedPages: number;
  browsedPagesNothing: number;
  browsedNothingRate: number | null;
  /**
   * Searches by visitors who can't be counted as people: they declined
   * analytics, or were guests without a search session. `searchers` counts
   * only the people who can.
   */
  unidentifiedSearches: number;
  /** Searches whose words were corrected to find something */
  correctedSearches: number;
  /** Searches that found results only with some of the words */
  relaxedSearches: number;
  /** Searches ranked for a signed-in candidate's profile */
  personalizedSearches: number;
  personalizedClickRate: number | null;
  otherClickRate: number | null;
  /** Where in the list what was opened was, on average (1 = first) */
  avgClickPosition: number | null;
  /** Jobs opened by signed-in people, and how many they then applied to */
  conversions: { opened: number; converted: number; rate: number | null } | null;
  bySurface: Array<{
    surface: SearchEventSurface;
    searches: number;
    clickRate: number | null;
    zeroResultRate: number | null;
    /** With words typed, and their share that found nothing */
    wordSearches: number;
    wordNothingRate: number | null;
    /** Browsed without words: the share of those pages that showed nothing */
    browsedNothingRate: number | null;
  }>;
  byDay: Array<{
    day: string;
    searches: number;
    clicked: number;
    zeroResults: number;
    /** Of the searches, those with words typed */
    wordSearches: number;
  }>;
  /** Clicks by place in the list: 1 … 10, and "11+" */
  positions: Array<{ position: string; clicks: number }>;
}

export async function searchInsightsSummary(
  scope: SearchInsightsScope
): Promise<SearchInsightsSummary> {
  const w = where(scope);
  const [totals] = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    WITH s AS (
      SELECT "searchId",
             min(coalesce("userId", "sessionId")) AS who,
             bool_or(query IS NOT NULL) AS worded,
             bool_or("resultCount" = 0) AS nothing,
             bool_or("correctedQuery" IS NOT NULL) AS corrected,
             bool_or(relaxed) AS relaxed,
             bool_or(personalized) AS personalized
      FROM "SearchEvent"
      WHERE kind = 'SEARCH' AND ${w}
      GROUP BY "searchId"
    ),
    c AS (
      SELECT "searchId", count(*) AS clicks, avg(position) AS position
      FROM "SearchEvent"
      WHERE kind = 'CLICK' AND ${w}
      GROUP BY "searchId"
    )
    SELECT
      (SELECT count(*) FROM s) AS searches,
      (SELECT count(DISTINCT who) FROM s) AS searchers,
      (SELECT count(*) FROM s WHERE who IS NULL) AS unidentified,
      (SELECT count(*) FROM s WHERE worded) AS worded,
      (SELECT count(*) FROM s WHERE worded AND nothing) AS worded_nothing,
      (SELECT count(*) FROM s WHERE NOT worded AND nothing) AS browsed_nothing,
      (SELECT coalesce(sum(clicks), 0) FROM c) AS clicks,
      (SELECT count(*) FROM s JOIN c USING ("searchId")) AS clicked,
      (SELECT count(*) FROM s WHERE nothing) AS zero,
      (SELECT count(*) FROM s WHERE corrected) AS corrected,
      (SELECT count(*) FROM s WHERE relaxed) AS relaxed,
      (SELECT count(*) FROM s WHERE personalized) AS personalized,
      (SELECT count(*) FROM s JOIN c USING ("searchId") WHERE s.personalized) AS personalized_clicked,
      (SELECT count(*) FROM s JOIN c USING ("searchId") WHERE NOT s.personalized) AS other_clicked,
      (SELECT sum(clicks * position) / nullif(sum(clicks), 0) FROM c) AS position
  `;
  const searches = num(totals?.searches);
  const clicked = num(totals?.clicked);
  const zero = num(totals?.zero);
  const personalized = num(totals?.personalized);
  const worded = num(totals?.worded);
  const wordedNothing = num(totals?.worded_nothing);
  const browsed = searches - worded;
  const browsedNothing = num(totals?.browsed_nothing);

  const bySurfaceRows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    WITH s AS (
      SELECT "searchId", min(surface::text) AS surface, bool_or(query IS NOT NULL) AS worded,
             bool_or("resultCount" = 0) AS nothing
      FROM "SearchEvent"
      WHERE kind = 'SEARCH' AND ${w}
      GROUP BY "searchId"
    ),
    c AS (SELECT DISTINCT "searchId" FROM "SearchEvent" WHERE kind = 'CLICK' AND ${w})
    SELECT s.surface,
           count(*) AS searches,
           count(c."searchId") AS clicked,
           count(*) FILTER (WHERE s.nothing) AS zero,
           count(*) FILTER (WHERE s.worded) AS worded,
           count(*) FILTER (WHERE s.worded AND s.nothing) AS worded_nothing,
           count(*) FILTER (WHERE NOT s.worded AND s.nothing) AS browsed_nothing
    FROM s LEFT JOIN c USING ("searchId")
    GROUP BY s.surface
    ORDER BY searches DESC
  `;

  const dayRows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    WITH s AS (
      SELECT "searchId",
             to_char(min(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata'), 'YYYY-MM-DD') AS day,
             bool_or(query IS NOT NULL) AS worded,
             bool_or("resultCount" = 0) AS nothing
      FROM "SearchEvent"
      WHERE kind = 'SEARCH' AND ${w}
      GROUP BY "searchId"
    ),
    c AS (SELECT DISTINCT "searchId" FROM "SearchEvent" WHERE kind = 'CLICK' AND ${w})
    SELECT s.day,
           count(*) AS searches,
           count(c."searchId") AS clicked,
           count(*) FILTER (WHERE s.nothing) AS zero,
           count(*) FILTER (WHERE s.worded) AS worded
    FROM s LEFT JOIN c USING ("searchId")
    GROUP BY s.day
    ORDER BY s.day
  `;

  const positionRows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    SELECT CASE WHEN position <= 10 THEN position::text ELSE '11+' END AS position,
           count(*) AS clicks
    FROM "SearchEvent"
    WHERE kind = 'CLICK' AND position IS NOT NULL AND ${w}
    GROUP BY 1
  `;
  const positionOrder = (p: string) => (p === '11+' ? 11 : Number(p));
  const positions = positionRows
    .map((r) => ({ position: String(r.position), clicks: num(r.clicks) }))
    .sort((a, b) => positionOrder(a.position) - positionOrder(b.position));

  let conversions: SearchInsightsSummary['conversions'] = null;
  if (jobsSurface(scope)) {
    const [conv] = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      WITH opened AS (
        SELECT DISTINCT ON ("userId", "resultId") "userId", "resultId", "createdAt"
        FROM "SearchEvent"
        WHERE kind = 'CLICK' AND "userId" IS NOT NULL AND "resultId" IS NOT NULL
          AND surface IN ('JOBS', 'CANDIDATE_JOBS') AND ${w}
        ORDER BY "userId", "resultId", "createdAt"
      )
      SELECT count(*) AS opened,
             count(*) FILTER (WHERE
               EXISTS (
                 SELECT 1 FROM "JobApplication" a
                 JOIN "CandidateProfile" cp ON cp.id = a."candidateId"
                 WHERE cp."userId" = opened."userId" AND a."jobId" = opened."resultId"
                   AND a."appliedAt" >= opened."createdAt"
                   AND a."appliedAt" < opened."createdAt" + ${CONVERSION_WINDOW}::interval
               )
               OR EXISTS (
                 SELECT 1 FROM "ExternalApplyLead" l
                 WHERE l."userId" = opened."userId" AND l."jobPostId" = opened."resultId"
                   AND l."lastAt" >= opened."createdAt"
                   AND l."firstAt" < opened."createdAt" + ${CONVERSION_WINDOW}::interval
               )
             ) AS converted
      FROM opened
    `;
    const opened = num(conv?.opened);
    const converted = num(conv?.converted);
    conversions = { opened, converted, rate: share(converted, opened) };
  }

  return {
    from: scope.from.toISOString(),
    to: scope.to.toISOString(),
    searches,
    searchers: num(totals?.searchers),
    clicks: num(totals?.clicks),
    clickedSearches: clicked,
    clickRate: share(clicked, searches),
    zeroResultSearches: zero,
    zeroResultRate: share(zero, searches),
    wordSearches: worded,
    wordSearchesNothing: wordedNothing,
    wordNothingRate: share(wordedNothing, worded),
    browsedPages: browsed,
    browsedPagesNothing: browsedNothing,
    browsedNothingRate: share(browsedNothing, browsed),
    unidentifiedSearches: num(totals?.unidentified),
    correctedSearches: num(totals?.corrected),
    relaxedSearches: num(totals?.relaxed),
    personalizedSearches: personalized,
    personalizedClickRate: share(num(totals?.personalized_clicked), personalized),
    otherClickRate: share(num(totals?.other_clicked), searches - personalized),
    avgClickPosition: totals?.position === null ? null : num(totals?.position) || null,
    conversions,
    bySurface: bySurfaceRows.map((r) => ({
      surface: String(r.surface) as SearchEventSurface,
      searches: num(r.searches),
      clickRate: share(num(r.clicked), num(r.searches)),
      zeroResultRate: share(num(r.zero), num(r.searches)),
      wordSearches: num(r.worded),
      wordNothingRate: share(num(r.worded_nothing), num(r.worded)),
      browsedNothingRate: share(num(r.browsed_nothing), num(r.searches) - num(r.worded)),
    })),
    byDay: dayRows.map((r) => ({
      day: String(r.day),
      searches: num(r.searches),
      clicked: num(r.clicked),
      zeroResults: num(r.zero),
      wordSearches: num(r.worded),
    })),
    positions,
  };
}

// ═══════════════════════════════════════════════════════════════════════
// The searches people make
// ═══════════════════════════════════════════════════════════════════════

export interface TopQuery {
  query: string;
  searches: number;
  people: number;
  avgResults: number | null;
  clickRate: number | null;
  zeroResultRate: number | null;
  /** Of the jobs opened from it by signed-in people, applied to */
  converted: number;
  lastSeen: string;
}

/** The most searched words, with how well they do. */
export async function topSearchQueries(scope: SearchInsightsScope): Promise<TopQuery[]> {
  const w = where(scope);
  const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    WITH s AS (
      SELECT "searchId", min(query) AS query, min(coalesce("userId", "sessionId")) AS who,
             max("resultCount") AS results, max("createdAt") AS at
      FROM "SearchEvent"
      WHERE kind = 'SEARCH' AND query IS NOT NULL AND ${w}
      GROUP BY "searchId"
    ),
    c AS (SELECT DISTINCT "searchId" FROM "SearchEvent" WHERE kind = 'CLICK' AND ${w})
    SELECT s.query,
           count(*) AS searches,
           count(DISTINCT s.who) AS people,
           avg(s.results) AS results,
           count(c."searchId") AS clicked,
           count(*) FILTER (WHERE s.results = 0) AS zero,
           max(s.at) AS last_seen
    FROM s LEFT JOIN c USING ("searchId")
    GROUP BY s.query
    ORDER BY searches DESC, people DESC, s.query
    LIMIT ${scope.limit}
  `;
  const converted = await convertedByQuery(
    scope,
    rows.map((r) => String(r.query))
  );
  return rows.map((r) => ({
    query: String(r.query),
    searches: num(r.searches),
    people: num(r.people),
    avgResults: r.results === null ? null : Math.round(num(r.results)),
    clickRate: share(num(r.clicked), num(r.searches)),
    zeroResultRate: share(num(r.zero), num(r.searches)),
    converted: converted.get(String(r.query)) ?? 0,
    lastSeen: isoOf(r.last_seen),
  }));
}

/** For each query: jobs opened from it by signed-in people and then applied to. */
async function convertedByQuery(
  scope: SearchInsightsScope,
  queries: string[]
): Promise<Map<string, number>> {
  if (queries.length === 0 || !jobsSurface(scope)) return new Map();
  const w = where(scope, 'c');
  const rows = await prisma.$queryRaw<Array<{ query: string; converted: bigint }>>`
    WITH opened AS (
      SELECT DISTINCT ON (c."userId", c."resultId", s.query)
             s.query, c."userId", c."resultId", c."createdAt"
      FROM "SearchEvent" c
      JOIN "SearchEvent" s ON s."searchId" = c."searchId" AND s.kind = 'SEARCH'
      WHERE c.kind = 'CLICK' AND c."userId" IS NOT NULL AND c."resultId" IS NOT NULL
        AND c.surface IN ('JOBS', 'CANDIDATE_JOBS') AND ${w}
        AND s.query IN (${Prisma.join(queries)})
      ORDER BY c."userId", c."resultId", s.query, c."createdAt"
    )
    SELECT query, count(*) AS converted
    FROM opened
    WHERE EXISTS (
            SELECT 1 FROM "JobApplication" a
            JOIN "CandidateProfile" cp ON cp.id = a."candidateId"
            WHERE cp."userId" = opened."userId" AND a."jobId" = opened."resultId"
              AND a."appliedAt" >= opened."createdAt"
              AND a."appliedAt" < opened."createdAt" + ${CONVERSION_WINDOW}::interval
          )
       OR EXISTS (
            SELECT 1 FROM "ExternalApplyLead" l
            WHERE l."userId" = opened."userId" AND l."jobPostId" = opened."resultId"
              AND l."lastAt" >= opened."createdAt"
              AND l."firstAt" < opened."createdAt" + ${CONVERSION_WINDOW}::interval
          )
    GROUP BY query
  `;
  return new Map(rows.map((r) => [r.query, Number(r.converted)]));
}

export interface TrendingQuery {
  query: string;
  /** Searches in the latest stretch (the last 7 days, or the whole period when shorter) */
  recent: number;
  /** In the stretch just before it */
  previous: number;
  /** The change: 1.5 = half as many again; null when it is new */
  growth: number | null;
}

/** What is being searched for more than before: the latest stretch against the one before. */
export async function trendingSearchQueries(scope: SearchInsightsScope): Promise<TrendingQuery[]> {
  const spanMs = Math.min(7 * DAY_MS, scope.to.getTime() - scope.from.getTime());
  const recentFrom = new Date(scope.to.getTime() - spanMs);
  const previousFrom = new Date(recentFrom.getTime() - spanMs);
  const surface = scope.surface
    ? Prisma.sql`AND surface = ${scope.surface}::"SearchEventSurface"`
    : Prisma.empty;
  const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    WITH s AS (
      SELECT "searchId", min(query) AS query, min("createdAt") AS at
      FROM "SearchEvent"
      WHERE kind = 'SEARCH' AND query IS NOT NULL
        AND "createdAt" >= ${previousFrom} AND "createdAt" <= ${scope.to} ${surface}
      GROUP BY "searchId"
    )
    SELECT query,
           count(*) FILTER (WHERE at >= ${recentFrom}) AS recent,
           count(*) FILTER (WHERE at < ${recentFrom}) AS previous
    FROM s
    GROUP BY query
    HAVING count(*) FILTER (WHERE at >= ${recentFrom}) >= 2
    ORDER BY count(*) FILTER (WHERE at >= ${recentFrom})
               - count(*) FILTER (WHERE at < ${recentFrom}) DESC,
             recent DESC
    LIMIT ${scope.limit}
  `;
  return rows
    .map((r) => {
      const recent = num(r.recent);
      const previous = num(r.previous);
      return {
        query: String(r.query),
        recent,
        previous,
        growth: previous > 0 ? recent / previous - 1 : null,
      };
    })
    .filter((r) => r.growth === null || r.growth > 0);
}

// ═══════════════════════════════════════════════════════════════════════
// Where people struggle
// ═══════════════════════════════════════════════════════════════════════

/**
 * The filters a row of searches ran with (SearchEvent.filters), and the
 * names of the companies they name, for the table to say ("Meesho ›
 * Logistics · 0–1 yrs").
 */
export interface SearchFiltersShown {
  /**
   * The filters, when every search of the row had the same; {} for none;
   * null when they weren't recorded (before 12 Nov 2026) or differed
   */
  filters: Record<string, string> | null;
  /** How many different sets of filters the row's searches had (0: not recorded) */
  filterSets: number;
  /** Company names for `company` (a page's slug) and `employer` (the Company filter's id) */
  filterNames: Record<string, string>;
}

export interface NotFoundQuery extends SearchFiltersShown {
  query: string;
  location: string | null;
  searches: number;
  people: number;
  /** Found nothing at all: the words alone found nothing either, or it wasn't known then */
  nothing: number;
  /** Rescued by a corrected spelling */
  corrected: number;
  /** Rescued by matching only some of the words */
  relaxed: number;
  /** The correction usually searched instead */
  usualCorrection: string | null;
  lastSeen: string;
}

/** One search as reported: its words, place, filters and what it found. */
const searchesOf = (w: Prisma.Sql) => Prisma.sql`
  SELECT "searchId", min(query) AS query, min(location) AS location,
         max(filters::text) AS filters,
         min(coalesce("userId", "sessionId")) AS who,
         bool_or("resultCount" = 0) AS nothing,
         max("wordsAlone") FILTER (WHERE "resultCount" = 0) AS words_alone,
         bool_or("correctedQuery" IS NOT NULL) AS corrected,
         bool_or(relaxed) AS relaxed,
         min("correctedQuery") AS correction,
         max("createdAt") AS at
  FROM "SearchEvent"
  WHERE kind = 'SEARCH' AND query IS NOT NULL AND ${w}
  GROUP BY "searchId"
`;

/** A row's filters as stored (jsonb as text), or null. */
function filtersOf(text: unknown): Record<string, string> | null {
  if (typeof text !== 'string') return null;
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, string>)
      : null;
  } catch {
    return null;
  }
}

/**
 * The names of the companies rows' filters name: a page's `company` (its
 * slug) and the Company filter's `employer` (an id). One read for all rows.
 */
async function withFilterNames<T extends { filters: Record<string, string> | null }>(
  rows: T[]
): Promise<Array<T & { filterNames: Record<string, string> }>> {
  const slugs = new Set<string>();
  const ids = new Set<string>();
  for (const r of rows) {
    if (r.filters?.company) slugs.add(r.filters.company.toLowerCase());
    if (r.filters?.employer && /^[0-9a-f-]{36}$/i.test(r.filters.employer)) {
      ids.add(r.filters.employer.toLowerCase());
    }
  }
  const named =
    slugs.size + ids.size > 0
      ? await prisma.companyProfile
          .findMany({
            where: { OR: [{ slug: { in: [...slugs] } }, { id: { in: [...ids] } }] },
            select: { id: true, slug: true, companyName: true },
          })
          .catch(() => [])
      : [];
  const bySlug = new Map(named.map((c) => [String(c.slug ?? '').toLowerCase(), c.companyName]));
  const byId = new Map(named.map((c) => [c.id.toLowerCase(), c.companyName]));
  return rows.map((r) => {
    const names: Record<string, string> = {};
    const company = r.filters?.company && bySlug.get(r.filters.company.toLowerCase());
    const employer = r.filters?.employer && byId.get(r.filters.employer.toLowerCase());
    if (company) names.company = company;
    if (employer) names.employer = employer;
    return { ...r, filterNames: names };
  });
}

/**
 * Searches whose words, as typed, found nothing: still nothing (the words
 * alone found nothing either, or that wasn't recorded yet), or rescued by a
 * correction. A search that only its filters emptied is in
 * filtersLeftNothingQueries instead.
 */
export async function notFoundQueries(scope: SearchInsightsScope): Promise<NotFoundQuery[]> {
  const w = where(scope);
  const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    WITH s AS (${searchesOf(w)})
    SELECT query, location,
           count(*) AS searches,
           count(DISTINCT who) AS people,
           count(*) FILTER (WHERE nothing) AS nothing,
           count(*) FILTER (WHERE corrected) AS corrected,
           count(*) FILTER (WHERE relaxed) AS relaxed,
           mode() WITHIN GROUP (ORDER BY correction) AS correction,
           count(DISTINCT filters) AS filter_sets,
           max(filters) AS filters,
           max(at) AS last_seen
    FROM s
    WHERE (nothing AND coalesce(words_alone, 0) = 0) OR corrected OR relaxed
    GROUP BY query, location
    ORDER BY searches DESC, people DESC, query
    LIMIT ${scope.limit}
  `;
  return withFilterNames(
    rows.map((r) => {
      const filterSets = num(r.filter_sets);
      return {
        query: String(r.query),
        location: r.location === null ? null : String(r.location),
        searches: num(r.searches),
        people: num(r.people),
        nothing: num(r.nothing),
        corrected: num(r.corrected),
        relaxed: num(r.relaxed),
        usualCorrection: r.correction === null ? null : String(r.correction),
        // One set for every search: shown; several: only how many
        filters: filterSets === 1 ? filtersOf(r.filters) : null,
        filterSets,
        lastSeen: isoOf(r.last_seen),
      };
    })
  );
}

export interface FiltersLeftNothingQuery extends SearchFiltersShown {
  query: string;
  location: string | null;
  searches: number;
  people: number;
  /** What the words found alone, with no filter (the most seen) */
  wordsAlone: number;
  lastSeen: string;
}

/**
 * Searches whose words find something, but nothing with the filters they
 * ran with: a landing page narrower than the visitor expected (its company
 * or role), or filters that rule out every match. One row per search as it
 * ran: its words, place and filters.
 */
export async function filtersLeftNothingQueries(
  scope: SearchInsightsScope
): Promise<FiltersLeftNothingQuery[]> {
  const w = where(scope);
  const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    WITH s AS (${searchesOf(w)})
    SELECT query, location, filters,
           count(*) AS searches,
           count(DISTINCT who) AS people,
           max(words_alone) AS words_alone,
           max(at) AS last_seen
    FROM s
    WHERE nothing AND words_alone > 0
    GROUP BY query, location, filters
    ORDER BY searches DESC, people DESC, query
    LIMIT ${scope.limit}
  `;
  return withFilterNames(
    rows.map((r) => ({
      query: String(r.query),
      location: r.location === null ? null : String(r.location),
      filters: filtersOf(r.filters),
      filterSets: r.filters === null ? 0 : 1,
      searches: num(r.searches),
      people: num(r.people),
      wordsAlone: num(r.words_alone),
      lastSeen: isoOf(r.last_seen),
    }))
  );
}

export interface EmptyPageVisit extends SearchFiltersShown {
  surface: SearchEventSurface;
  /** The page's path ("/companies/capgemini/jobs/work-from-home-jobs"); null before 12 Nov 2026 */
  path: string | null;
  location: string | null;
  /** Times it was opened and showed nothing */
  visits: number;
  people: number;
  lastSeen: string;
}

/**
 * Results pages opened without words that showed nothing: a landing page
 * whose jobs have closed, a menu link with nothing behind it, or filters the
 * visitor chose. One row per page, place and filters.
 */
export async function emptyPagesVisited(scope: SearchInsightsScope): Promise<EmptyPageVisit[]> {
  const w = where(scope);
  const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    WITH s AS (
      SELECT "searchId", min(surface::text) AS surface, max(path) AS path,
             min(location) AS location, max(filters::text) AS filters,
             min(coalesce("userId", "sessionId")) AS who,
             bool_or("resultCount" = 0) AS nothing,
             max("createdAt") AS at
      FROM "SearchEvent"
      WHERE kind = 'SEARCH' AND query IS NULL AND ${w}
      GROUP BY "searchId"
    )
    SELECT surface, path, location, filters,
           count(*) AS visits,
           count(DISTINCT who) AS people,
           max(at) AS last_seen
    FROM s
    WHERE nothing
    GROUP BY surface, path, location, filters
    ORDER BY visits DESC, last_seen DESC
    LIMIT ${scope.limit}
  `;
  return withFilterNames(
    rows.map((r) => ({
      surface: String(r.surface) as SearchEventSurface,
      path: r.path === null ? null : String(r.path),
      location: r.location === null ? null : String(r.location),
      filters: filtersOf(r.filters),
      filterSets: r.filters === null ? 0 : 1,
      visits: num(r.visits),
      people: num(r.people),
      lastSeen: isoOf(r.last_seen),
    }))
  );
}

export interface UnopenedQuery {
  query: string;
  searches: number;
  /** Of them, nothing was opened */
  unopened: number;
  avgResults: number | null;
}

/** Searches that found results people didn't open: likely the wrong results. */
export async function unopenedQueries(scope: SearchInsightsScope): Promise<UnopenedQuery[]> {
  const w = where(scope);
  const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    WITH s AS (
      SELECT "searchId", min(query) AS query, max("resultCount") AS results
      FROM "SearchEvent"
      WHERE kind = 'SEARCH' AND query IS NOT NULL AND ${w}
      GROUP BY "searchId"
    ),
    c AS (SELECT DISTINCT "searchId" FROM "SearchEvent" WHERE kind = 'CLICK' AND ${w})
    SELECT s.query,
           count(*) AS searches,
           count(*) FILTER (WHERE c."searchId" IS NULL) AS unopened,
           avg(s.results) AS results
    FROM s LEFT JOIN c USING ("searchId")
    WHERE s.results > 0
    GROUP BY s.query
    HAVING count(*) >= 3
       AND count(*) FILTER (WHERE c."searchId" IS NULL) >= 0.7 * count(*)
    ORDER BY unopened DESC, searches DESC
    LIMIT ${scope.limit}
  `;
  return rows.map((r) => ({
    query: String(r.query),
    searches: num(r.searches),
    unopened: num(r.unopened),
    avgResults: r.results === null ? null : Math.round(num(r.results)),
  }));
}

export interface Reformulation {
  query: string;
  /** What the same people searched next, within three minutes, opening nothing first */
  instead: string;
  times: number;
}

/**
 * Searches people gave up on and rewrote: the same person searching again
 * within three minutes without opening anything. The pairs show missing
 * synonyms and spellings ("sde fresher" → "software engineer fresher").
 */
export async function searchReformulations(scope: SearchInsightsScope): Promise<Reformulation[]> {
  const w = where(scope);
  const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    WITH s AS (
      SELECT "searchId", coalesce("userId", "sessionId") AS who, min(query) AS query,
             min("createdAt") AS at
      FROM "SearchEvent"
      WHERE kind = 'SEARCH' AND coalesce("userId", "sessionId") IS NOT NULL AND ${w}
      GROUP BY "searchId", coalesce("userId", "sessionId")
    ),
    seq AS (
      SELECT s.*, lead(query) OVER w AS next_query, lead(at) OVER w AS next_at
      FROM s
      WINDOW w AS (PARTITION BY who ORDER BY at)
    )
    SELECT query, next_query AS instead, count(*) AS times
    FROM seq
    WHERE query IS NOT NULL AND next_query IS NOT NULL AND next_query <> query
      AND next_at - at < interval '3 minutes'
      AND NOT EXISTS (
        SELECT 1 FROM "SearchEvent" c WHERE c.kind = 'CLICK' AND c."searchId" = seq."searchId"
      )
    GROUP BY query, next_query
    ORDER BY times DESC, query
    LIMIT ${scope.limit}
  `;
  return rows.map((r) => ({
    query: String(r.query),
    instead: String(r.instead),
    times: num(r.times),
  }));
}

// ═══════════════════════════════════════════════════════════════════════
// What people open
// ═══════════════════════════════════════════════════════════════════════

export interface OpenedResult {
  surface: SearchEventSurface;
  id: string;
  /** What it is, as public pages name it (a candidate only by headline) */
  label: string;
  detail: string | null;
  /** Where to open it as staff */
  href: string | null;
  clicks: number;
  people: number;
  avgPosition: number | null;
  /** Jobs: of the signed-in people who opened it from a search, applied */
  converted: number | null;
}

/** The results opened most from searches, named, with where they were in the list. */
export async function topOpenedResults(scope: SearchInsightsScope): Promise<OpenedResult[]> {
  const w = where(scope);
  const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    SELECT surface::text AS surface, "resultId" AS id,
           count(*) AS clicks,
           count(DISTINCT coalesce("userId", "sessionId")) AS people,
           avg(position) AS position
    FROM "SearchEvent"
    WHERE kind = 'CLICK' AND "resultId" IS NOT NULL AND ${w}
    GROUP BY surface, "resultId"
    ORDER BY clicks DESC
    LIMIT ${scope.limit}
  `;
  const ids = (s: string) => rows.filter((r) => String(r.surface) === s).map((r) => String(r.id));
  const jobIds = [...ids('JOBS'), ...ids('CANDIDATE_JOBS')];
  const [jobs, companies, candidates, applied] = await Promise.all([
    jobIds.length
      ? prisma.jobPost.findMany({
          where: { id: { in: jobIds } },
          select: {
            id: true,
            title: true,
            slug: true,
            isConfidential: true,
            company: { select: { companyName: true } },
          },
        })
      : [],
    ids('COMPANIES').length
      ? prisma.companyProfile.findMany({
          where: { id: { in: ids('COMPANIES') } },
          select: { id: true, companyName: true, slug: true },
        })
      : [],
    ids('CANDIDATES').length
      ? prisma.candidateProfile.findMany({
          where: { id: { in: ids('CANDIDATES') } },
          select: { id: true, headline: true, currentRole: true },
        })
      : [],
    jobIds.length ? convertedByJob(scope, jobIds) : new Map<string, number>(),
  ]);
  const jobById = new Map(jobs.map((j) => [j.id, j]));
  const companyById = new Map(companies.map((c) => [c.id, c]));
  const candidateById = new Map(candidates.map((c) => [c.id, c]));

  return rows.map((r) => {
    const surface = String(r.surface) as SearchEventSurface;
    const id = String(r.id);
    let label = 'No longer available';
    let detail: string | null = null;
    let href: string | null = null;
    if (surface === 'JOBS' || surface === 'CANDIDATE_JOBS') {
      const job = jobById.get(id);
      if (job) {
        label = job.title;
        detail = job.isConfidential ? 'Confidential company' : (job.company?.companyName ?? null);
        href = `/super-admin/jobs/${job.id}`;
      }
    } else if (surface === 'COMPANIES') {
      const company = companyById.get(id);
      if (company) {
        label = company.companyName;
        href = company.slug ? `/companies/${company.slug}` : null;
      }
    } else {
      const candidate = candidateById.get(id);
      if (candidate) {
        label = candidate.headline || candidate.currentRole || 'Candidate profile';
        detail = 'Candidate';
      }
    }
    return {
      surface,
      id,
      label,
      detail,
      href,
      clicks: num(r.clicks),
      people: num(r.people),
      avgPosition: r.position === null ? null : Math.round(num(r.position) * 10) / 10,
      converted: surface === 'JOBS' || surface === 'CANDIDATE_JOBS' ? (applied.get(id) ?? 0) : null,
    };
  });
}

/** For each job: signed-in people who opened it from a search, then applied. */
async function convertedByJob(
  scope: SearchInsightsScope,
  jobIds: string[]
): Promise<Map<string, number>> {
  const w = where(scope);
  const rows = await prisma.$queryRaw<Array<{ id: string; converted: bigint }>>`
    WITH opened AS (
      SELECT DISTINCT ON ("userId", "resultId") "userId", "resultId", "createdAt"
      FROM "SearchEvent"
      WHERE kind = 'CLICK' AND "userId" IS NOT NULL AND "resultId" IN (${Prisma.join(jobIds)})
        AND surface IN ('JOBS', 'CANDIDATE_JOBS') AND ${w}
      ORDER BY "userId", "resultId", "createdAt"
    )
    SELECT "resultId" AS id, count(*) AS converted
    FROM opened
    WHERE EXISTS (
            SELECT 1 FROM "JobApplication" a
            JOIN "CandidateProfile" cp ON cp.id = a."candidateId"
            WHERE cp."userId" = opened."userId" AND a."jobId" = opened."resultId"
              AND a."appliedAt" >= opened."createdAt"
              AND a."appliedAt" < opened."createdAt" + ${CONVERSION_WINDOW}::interval
          )
       OR EXISTS (
            SELECT 1 FROM "ExternalApplyLead" l
            WHERE l."userId" = opened."userId" AND l."jobPostId" = opened."resultId"
              AND l."lastAt" >= opened."createdAt"
              AND l."firstAt" < opened."createdAt" + ${CONVERSION_WINDOW}::interval
          )
    GROUP BY "resultId"
  `;
  return new Map(rows.map((r) => [r.id, Number(r.converted)]));
}

/** Everything a list tab shows at once (the page loads them together). */
export async function searchInsightsLists(scope: SearchInsightsScope) {
  const [
    top,
    trending,
    notFound,
    filtersLeftNothing,
    emptyPages,
    unopened,
    reformulations,
    opened,
  ] = await Promise.all([
    topSearchQueries(scope),
    trendingSearchQueries(scope),
    notFoundQueries(scope),
    filtersLeftNothingQueries(scope),
    emptyPagesVisited(scope),
    unopenedQueries(scope),
    searchReformulations(scope),
    topOpenedResults(scope),
  ]);
  return {
    top,
    trending,
    notFound,
    filtersLeftNothing,
    emptyPages,
    unopened,
    reformulations,
    opened,
  };
}

// ═══════════════════════════════════════════════════════════════════════
// How relevant the results felt (FEEDBACK, 12 Nov 2026)
// ═══════════════════════════════════════════════════════════════════════

export interface SearchRelevanceInsights {
  from: string;
  to: string;
  /** Searches rated: each search's latest answer counts once */
  responses: number;
  notUseful: number;
  neutral: number;
  veryUseful: number;
  veryUsefulRate: number | null;
  notUsefulRate: number | null;
  /** Very useful minus not useful, as a share of the answers (-1 to 1) */
  netScore: number | null;
  /** The answers by day (India time) */
  byDay: Array<{ day: string; notUseful: number; neutral: number; veryUseful: number }>;
  /** The searches (words and place) most often rated not useful */
  leastUseful: Array<{
    query: string | null;
    location: string | null;
    responses: number;
    notUseful: number;
    neutral: number;
    veryUseful: number;
    /** Results the search had when it was rated, on average */
    avgResults: number | null;
  }>;
}

/**
 * The answers to "How relevant do you find these jobs?" in a period: how
 * many, how they split, by day, and the searches people found least useful.
 * Each search counts once, by its latest answer (two tabs, or a change of
 * mind). Counts only, like the rest of the insights.
 */
export async function searchRelevanceInsights(
  scope: SearchInsightsScope
): Promise<SearchRelevanceInsights> {
  const w = where(scope);
  const answers = Prisma.sql`
    SELECT DISTINCT ON ("searchId") "searchId", rating, query, location, "resultCount", "createdAt"
    FROM "SearchEvent"
    WHERE kind = 'FEEDBACK' AND rating IS NOT NULL AND ${w}
    ORDER BY "searchId", "createdAt" DESC
  `;

  const [totals] = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    WITH f AS (${answers})
    SELECT count(*) AS responses,
           count(*) FILTER (WHERE rating = 1) AS not_useful,
           count(*) FILTER (WHERE rating = 2) AS neutral,
           count(*) FILTER (WHERE rating = 3) AS very_useful
    FROM f
  `;
  const dayRows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    WITH f AS (${answers})
    SELECT to_char((("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata'), 'YYYY-MM-DD') AS day,
           count(*) FILTER (WHERE rating = 1) AS not_useful,
           count(*) FILTER (WHERE rating = 2) AS neutral,
           count(*) FILTER (WHERE rating = 3) AS very_useful
    FROM f
    GROUP BY 1
    ORDER BY 1
  `;
  const leastRows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    WITH f AS (${answers})
    SELECT query, location,
           count(*) AS responses,
           count(*) FILTER (WHERE rating = 1) AS not_useful,
           count(*) FILTER (WHERE rating = 2) AS neutral,
           count(*) FILTER (WHERE rating = 3) AS very_useful,
           avg("resultCount") AS results
    FROM f
    GROUP BY query, location
    HAVING count(*) FILTER (WHERE rating = 1) > 0
    ORDER BY not_useful DESC, responses DESC, query NULLS FIRST
    LIMIT ${scope.limit}
  `;

  const responses = num(totals?.responses);
  const notUseful = num(totals?.not_useful);
  const veryUseful = num(totals?.very_useful);
  return {
    from: scope.from.toISOString(),
    to: scope.to.toISOString(),
    responses,
    notUseful,
    neutral: num(totals?.neutral),
    veryUseful,
    veryUsefulRate: share(veryUseful, responses),
    notUsefulRate: share(notUseful, responses),
    netScore: responses > 0 ? (veryUseful - notUseful) / responses : null,
    byDay: dayRows.map((r) => ({
      day: String(r.day),
      notUseful: num(r.not_useful),
      neutral: num(r.neutral),
      veryUseful: num(r.very_useful),
    })),
    leastUseful: leastRows.map((r) => ({
      query: r.query === null || r.query === undefined ? null : String(r.query),
      location: r.location === null || r.location === undefined ? null : String(r.location),
      responses: num(r.responses),
      notUseful: num(r.not_useful),
      neutral: num(r.neutral),
      veryUseful: num(r.very_useful),
      avgResults: r.results === null || r.results === undefined ? null : num(r.results),
    })),
  };
}

/** Logged, never thrown: a report that fails mustn't fail the page that sent it. */
export async function recordSearchEventsSafely(
  ...args: Parameters<typeof recordSearchEvents>
): Promise<number> {
  try {
    return await recordSearchEvents(...args);
  } catch (error) {
    logger.warn(`Search events not recorded: ${(error as Error).message}`);
    return 0;
  }
}
