/**
 * Problems visitors run into (visitor analytics, 16 Nov 2026): pages not
 * found and where the links to them are, script errors, rage clicks (three
 * or more fast on one spot) and dead clicks (on something that looks
 * clickable and does nothing), slow pages by Google's Web Vitals (the 75th
 * percentile, as Google judges), landing pages left within seconds, and pages
 * people go straight back from.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { num, numOrNull, p75, rate, viewFilters, type VisitsScope } from './sql';

type Raw = Record<string, unknown>;

/** Google's thresholds: good up to the first, poor from the second */
export const VITAL_LIMITS = {
  lcpMs: [2500, 4000],
  inpMs: [200, 500],
  cls: [0.1, 0.25],
  ttfbMs: [800, 1800],
  fcpMs: [1800, 3000],
} as const;
export type VitalKey = keyof typeof VITAL_LIMITS;

export function vitalRating(key: VitalKey, value: number | null): 'good' | 'fair' | 'poor' | null {
  if (value === null) return null;
  const [good, poor] = VITAL_LIMITS[key];
  return value <= good ? 'good' : value <= poor ? 'fair' : 'poor';
}

/** Pages need this many measured views before their speed is judged */
const MIN_VITAL_SAMPLES = 5;
const QUICK_EXIT_MS = 5_000;

export interface ProblemsReport {
  summary: {
    views: number;
    notFound: number;
    prevNotFound: number;
    errors: number;
    prevErrors: number;
    rage: number;
    prevRage: number;
    dead: number;
    prevDead: number;
    poorPages: number;
  };
  notFound: Array<{
    path: string;
    views: number;
    sessions: number;
    fromPages: string[];
    referrers: string[];
  }>;
  errors: Array<{
    message: string;
    source: string | null;
    count: number;
    sessions: number;
    pages: string[];
    lastAt: string | null;
  }>;
  errorPages: Array<{ key: string; errors: number; views: number; perView: number | null }>;
  rage: Array<{ path: string; element: string | null; label: string | null; clicks: number }>;
  dead: Array<{ path: string; element: string | null; label: string | null; clicks: number }>;
  /** Kinds of address by their Web Vitals (p75), the slowest first */
  slow: Array<{
    route: string;
    samples: number;
    lcpMs: number | null;
    inpMs: number | null;
    cls: number | null;
    ttfbMs: number | null;
    fcpMs: number | null;
    ratings: Record<VitalKey, 'good' | 'fair' | 'poor' | null>;
    worst: 'good' | 'fair' | 'poor' | null;
  }>;
  /** Vitals across the site by device */
  vitalsByDevice: Array<{
    device: string;
    samples: number;
    lcpMs: number | null;
    inpMs: number | null;
    cls: number | null;
  }>;
  quickExits: Array<{ key: string; entries: number; quick: number; share: number | null }>;
  /** Pages people went straight back from (to the page they came from, within 10 s) */
  backtracks: Array<{ key: string; views: number; back: number; share: number | null }>;
}

const RANK: Record<string, number> = { good: 0, fair: 1, poor: 2 };

export async function problemsReport(scope: VisitsScope): Promise<ProblemsReport> {
  const now = viewFilters(scope);
  const before = viewFilters(scope, 'before');
  const errorEvents = (period: 'now' | 'before') => {
    const [from, to] = period === 'now' ? [scope.from, scope.to] : [scope.prevFrom, scope.prevTo];
    return Prisma.sql`e."name" = 'js_error' AND e."createdAt" >= ${from} AND e."createdAt" < ${to}
      ${scope.device ? Prisma.sql`AND e."device" = ${scope.device}` : Prisma.empty}`;
  };
  const clickPeriod = (period: 'now' | 'before') => {
    const [from, to] = period === 'now' ? [scope.from, scope.to] : [scope.prevFrom, scope.prevTo];
    return Prisma.sql`c."createdAt" >= ${from} AND c."createdAt" < ${to}
      ${scope.device ? Prisma.sql`AND c."device" = ${scope.device}` : Prisma.empty}`;
  };

  const [
    sums,
    prevSums,
    notFound,
    errors,
    errorPages,
    rage,
    dead,
    prevClicks,
    slow,
    byDevice,
    quick,
    back,
  ] = await Promise.all([
    prisma.$queryRaw<Raw[]>`
      SELECT COUNT(*)::int AS views, COUNT(*) FILTER (WHERE v."status" = 404)::int AS "notFound",
             COALESCE(SUM(v."jsErrors"), 0)::int AS errors
      FROM "PageView" v WHERE ${now}`,
    prisma.$queryRaw<Raw[]>`
      SELECT COUNT(*) FILTER (WHERE v."status" = 404)::int AS "notFound",
             COALESCE(SUM(v."jsErrors"), 0)::int AS errors
      FROM "PageView" v WHERE ${before}`,
    prisma.$queryRaw<Raw[]>`
      SELECT v."path", COUNT(*)::int AS views, COUNT(DISTINCT v."sessionId")::int AS sessions,
             (ARRAY_AGG(DISTINCT v."fromPath") FILTER (WHERE v."fromPath" IS NOT NULL))[1:5] AS "fromPages",
             (ARRAY_AGG(DISTINCT v."referrer") FILTER (WHERE v."referrer" IS NOT NULL AND v."entry"))[1:5] AS referrers
      FROM "PageView" v WHERE ${now} AND v."status" = 404
      GROUP BY 1 ORDER BY views DESC LIMIT 50`,
    prisma.$queryRaw<Raw[]>`
      SELECT COALESCE(e."props"->>'message', '(no message)') AS message,
             e."props"->>'source' AS source,
             COUNT(*)::int AS count, COUNT(DISTINCT e."sessionId")::int AS sessions,
             (ARRAY_AGG(DISTINCT e."path") FILTER (WHERE e."path" IS NOT NULL))[1:5] AS pages,
             MAX(e."createdAt") AS "lastAt"
      FROM "TrackingEvent" e WHERE ${errorEvents('now')}
      GROUP BY 1, 2 ORDER BY count DESC LIMIT 50`,
    prisma.$queryRaw<Raw[]>`
      SELECT v."route" AS key, SUM(v."jsErrors")::int AS errors, COUNT(*)::int AS views
      FROM "PageView" v WHERE ${now}
      GROUP BY 1 HAVING SUM(v."jsErrors") > 0
      ORDER BY errors DESC LIMIT 20`,
    prisma.$queryRaw<Raw[]>`
      SELECT c."path", c."element", c."label", COUNT(*)::int AS clicks
      FROM "PageClick" c WHERE ${clickPeriod('now')} AND c."kind" = 'rage'
      GROUP BY 1, 2, 3 ORDER BY clicks DESC LIMIT 30`,
    prisma.$queryRaw<Raw[]>`
      SELECT c."path", c."element", c."label", COUNT(*)::int AS clicks
      FROM "PageClick" c WHERE ${clickPeriod('now')} AND c."kind" = 'dead'
      GROUP BY 1, 2, 3 ORDER BY clicks DESC LIMIT 30`,
    prisma.$queryRaw<Raw[]>`
      SELECT COUNT(*) FILTER (WHERE c."kind" = 'rage' AND ${clickPeriod('before')})::int AS "prevRage",
             COUNT(*) FILTER (WHERE c."kind" = 'dead' AND ${clickPeriod('before')})::int AS "prevDead",
             COUNT(*) FILTER (WHERE c."kind" = 'rage' AND ${clickPeriod('now')})::int AS rage,
             COUNT(*) FILTER (WHERE c."kind" = 'dead' AND ${clickPeriod('now')})::int AS dead
      FROM "PageClick" c
      WHERE c."createdAt" >= ${scope.prevFrom} AND c."createdAt" < ${scope.to}
        AND c."kind" IN ('rage', 'dead')`,
    prisma.$queryRaw<Raw[]>`
      SELECT v."route", COUNT(v."lcpMs")::int AS samples,
             ${p75(Prisma.sql`v."lcpMs"`)} AS lcp, ${p75(Prisma.sql`v."inpMs"`)} AS inp,
             ${p75(Prisma.sql`v."cls"`)} AS cls, ${p75(Prisma.sql`v."ttfbMs"`)} AS ttfb,
             ${p75(Prisma.sql`v."fcpMs"`)} AS fcp
      FROM "PageView" v WHERE ${now}
      GROUP BY 1 HAVING COUNT(v."lcpMs") >= ${MIN_VITAL_SAMPLES} OR COUNT(v."inpMs") >= ${MIN_VITAL_SAMPLES}
      ORDER BY lcp DESC NULLS LAST LIMIT 60`,
    prisma.$queryRaw<Raw[]>`
      SELECT COALESCE(v."device", 'unknown') AS device, COUNT(v."lcpMs")::int AS samples,
             ${p75(Prisma.sql`v."lcpMs"`)} AS lcp, ${p75(Prisma.sql`v."inpMs"`)} AS inp,
             ${p75(Prisma.sql`v."cls"`)} AS cls
      FROM "PageView" v WHERE ${now}
      GROUP BY 1 ORDER BY samples DESC`,
    prisma.$queryRaw<Raw[]>`
      WITH sv AS (
        SELECT v."sessionId", COUNT(*)::int AS n FROM "PageView" v WHERE ${now} GROUP BY 1
      )
      SELECT v."route" AS key, COUNT(*)::int AS entries,
             COUNT(*) FILTER (WHERE sv.n = 1 AND v."activeMs" < ${QUICK_EXIT_MS})::int AS quick
      FROM "PageView" v JOIN sv ON sv."sessionId" = v."sessionId"
      WHERE ${now} AND v."entry"
      GROUP BY 1 HAVING COUNT(*) >= 10
      ORDER BY quick DESC LIMIT 20`,
    prisma.$queryRaw<Raw[]>`
      SELECT v."route" AS key, COUNT(*)::int AS views,
             COUNT(*) FILTER (
               WHERE v."nextPath" IS NOT NULL AND v."nextPath" = v."fromPath" AND v."activeMs" < 10000
             )::int AS back
      FROM "PageView" v WHERE ${now} AND NOT v."entry"
      GROUP BY 1 HAVING COUNT(*) >= 10
      ORDER BY back DESC LIMIT 20`,
  ]);

  const s = sums[0] ?? {};
  const p = prevSums[0] ?? {};
  const c = prevClicks[0] ?? {};
  const slowRows = slow.map((r) => {
    const values = {
      lcpMs: numOrNull(r.lcp),
      inpMs: numOrNull(r.inp),
      cls: numOrNull(r.cls),
      ttfbMs: numOrNull(r.ttfb),
      fcpMs: numOrNull(r.fcp),
    };
    const ratings = Object.fromEntries(
      (Object.keys(VITAL_LIMITS) as VitalKey[]).map((k) => [k, vitalRating(k, values[k])])
    ) as Record<VitalKey, 'good' | 'fair' | 'poor' | null>;
    // Judged as Google does: by the three core vitals
    const core = [ratings.lcpMs, ratings.inpMs, ratings.cls].filter(
      (x): x is 'good' | 'fair' | 'poor' => x !== null
    );
    const worst = core.length ? core.reduce((a, b) => (RANK[b] > RANK[a] ? b : a)) : null;
    return { route: String(r.route), samples: num(r.samples), ...values, ratings, worst };
  });
  slowRows.sort(
    (a, b) => RANK[b.worst ?? 'good'] - RANK[a.worst ?? 'good'] || (b.lcpMs ?? 0) - (a.lcpMs ?? 0)
  );
  const list = (v: unknown) =>
    ((v as Array<string | null> | null) ?? []).filter(Boolean) as string[];

  return {
    summary: {
      views: num(s.views),
      notFound: num(s.notFound),
      prevNotFound: num(p.notFound),
      errors: num(s.errors),
      prevErrors: num(p.errors),
      rage: num(c.rage),
      prevRage: num(c.prevRage),
      dead: num(c.dead),
      prevDead: num(c.prevDead),
      poorPages: slowRows.filter((r) => r.worst === 'poor').length,
    },
    notFound: notFound.map((r) => ({
      path: String(r.path),
      views: num(r.views),
      sessions: num(r.sessions),
      fromPages: list(r.fromPages),
      referrers: list(r.referrers),
    })),
    errors: errors.map((r) => ({
      message: String(r.message),
      source: (r.source as string | null) ?? null,
      count: num(r.count),
      sessions: num(r.sessions),
      pages: list(r.pages),
      lastAt: r.lastAt instanceof Date ? r.lastAt.toISOString() : null,
    })),
    errorPages: errorPages.map((r) => ({
      key: String(r.key),
      errors: num(r.errors),
      views: num(r.views),
      perView: rate(num(r.errors), num(r.views)),
    })),
    rage: rage.map((r) => ({
      path: String(r.path),
      element: (r.element as string | null) ?? null,
      label: (r.label as string | null) ?? null,
      clicks: num(r.clicks),
    })),
    dead: dead.map((r) => ({
      path: String(r.path),
      element: (r.element as string | null) ?? null,
      label: (r.label as string | null) ?? null,
      clicks: num(r.clicks),
    })),
    slow: slowRows.slice(0, 40),
    vitalsByDevice: byDevice.map((r) => ({
      device: String(r.device),
      samples: num(r.samples),
      lcpMs: numOrNull(r.lcp),
      inpMs: numOrNull(r.inp),
      cls: numOrNull(r.cls),
    })),
    quickExits: quick.map((r) => ({
      key: String(r.key),
      entries: num(r.entries),
      quick: num(r.quick),
      share: rate(num(r.quick), num(r.entries)),
    })),
    backtracks: back
      .filter((r) => num(r.back) > 0)
      .map((r) => ({
        key: String(r.key),
        views: num(r.views),
        back: num(r.back),
        share: rate(num(r.back), num(r.views)),
      })),
  };
}
