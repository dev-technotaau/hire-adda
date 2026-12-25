/**
 * Pages (visitor analytics, 16 Nov 2026): every page (or kind of address)
 * with its views, visits, time in use, how far down it was read, how many
 * left the site from it, the visits that went on to convert after it, its
 * problems, and its change from the period before; which pages rise and
 * fall, which are new and which went quiet; a 0–100 score of how well each
 * page does; and one page's own report.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { CONVERSIONS } from '../catalog';
import {
  VIEW_DAY,
  VIEW_SOURCE,
  change,
  convertedCte,
  num,
  numOrNull,
  onePage,
  p75,
  pageFilter,
  pageKey,
  periodDays,
  rate,
  sessionConversionsSql,
  viewFilters,
  viewsInOrder,
  type VisitsScope,
} from './sql';
import type { Period } from '../scope';

const ENGAGED_MS = 10_000;
/** A score from here up is a strong page (the console's bands: ScoreMeter) */
const STRONG_SCORE = 60;
/** A page needs this many views in the period to be scored or called rising or falling */
const MIN_SCORED_VIEWS = 20;
const MIN_MOVING_VIEWS = 10;

export interface PageRow {
  key: string;
  pageType: string;
  views: number;
  sessions: number;
  visitors: number;
  entries: number;
  exits: number;
  exitRate: number | null;
  bounceRate: number | null;
  avgActiveMs: number | null;
  avgScroll: number | null;
  /** Visits that converted after seeing the page */
  converting: number;
  conversionRate: number | null;
  rageClicks: number;
  deadClicks: number;
  errors: number;
  notFound: number;
  prevViews: number;
  change: number | null;
  /** 0–100, from conversions, time in use, staying on and reading down (null: too few views) */
  score: number | null;
  /** Views a day, for the rows at the top */
  trend: number[] | null;
}

export interface PageMove {
  key: string;
  views: number;
  prevViews: number;
  change: number | null;
}

export interface PagesReport {
  by: 'path' | 'route';
  rows: PageRow[];
  totals: {
    views: number;
    sessions: number;
    avgActiveMs: number | null;
    avgScroll: number | null;
    exitRate: number | null;
    conversionRate: number | null;
  };
  rising: PageMove[];
  falling: PageMove[];
  fresh: PageMove[];
  gone: PageMove[];
  best: Array<{ key: string; score: number; views: number }>;
  worst: Array<{ key: string; score: number; views: number }>;
  pageTypes: Array<{
    key: string;
    views: number;
    prevViews: number;
    change: number | null;
    avgActiveMs: number | null;
    conversionRate: number | null;
  }>;
  days: string[];
  scoreWeights: { conversion: number; time: number; staying: number; reading: number };
}

const WEIGHTS = { conversion: 0.35, time: 0.25, staying: 0.2, reading: 0.2 };

/** Each visit's pages, time in use and last page view: `sv` */
const visitsCte = (scope: VisitsScope, period: Period = 'now') => Prisma.sql`sv AS (
      SELECT v."sessionId", COUNT(*)::int AS n, SUM(v."activeMs")::bigint AS a,
             (ARRAY_AGG(v."id" ORDER BY v."seq" DESC, v."createdAt" DESC))[1] AS last
      FROM "PageView" v WHERE ${viewFilters(scope, period)}
      GROUP BY v."sessionId"
    )`;

/**
 * How well a page does, 0–100: conversions after it against the site's rate,
 * time in use against the site's average (each capped at twice it), the share
 * who don't leave the site from it, and how far down it is read.
 */
export function pageScore(
  row: Pick<PageRow, 'views' | 'conversionRate' | 'avgActiveMs' | 'exitRate' | 'avgScroll'>,
  site: { conversionRate: number | null; avgActiveMs: number | null }
): number | null {
  if (row.views < MIN_SCORED_VIEWS) return null;
  const relative = (value: number | null, base: number | null) =>
    value === null ? 0 : base && base > 0 ? Math.min(value / base, 2) / 2 : value > 0 ? 1 : 0.5;
  const parts =
    WEIGHTS.conversion * relative(row.conversionRate, site.conversionRate) +
    WEIGHTS.time * relative(row.avgActiveMs, site.avgActiveMs) +
    WEIGHTS.staying * (1 - (row.exitRate ?? 1)) +
    WEIGHTS.reading * Math.min((row.avgScroll ?? 0) / 100, 1);
  return Math.round(parts * 100);
}

type Raw = Record<string, unknown>;

export async function pagesReport(scope: VisitsScope, limit = 200): Promise<PagesReport> {
  const key = pageKey(scope);
  const filter = pageFilter(scope);

  const [rows, prevRows, moves, siteRows, types, prevTypes] = await Promise.all([
    prisma.$queryRaw<Raw[]>`
      WITH ${convertedCte(scope)}, ${visitsCte(scope)}
      SELECT ${key} AS key,
             MODE() WITHIN GROUP (ORDER BY v."pageType") AS "pageType",
             COUNT(*)::int AS views,
             COUNT(DISTINCT v."sessionId")::int AS sessions,
             COUNT(DISTINCT v."visitorId")::int AS visitors,
             COUNT(DISTINCT v."sessionId") FILTER (WHERE v."entry")::int AS entries,
             COUNT(*) FILTER (WHERE v."id" = sv.last)::int AS exits,
             COUNT(*) FILTER (
               WHERE v."entry" AND sv.n = 1 AND sv.a < ${ENGAGED_MS} AND cs."sessionId" IS NULL
             )::int AS bounces,
             AVG(v."activeMs")::float AS active,
             AVG(v."maxScroll")::float AS scroll,
             COUNT(DISTINCT v."sessionId") FILTER (WHERE cs.last >= v."createdAt")::int AS converting,
             SUM(v."rageClicks")::int AS rage,
             SUM(v."deadClicks")::int AS dead,
             SUM(v."jsErrors")::int AS errors,
             COUNT(*) FILTER (WHERE v."status" = 404)::int AS "notFound"
      FROM "PageView" v
      JOIN sv ON sv."sessionId" = v."sessionId"
      LEFT JOIN cs ON cs."sessionId" = v."sessionId"
      WHERE ${viewFilters(scope)} AND ${filter}
      GROUP BY 1
      ORDER BY views DESC
      LIMIT ${limit}`,
    prisma.$queryRaw<Raw[]>`
      SELECT ${key} AS key, COUNT(*)::int AS views
      FROM "PageView" v WHERE ${viewFilters(scope, 'before')} AND ${filter}
      GROUP BY 1`,
    prisma.$queryRaw<Raw[]>`
      WITH n AS (
        SELECT ${key} AS key, COUNT(*)::int AS c FROM "PageView" v
        WHERE ${viewFilters(scope)} AND ${filter} GROUP BY 1
      ),
      p AS (
        SELECT ${key} AS key, COUNT(*)::int AS c FROM "PageView" v
        WHERE ${viewFilters(scope, 'before')} AND ${filter} GROUP BY 1
      )
      SELECT COALESCE(n.key, p.key) AS key, COALESCE(n.c, 0) AS now, COALESCE(p.c, 0) AS before
      FROM n FULL OUTER JOIN p ON p.key = n.key
      WHERE COALESCE(n.c, 0) + COALESCE(p.c, 0) >= ${MIN_MOVING_VIEWS}`,
    prisma.$queryRaw<Raw[]>`
      WITH ${convertedCte(scope)},
      s AS (
        SELECT v."sessionId", COUNT(*)::int AS views, SUM(v."activeMs")::bigint AS active,
               SUM(v."maxScroll")::bigint AS scroll
        FROM "PageView" v WHERE ${viewFilters(scope)}
        GROUP BY v."sessionId"
      )
      SELECT COALESCE(SUM(s.views), 0)::int AS views, COUNT(*)::int AS sessions,
             COALESCE(SUM(s.active), 0)::bigint AS active, COALESCE(SUM(s.scroll), 0)::bigint AS scroll,
             COUNT(cs."sessionId")::int AS converting
      FROM s LEFT JOIN cs ON cs."sessionId" = s."sessionId"`,
    prisma.$queryRaw<Raw[]>`
      WITH ${convertedCte(scope)}
      SELECT v."pageType" AS key, COUNT(*)::int AS views, AVG(v."activeMs")::float AS active,
             COUNT(DISTINCT v."sessionId")::int AS sessions,
             COUNT(DISTINCT v."sessionId") FILTER (WHERE cs.last >= v."createdAt")::int AS converting
      FROM "PageView" v LEFT JOIN cs ON cs."sessionId" = v."sessionId"
      WHERE ${viewFilters(scope)}
      GROUP BY 1 ORDER BY views DESC`,
    prisma.$queryRaw<Raw[]>`
      SELECT v."pageType" AS key, COUNT(*)::int AS views
      FROM "PageView" v WHERE ${viewFilters(scope, 'before')}
      GROUP BY 1`,
  ]);

  const site = siteRows[0] ?? {};
  const siteViews = num(site.views);
  const siteSessions = num(site.sessions);
  const totals = {
    views: siteViews,
    sessions: siteSessions,
    avgActiveMs: rate(num(site.active), siteViews),
    avgScroll: rate(num(site.scroll), siteViews),
    // Every visit ends once
    exitRate: rate(siteSessions, siteViews),
    conversionRate: rate(num(site.converting), siteSessions),
  };

  const prev = new Map(prevRows.map((r) => [String(r.key), num(r.views)]));
  const pages: PageRow[] = rows.map((r) => {
    const views = num(r.views);
    const sessions = num(r.sessions);
    const entries = num(r.entries);
    const prevViews = prev.get(String(r.key)) ?? 0;
    const row = {
      key: String(r.key),
      pageType: String(r.pageType ?? 'other'),
      views,
      sessions,
      visitors: num(r.visitors),
      entries,
      exits: num(r.exits),
      exitRate: rate(num(r.exits), views),
      bounceRate: rate(num(r.bounces), entries),
      avgActiveMs: numOrNull(r.active),
      avgScroll: numOrNull(r.scroll),
      converting: num(r.converting),
      conversionRate: rate(num(r.converting), sessions),
      rageClicks: num(r.rage),
      deadClicks: num(r.dead),
      errors: num(r.errors),
      notFound: num(r.notFound),
      prevViews,
      change: change(views, prevViews),
      score: null as number | null,
      trend: null as number[] | null,
    };
    row.score = pageScore(row, totals);
    return row;
  });

  // Views a day for the 50 rows at the top (the table's sparklines)
  const days = periodDays(scope);
  const top = pages.slice(0, 50).map((p) => p.key);
  if (top.length) {
    const trendRows = await prisma.$queryRaw<Raw[]>`
      SELECT ${key} AS key, ${VIEW_DAY} AS day, COUNT(*)::int AS views
      FROM "PageView" v
      WHERE ${viewFilters(scope)} AND ${key} IN (${Prisma.join(top)})
      GROUP BY 1, 2`;
    const at = new Map(days.map((d, i) => [d, i]));
    const series = new Map<string, number[]>();
    for (const r of trendRows) {
      const k = String(r.key);
      const i = at.get(String(r.day));
      if (i === undefined) continue;
      const s = series.get(k) ?? new Array<number>(days.length).fill(0);
      s[i] = num(r.views);
      series.set(k, s);
    }
    const zeros = () => new Array<number>(days.length).fill(0);
    for (const p of pages) p.trend = top.includes(p.key) ? (series.get(p.key) ?? zeros()) : null;
  }

  const moving: PageMove[] = moves.map((m) => {
    const views = num(m.now);
    const prevViews = num(m.before);
    return { key: String(m.key), views, prevViews, change: change(views, prevViews) };
  });
  const scored = (pages.filter((p) => p.score !== null) as Array<PageRow & { score: number }>).map(
    (p) => ({ key: p.key, score: p.score, views: p.views })
  );
  const prevType = new Map(prevTypes.map((r) => [String(r.key), num(r.views)]));

  return {
    by: scope.by,
    rows: pages,
    totals,
    rising: moving
      .filter((m) => m.prevViews > 0 && m.views > m.prevViews)
      .sort((a, b) => b.views - b.prevViews - (a.views - a.prevViews))
      .slice(0, 10),
    falling: moving
      .filter((m) => m.prevViews > 0 && m.views < m.prevViews)
      .sort((a, b) => a.views - a.prevViews - (b.views - b.prevViews))
      .slice(0, 10),
    fresh: moving
      .filter((m) => m.prevViews === 0)
      .sort((a, b) => b.views - a.views)
      .slice(0, 10),
    gone: moving
      .filter((m) => m.views === 0)
      .sort((a, b) => b.prevViews - a.prevViews)
      .slice(0, 10),
    // Strong pages, and the others: a page is never both, however short the list
    best: scored
      .filter((p) => p.score >= STRONG_SCORE)
      .sort((a, b) => b.score - a.score || b.views - a.views)
      .slice(0, 10),
    worst: scored
      .filter((p) => p.score < STRONG_SCORE)
      .sort((a, b) => a.score - b.score || b.views - a.views)
      .slice(0, 10),
    pageTypes: types.map((t) => {
      const views = num(t.views);
      const before = prevType.get(String(t.key)) ?? 0;
      return {
        key: String(t.key),
        views,
        prevViews: before,
        change: change(views, before),
        avgActiveMs: numOrNull(t.active),
        conversionRate: rate(num(t.converting), num(t.sessions)),
      };
    }),
    days,
    scoreWeights: WEIGHTS,
  };
}

// ═══════════════════════════════════════════════════════════════════════
// One page
// ═══════════════════════════════════════════════════════════════════════

export interface PageKpis {
  views: number;
  sessions: number;
  visitors: number;
  entries: number;
  exits: number;
  exitRate: number | null;
  bounceRate: number | null;
  avgActiveMs: number | null;
  avgScroll: number | null;
  converting: number;
  conversionRate: number | null;
  rageClicks: number;
  deadClicks: number;
  errors: number;
  notFound: number;
}

export interface PageDetail {
  key: string;
  by: 'path' | 'route';
  now: PageKpis;
  before: PageKpis;
  vitals: {
    lcpMs: number | null;
    inpMs: number | null;
    cls: number | null;
    ttfbMs: number | null;
    fcpMs: number | null;
    samples: number;
  };
  days: Array<{ day: string; views: number; sessions: number; avgActiveMs: number | null }>;
  /** The period before, day by day, lined up with `days` (the same position = as many days in) */
  prevDays: Array<{ day: string; views: number }>;
  /** Where visitors were before: the page before, or (for visits that began here) the source */
  cameFrom: Array<{ kind: 'page' | 'source'; key: string; channel?: string; views: number }>;
  /** Where they went next, or that they left the site */
  wentTo: Array<{ kind: 'page' | 'left'; key: string; views: number }>;
  exitKinds: Array<{ key: string; views: number }>;
  /** What on the page was clicked to go on, and to where */
  clickedToLeave: Array<{
    cta: string | null;
    label: string | null;
    place: string | null;
    views: number;
    top: string | null;
  }>;
  /** What was clicked, on the page before, to come here */
  arrivedVia: Array<{
    cta: string | null;
    label: string | null;
    place: string | null;
    views: number;
  }>;
  scroll: Array<{ depth: number; reached: number }>;
  time: Array<{ bucket: string; views: number }>;
  devices: Array<{ key: string; views: number }>;
  channels: Array<{ key: string; views: number }>;
  countries: Array<{ key: string; views: number }>;
  conversions: Array<{ name: string; label: string; sessions: number }>;
}

const TIME_BUCKETS: Array<[string, number, number]> = [
  ['Under 5 s', 0, 5_000],
  ['5–15 s', 5_000, 15_000],
  ['15–30 s', 15_000, 30_000],
  ['30 s–1 min', 30_000, 60_000],
  ['1–3 min', 60_000, 180_000],
  ['3–10 min', 180_000, 600_000],
  ['10 min +', 600_000, Number.MAX_SAFE_INTEGER],
];

/** Active time as buckets, from a column of milliseconds */
export function timeBucketSql(column: Prisma.Sql): Prisma.Sql {
  // The open-ended last bucket is the ELSE. Its stand-in bound (MAX_SAFE_INTEGER) must never
  // be bound: Postgres types it as the column, and an integer column like PageView."activeMs"
  // made the whole query fail ("value … is out of range for type integer")
  return Prisma.sql`CASE ${Prisma.join(
    TIME_BUCKETS.slice(0, -1).map(
      ([label, , to]) => Prisma.sql`WHEN ${column} < ${to} THEN ${label}`
    ),
    ' '
  )} ELSE ${TIME_BUCKETS[TIME_BUCKETS.length - 1][0]} END`;
}
export const TIME_BUCKET_LABELS = TIME_BUCKETS.map(([label]) => label);

/** How many views got at least so far down, at every tenth of the page */
export function scrollReach(rows: Array<{ depth: number; views: number }>) {
  return Array.from({ length: 11 }, (_, i) => i * 10).map((depth) => ({
    depth,
    reached: rows.filter((r) => r.depth >= depth).reduce((sum, r) => sum + r.views, 0),
  }));
}

async function pageKpis(scope: VisitsScope, period: Period): Promise<PageKpis> {
  const [r = {}] = await prisma.$queryRaw<Raw[]>`
    WITH ${convertedCte(scope, period)}, ${visitsCte(scope, period)}
    SELECT COUNT(*)::int AS views,
           COUNT(DISTINCT v."sessionId")::int AS sessions,
           COUNT(DISTINCT v."visitorId")::int AS visitors,
           COUNT(DISTINCT v."sessionId") FILTER (WHERE v."entry")::int AS entries,
           COUNT(*) FILTER (WHERE v."id" = sv.last)::int AS exits,
           COUNT(*) FILTER (
             WHERE v."entry" AND sv.n = 1 AND sv.a < ${ENGAGED_MS} AND cs."sessionId" IS NULL
           )::int AS bounces,
           AVG(v."activeMs")::float AS active,
           AVG(v."maxScroll")::float AS scroll,
           COUNT(DISTINCT v."sessionId") FILTER (WHERE cs.last >= v."createdAt")::int AS converting,
           COALESCE(SUM(v."rageClicks"), 0)::int AS rage,
           COALESCE(SUM(v."deadClicks"), 0)::int AS dead,
           COALESCE(SUM(v."jsErrors"), 0)::int AS errors,
           COUNT(*) FILTER (WHERE v."status" = 404)::int AS "notFound"
    FROM "PageView" v
    JOIN sv ON sv."sessionId" = v."sessionId"
    LEFT JOIN cs ON cs."sessionId" = v."sessionId"
    WHERE ${viewFilters(scope, period)} AND ${onePage(scope)}`;
  const views = num(r.views);
  const sessions = num(r.sessions);
  return {
    views,
    sessions,
    visitors: num(r.visitors),
    entries: num(r.entries),
    exits: num(r.exits),
    exitRate: rate(num(r.exits), views),
    bounceRate: rate(num(r.bounces), num(r.entries)),
    avgActiveMs: numOrNull(r.active),
    avgScroll: numOrNull(r.scroll),
    converting: num(r.converting),
    conversionRate: rate(num(r.converting), sessions),
    rageClicks: num(r.rage),
    deadClicks: num(r.dead),
    errors: num(r.errors),
    notFound: num(r.notFound),
  };
}

export async function pageDetail(scope: VisitsScope): Promise<PageDetail> {
  const page = onePage(scope);
  const here = Prisma.sql`${viewFilters(scope)} AND ${page}`;
  const [now, before] = await Promise.all([pageKpis(scope, 'now'), pageKpis(scope, 'before')]);
  const [
    vitals,
    dayRows,
    prevDayRows,
    fromPages,
    fromSources,
    nextPages,
    exitKinds,
    leaving,
    arriving,
    scrollRows,
    timeRows,
    devices,
    channels,
    countries,
    conversions,
  ] = await Promise.all([
    prisma.$queryRaw<Raw[]>`
      SELECT ${p75(Prisma.sql`v."lcpMs"`)} AS lcp, ${p75(Prisma.sql`v."inpMs"`)} AS inp,
             ${p75(Prisma.sql`v."cls"`)} AS cls, ${p75(Prisma.sql`v."ttfbMs"`)} AS ttfb,
             ${p75(Prisma.sql`v."fcpMs"`)} AS fcp, COUNT(v."lcpMs")::int AS samples
      FROM "PageView" v WHERE ${here}`,
    prisma.$queryRaw<Raw[]>`
      SELECT ${VIEW_DAY} AS day, COUNT(*)::int AS views, COUNT(DISTINCT v."sessionId")::int AS sessions,
             AVG(v."activeMs")::float AS active
      FROM "PageView" v WHERE ${here}
      GROUP BY 1`,
    prisma.$queryRaw<Raw[]>`
      SELECT ${VIEW_DAY} AS day, COUNT(*)::int AS views
      FROM "PageView" v WHERE ${viewFilters(scope, 'before')} AND ${page}
      GROUP BY 1`,
    prisma.$queryRaw<Raw[]>`
      SELECT v."fromPath" AS key, COUNT(*)::int AS views
      FROM "PageView" v WHERE ${here} AND NOT v."entry" AND v."fromPath" IS NOT NULL
      GROUP BY 1 ORDER BY views DESC LIMIT 12`,
    prisma.$queryRaw<Raw[]>`
      SELECT ${VIEW_SOURCE} AS key, MAX(v."channel") AS channel, COUNT(*)::int AS views
      FROM "PageView" v WHERE ${here} AND v."entry"
      GROUP BY 1 ORDER BY views DESC LIMIT 12`,
    prisma.$queryRaw<Raw[]>`
      SELECT v."next" AS key, COUNT(*)::int AS views
      FROM ${viewsInOrder(scope)} v WHERE ${page} AND v."nextId" IS NOT NULL
      GROUP BY 1 ORDER BY views DESC LIMIT 12`,
    // The views the visit ended on. A page with no "next" of its own can still be followed by
    // another: a page load in full doesn't say where it goes
    prisma.$queryRaw<Raw[]>`
      SELECT COALESCE(v."exitKind", 'unknown') AS key, COUNT(*)::int AS views
      FROM ${viewsInOrder(scope)} v WHERE ${page} AND v."nextId" IS NULL
      GROUP BY 1 ORDER BY views DESC`,
    // The pages opened from this one, by what was clicked here
    prisma.$queryRaw<Raw[]>`
      SELECT v."nextCta" AS cta, v."nextLabel" AS label, v."nextPlace" AS place,
             COUNT(*)::int AS views, MODE() WITHIN GROUP (ORDER BY v."next") AS top
      FROM ${viewsInOrder(scope)} v
      WHERE ${page} AND (v."nextCta" IS NOT NULL OR v."nextLabel" IS NOT NULL)
      GROUP BY 1, 2, 3 ORDER BY views DESC LIMIT 15`,
    prisma.$queryRaw<Raw[]>`
      SELECT v."viaCta" AS cta, v."viaLabel" AS label, v."viaPlace" AS place, COUNT(*)::int AS views
      FROM "PageView" v WHERE ${here} AND (v."viaCta" IS NOT NULL OR v."viaLabel" IS NOT NULL)
      GROUP BY 1, 2, 3 ORDER BY views DESC LIMIT 15`,
    prisma.$queryRaw<Raw[]>`
      SELECT (LEAST(GREATEST(v."maxScroll", 0), 100) / 10) * 10 AS depth, COUNT(*)::int AS views
      FROM "PageView" v WHERE ${here}
      GROUP BY 1`,
    prisma.$queryRaw<Raw[]>`
      SELECT ${timeBucketSql(Prisma.sql`v."activeMs"`)} AS bucket, COUNT(*)::int AS views
      FROM "PageView" v WHERE ${here}
      GROUP BY 1`,
    prisma.$queryRaw<Raw[]>`
      SELECT COALESCE(v."device", 'unknown') AS key, COUNT(*)::int AS views
      FROM "PageView" v WHERE ${here} GROUP BY 1 ORDER BY views DESC`,
    prisma.$queryRaw<Raw[]>`
      SELECT v."channel" AS key, COUNT(*)::int AS views
      FROM "PageView" v WHERE ${here} GROUP BY 1 ORDER BY views DESC`,
    prisma.$queryRaw<Raw[]>`
      SELECT COALESCE(v."country", '??') AS key, COUNT(*)::int AS views
      FROM "PageView" v WHERE ${here} GROUP BY 1 ORDER BY views DESC LIMIT 10`,
    prisma.$queryRaw<Raw[]>`
      WITH seen AS (
        SELECT v."sessionId", MIN(v."createdAt") AS at FROM "PageView" v WHERE ${here}
        GROUP BY 1
      )
      SELECT c."name", COUNT(DISTINCT c."sessionId")::int AS sessions
      FROM seen JOIN (${sessionConversionsSql(scope)}) c ON c."sessionId" = seen."sessionId" AND c."at" >= seen.at
      GROUP BY 1 ORDER BY sessions DESC`,
  ]);

  const days = periodDays(scope);
  const prevDays = periodDays({ from: scope.prevFrom, to: scope.prevTo });
  const byDay = new Map(dayRows.map((r) => [String(r.day), r]));
  const prevByDay = new Map(prevDayRows.map((r) => [String(r.day), num(r.views)]));
  const v = vitals[0] ?? {};
  const left = exitKinds.reduce((sum, r) => sum + num(r.views), 0);
  const timeBy = new Map(timeRows.map((r) => [String(r.bucket), num(r.views)]));
  const label = new Map(CONVERSIONS.map((c) => [c.name, c.label]));

  return {
    key: scope.path ?? '',
    by: scope.by,
    now,
    before,
    vitals: {
      lcpMs: numOrNull(v.lcp),
      inpMs: numOrNull(v.inp),
      cls: numOrNull(v.cls),
      ttfbMs: numOrNull(v.ttfb),
      fcpMs: numOrNull(v.fcp),
      samples: num(v.samples),
    },
    days: days.map((day) => {
      const r = byDay.get(day);
      return {
        day,
        views: num(r?.views),
        sessions: num(r?.sessions),
        avgActiveMs: r ? numOrNull(r.active) : null,
      };
    }),
    prevDays: prevDays.map((day) => ({ day, views: prevByDay.get(day) ?? 0 })),
    cameFrom: [
      ...fromPages.map((r) => ({ kind: 'page' as const, key: String(r.key), views: num(r.views) })),
      ...fromSources.map((r) => ({
        kind: 'source' as const,
        key: String(r.key),
        channel: String(r.channel ?? 'Direct'),
        views: num(r.views),
      })),
    ].sort((a, b) => b.views - a.views),
    wentTo: [
      ...nextPages.map((r) => ({
        kind: 'page' as const,
        key: String(r.key),
        views: num(r.views),
      })),
      ...(left ? [{ kind: 'left' as const, key: 'Left the site', views: left }] : []),
    ].sort((a, b) => b.views - a.views),
    exitKinds: exitKinds.map((r) => ({ key: String(r.key), views: num(r.views) })),
    clickedToLeave: leaving.map((r) => ({
      cta: (r.cta as string | null) ?? null,
      label: (r.label as string | null) ?? null,
      place: (r.place as string | null) ?? null,
      views: num(r.views),
      top: (r.top as string | null) ?? null,
    })),
    arrivedVia: arriving.map((r) => ({
      cta: (r.cta as string | null) ?? null,
      label: (r.label as string | null) ?? null,
      place: (r.place as string | null) ?? null,
      views: num(r.views),
    })),
    scroll: scrollReach(scrollRows.map((r) => ({ depth: num(r.depth), views: num(r.views) }))),
    time: TIME_BUCKET_LABELS.map((bucket) => ({ bucket, views: timeBy.get(bucket) ?? 0 })),
    devices: devices.map((r) => ({ key: String(r.key), views: num(r.views) })),
    channels: channels.map((r) => ({ key: String(r.key), views: num(r.views) })),
    countries: countries.map((r) => ({ key: String(r.key), views: num(r.views) })),
    conversions: conversions.map((r) => ({
      name: String(r.name),
      label: label.get(String(r.name)) ?? String(r.name),
      sessions: num(r.sessions),
    })),
  };
}
