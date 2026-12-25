/**
 * Search patterns (search insights, 16 Nov 2026): when people search (day of
 * the week against hour, India time), how many words they type and how that
 * goes, how many results searches find and whether those get opened, which
 * results page they reach, the places and filters they search with, the
 * searches day by day against the period before, and the headline numbers
 * against the period before. Aggregates only, as the rest of search insights.
 *
 * A search is one `searchId` (all its pages); a click carries its search's id.
 */
import { Prisma, type SearchEventSurface } from '@prisma/client';
import { prisma } from '../config/prisma';
import type { SearchInsightsScope } from './search-events.service';

const TZ = 'Asia/Kolkata';
type Raw = Record<string, unknown>;

const num = (v: unknown): number => {
  if (typeof v === 'bigint') return Number(v);
  if (typeof v === 'number') return v;
  if (v instanceof Prisma.Decimal) return v.toNumber();
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const share = (part: number, whole: number) => (whole > 0 ? Math.min(1, part / whole) : null);
const change = (now: number, before: number) =>
  before > 0 ? (now - before) / before : now > 0 ? null : 0;

function where(from: Date, to: Date, surface: SearchEventSurface | null, alias = 'e'): Prisma.Sql {
  const col = (name: string) => Prisma.raw(`${alias}."${name}"`);
  return Prisma.sql`${col('createdAt')} >= ${from} AND ${col('createdAt')} <= ${to}${
    surface ? Prisma.sql` AND ${col('surface')} = ${surface}::"SearchEventSurface"` : Prisma.empty
  }`;
}

/** One row per search in the period: `s` (searchId, at, who, query, location, results, maxPage, filters, surface) */
function searches(from: Date, to: Date, surface: SearchEventSurface | null): Prisma.Sql {
  return Prisma.sql`s AS (
    SELECT e."searchId",
           MIN(e."createdAt") AS at,
           MIN(COALESCE(e."userId", e."sessionId")) AS who,
           MIN(e."query") AS query,
           MIN(e."location") AS location,
           MIN(e."resultCount") AS results,
           MAX(COALESCE(e."page", 1)) AS "maxPage",
           (ARRAY_AGG(e."filters") FILTER (WHERE e."filters" IS NOT NULL))[1] AS filters,
           MIN(e.surface::text) AS surface
    FROM "SearchEvent" e
    WHERE e.kind = 'SEARCH' AND ${where(from, to, surface)}
    GROUP BY e."searchId"
  ),
  c AS (
    SELECT DISTINCT e."searchId" FROM "SearchEvent" e
    WHERE e.kind = 'CLICK' AND ${where(from, to, surface)}
  )`;
}

export interface SearchTotals {
  searches: number;
  searchers: number;
  clicked: number;
  clickRate: number | null;
  nothing: number;
  nothingRate: number | null;
}

export interface SearchPatterns {
  now: SearchTotals;
  before: SearchTotals;
  change: Record<keyof SearchTotals, number | null>;
  /** Day of the week (1 Monday … 7 Sunday) against hour, India time */
  hours: Array<{ dow: number; hour: number; searches: number; clicked: number }>;
  /** Searches by the number of words typed */
  words: Array<{
    bucket: string;
    searches: number;
    clickRate: number | null;
    nothingRate: number | null;
  }>;
  /** Searches by the results they found */
  results: Array<{ bucket: string; searches: number; clickRate: number | null }>;
  /** How far through the results pages searches went */
  depth: Array<{ bucket: string; searches: number; clickRate: number | null }>;
  /** The places searched for */
  locations: Array<{
    location: string;
    searches: number;
    people: number;
    clickRate: number | null;
    nothingRate: number | null;
  }>;
  /** The filters searches ran with (besides words and place) */
  filters: Array<{
    key: string;
    searches: number;
    nothingRate: number | null;
    clickRate: number | null;
  }>;
  /** Searches by day, and the period before at the same point */
  days: Array<{ day: string; searches: number; clicked: number; before: number }>;
  /** Searches by surface and day of the week */
  surfaces: Array<{ surface: string; dow: number; searches: number }>;
}

const WORDS = Prisma.sql`CASE
  WHEN s.query IS NULL OR btrim(s.query) = '' THEN 'No words'
  WHEN array_length(regexp_split_to_array(btrim(s.query), '\\s+'), 1) = 1 THEN '1 word'
  WHEN array_length(regexp_split_to_array(btrim(s.query), '\\s+'), 1) = 2 THEN '2 words'
  WHEN array_length(regexp_split_to_array(btrim(s.query), '\\s+'), 1) = 3 THEN '3 words'
  WHEN array_length(regexp_split_to_array(btrim(s.query), '\\s+'), 1) = 4 THEN '4 words'
  ELSE '5 words +' END`;
const WORD_ORDER = ['No words', '1 word', '2 words', '3 words', '4 words', '5 words +'];

const RESULTS = Prisma.sql`CASE
  WHEN s.results IS NULL THEN 'Not known'
  WHEN s.results = 0 THEN 'None'
  WHEN s.results <= 5 THEN '1–5'
  WHEN s.results <= 20 THEN '6–20'
  WHEN s.results <= 100 THEN '21–100'
  WHEN s.results <= 500 THEN '101–500'
  ELSE '500 +' END`;
const RESULT_ORDER = ['None', '1–5', '6–20', '21–100', '101–500', '500 +', 'Not known'];

const DEPTH = Prisma.sql`CASE
  WHEN s."maxPage" <= 1 THEN 'Page 1 only'
  WHEN s."maxPage" = 2 THEN 'Page 2'
  WHEN s."maxPage" = 3 THEN 'Page 3'
  WHEN s."maxPage" <= 5 THEN 'Pages 4–5'
  ELSE 'Page 6 +' END`;
const DEPTH_ORDER = ['Page 1 only', 'Page 2', 'Page 3', 'Pages 4–5', 'Page 6 +'];

const FILTER_LABEL: Record<string, string> = {
  company: 'A company (landing page)',
  employer: 'Company filter',
  role: 'Role',
  category: 'Category',
  department: 'Department',
  qualification: 'Qualification',
  experienceMin: 'Experience (from)',
  experienceMax: 'Experience (to)',
  jobType: 'Job type',
  workMode: 'Work mode',
  salaryMin: 'Salary (from)',
  salaryMax: 'Salary (to)',
  postedWithin: 'Posted within',
  sort: 'Sort order',
  industry: 'Industry',
  skills: 'Skills',
  near: 'Near me',
  curated: 'A ready-made list (landing page)',
  postedAfter: 'Date posted',
  experienceLevel: 'Experience level',
  functionalArea: 'Functional area',
  benefits: 'Benefits',
  verifiedOnly: 'Verified companies only',
};

async function totals(
  from: Date,
  to: Date,
  surface: SearchEventSurface | null
): Promise<SearchTotals> {
  const [r = {}] = await prisma.$queryRaw<Raw[]>`
    WITH ${searches(from, to, surface)}
    SELECT COUNT(*)::int AS searches, COUNT(DISTINCT s.who)::int AS searchers,
           COUNT(c."searchId")::int AS clicked,
           COUNT(*) FILTER (WHERE s.results = 0)::int AS nothing
    FROM s LEFT JOIN c USING ("searchId")`;
  const n = num(r.searches);
  return {
    searches: n,
    searchers: num(r.searchers),
    clicked: num(r.clicked),
    clickRate: share(num(r.clicked), n),
    nothing: num(r.nothing),
    nothingRate: share(num(r.nothing), n),
  };
}

function periodDays(from: Date, to: Date): string[] {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ });
  const out: string[] = [];
  const last = fmt.format(to);
  let at = from.getTime();
  for (let i = 0; i < 400; i++) {
    const day = fmt.format(new Date(at));
    if (out[out.length - 1] !== day) out.push(day);
    if (day >= last) break;
    at += 24 * 60 * 60 * 1000;
  }
  return out;
}

export async function searchPatterns(scope: SearchInsightsScope): Promise<SearchPatterns> {
  const { from, to, surface } = scope;
  const length = to.getTime() - from.getTime();
  const prevFrom = new Date(from.getTime() - length);
  const prevTo = from;
  const withS = Prisma.sql`WITH ${searches(from, to, surface)}`;
  const local = Prisma.sql`((s.at AT TIME ZONE 'UTC') AT TIME ZONE ${TZ})`;

  const [
    now,
    before,
    hourRows,
    wordRows,
    resultRows,
    depthRows,
    locationRows,
    filterRows,
    dayRows,
    prevDayRows,
    surfaceRows,
  ] = await Promise.all([
    totals(from, to, surface),
    totals(prevFrom, prevTo, surface),
    prisma.$queryRaw<Raw[]>`
        ${withS}
        SELECT EXTRACT(ISODOW FROM ${local})::int AS dow, EXTRACT(HOUR FROM ${local})::int AS hour,
               COUNT(*)::int AS searches, COUNT(c."searchId")::int AS clicked
        FROM s LEFT JOIN c USING ("searchId") GROUP BY 1, 2`,
    prisma.$queryRaw<Raw[]>`
        ${withS}
        SELECT ${WORDS} AS bucket, COUNT(*)::int AS searches, COUNT(c."searchId")::int AS clicked,
               COUNT(*) FILTER (WHERE s.results = 0)::int AS nothing
        FROM s LEFT JOIN c USING ("searchId") GROUP BY 1`,
    prisma.$queryRaw<Raw[]>`
        ${withS}
        SELECT ${RESULTS} AS bucket, COUNT(*)::int AS searches, COUNT(c."searchId")::int AS clicked
        FROM s LEFT JOIN c USING ("searchId") GROUP BY 1`,
    prisma.$queryRaw<Raw[]>`
        ${withS}
        SELECT ${DEPTH} AS bucket, COUNT(*)::int AS searches, COUNT(c."searchId")::int AS clicked
        FROM s LEFT JOIN c USING ("searchId") GROUP BY 1`,
    prisma.$queryRaw<Raw[]>`
        ${withS}
        SELECT lower(btrim(s.location)) AS location, COUNT(*)::int AS searches,
               COUNT(DISTINCT s.who)::int AS people, COUNT(c."searchId")::int AS clicked,
               COUNT(*) FILTER (WHERE s.results = 0)::int AS nothing
        FROM s LEFT JOIN c USING ("searchId")
        WHERE s.location IS NOT NULL AND btrim(s.location) <> ''
        GROUP BY 1 ORDER BY searches DESC LIMIT 25`,
    prisma.$queryRaw<Raw[]>`
        ${withS}
        SELECT f.key, COUNT(*)::int AS searches, COUNT(c."searchId")::int AS clicked,
               COUNT(*) FILTER (WHERE s.results = 0)::int AS nothing
        FROM s
        CROSS JOIN LATERAL jsonb_object_keys(
          CASE WHEN jsonb_typeof(s.filters::jsonb) = 'object' THEN s.filters::jsonb ELSE '{}'::jsonb END
        ) AS f(key)
        LEFT JOIN c USING ("searchId")
        GROUP BY 1 ORDER BY searches DESC LIMIT 20`,
    prisma.$queryRaw<Raw[]>`
        ${withS}
        SELECT to_char(${local}::date, 'YYYY-MM-DD') AS day, COUNT(*)::int AS searches,
               COUNT(c."searchId")::int AS clicked
        FROM s LEFT JOIN c USING ("searchId") GROUP BY 1`,
    prisma.$queryRaw<Raw[]>`
        WITH ${searches(prevFrom, prevTo, surface)}
        SELECT to_char(${local}::date, 'YYYY-MM-DD') AS day, COUNT(*)::int AS searches
        FROM s GROUP BY 1`,
    prisma.$queryRaw<Raw[]>`
        ${withS}
        SELECT s.surface, EXTRACT(ISODOW FROM ${local})::int AS dow, COUNT(*)::int AS searches
        FROM s GROUP BY 1, 2`,
  ]);

  const ordered = <T extends { bucket: string }>(rows: T[], order: string[]) =>
    [...rows].sort((a, b) => order.indexOf(a.bucket) - order.indexOf(b.bucket));
  const days = periodDays(from, to);
  const prevDays = periodDays(prevFrom, prevTo);
  const byDay = new Map(dayRows.map((r) => [String(r.day), r]));
  const prevByDay = new Map(prevDayRows.map((r) => [String(r.day), num(r.searches)]));

  return {
    now,
    before,
    change: {
      searches: change(now.searches, before.searches),
      searchers: change(now.searchers, before.searchers),
      clicked: change(now.clicked, before.clicked),
      clickRate:
        now.clickRate !== null && before.clickRate !== null
          ? change(now.clickRate, before.clickRate)
          : null,
      nothing: change(now.nothing, before.nothing),
      nothingRate:
        now.nothingRate !== null && before.nothingRate !== null
          ? change(now.nothingRate, before.nothingRate)
          : null,
    },
    hours: hourRows.map((r) => ({
      dow: num(r.dow),
      hour: num(r.hour),
      searches: num(r.searches),
      clicked: num(r.clicked),
    })),
    words: ordered(
      wordRows.map((r) => ({
        bucket: String(r.bucket),
        searches: num(r.searches),
        clickRate: share(num(r.clicked), num(r.searches)),
        nothingRate: share(num(r.nothing), num(r.searches)),
      })),
      WORD_ORDER
    ),
    results: ordered(
      resultRows.map((r) => ({
        bucket: String(r.bucket),
        searches: num(r.searches),
        clickRate: share(num(r.clicked), num(r.searches)),
      })),
      RESULT_ORDER
    ),
    depth: ordered(
      depthRows.map((r) => ({
        bucket: String(r.bucket),
        searches: num(r.searches),
        clickRate: share(num(r.clicked), num(r.searches)),
      })),
      DEPTH_ORDER
    ),
    locations: locationRows.map((r) => ({
      location: String(r.location),
      searches: num(r.searches),
      people: num(r.people),
      clickRate: share(num(r.clicked), num(r.searches)),
      nothingRate: share(num(r.nothing), num(r.searches)),
    })),
    filters: filterRows.map((r) => ({
      key: FILTER_LABEL[String(r.key)] ?? String(r.key),
      searches: num(r.searches),
      clickRate: share(num(r.clicked), num(r.searches)),
      nothingRate: share(num(r.nothing), num(r.searches)),
    })),
    days: days.map((day, i) => ({
      day,
      searches: num(byDay.get(day)?.searches),
      clicked: num(byDay.get(day)?.clicked),
      before: prevByDay.get(prevDays[i] ?? '') ?? 0,
    })),
    surfaces: surfaceRows.map((r) => ({
      surface: String(r.surface),
      dow: num(r.dow),
      searches: num(r.searches),
    })),
  };
}
