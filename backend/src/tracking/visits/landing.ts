/**
 * Landing pages (visitor analytics, 16 Nov 2026): where visits begin, where
 * they came from to begin there, and what they went on to: the page after,
 * the page they left from, the sign-up, sign-in, enquiry, contact or pricing
 * pages, the conversions; against the period before. And one landing page's
 * own report.
 *
 * A visit's landing is the page it began on (its first page view, `entry`).
 * Without analytics consent a visit is one page load, so a reload begins a
 * new one.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { CONVERSIONS } from '../catalog';
import { TIME_BUCKET_LABELS, timeBucketSql } from './pages';
import {
  KEY_PAGE_TYPES,
  VIEW_DAY,
  VIEW_SOURCE,
  change,
  convertedCte,
  likeEscape,
  num,
  numOrNull,
  periodDays,
  rate,
  viewFilters,
  type VisitsScope,
} from './sql';
import type { Period } from '../scope';

const ENGAGED_MS = 10_000;
type Raw = Record<string, unknown>;

/**
 * One row per visit that began in the period: `s` (sessionId, landing,
 * landingType, next, nextType, last, lastType, channel, source, campaign,
 * referrer, device, country, day, views, active, reachedKey, firstAt)
 */
function landingSessions(scope: VisitsScope, period: Period = 'now'): Prisma.Sql {
  const key = scope.by === 'route' ? Prisma.sql`v."route"` : Prisma.sql`v."path"`;
  const first = Prisma.sql`ORDER BY v."seq", v."createdAt"`;
  const last = Prisma.sql`ORDER BY v."seq" DESC, v."createdAt" DESC`;
  return Prisma.sql`s AS (
    SELECT v."sessionId",
           (ARRAY_AGG(${key} ${first}))[1] AS landing,
           (ARRAY_AGG(v."pageType" ${first}))[1] AS "landingType",
           (ARRAY_AGG(${key} ${first}))[2] AS next,
           (ARRAY_AGG(v."pageType" ${first}))[2] AS "nextType",
           (ARRAY_AGG(${key} ${last}))[1] AS last,
           (ARRAY_AGG(v."pageType" ${last}))[1] AS "lastType",
           (ARRAY_AGG(v."channel" ${first}))[1] AS channel,
           (ARRAY_AGG(${VIEW_SOURCE} ${first}))[1] AS source,
           (ARRAY_AGG(v."utmCampaign" ${first}))[1] AS campaign,
           (ARRAY_AGG(v."referrer" ${first}))[1] AS referrer,
           (ARRAY_AGG(v."device" ${first}))[1] AS device,
           (ARRAY_AGG(v."country" ${first}))[1] AS country,
           MIN(${VIEW_DAY}) AS day,
           MIN(v."createdAt") AS "firstAt",
           COUNT(*)::int AS views,
           SUM(v."activeMs")::bigint AS active,
           BOOL_OR(NOT v."entry" AND v."pageType" IN (${Prisma.join([...KEY_PAGE_TYPES])})) AS "reachedKey"
    FROM "PageView" v
    WHERE ${viewFilters(scope, period)}
    GROUP BY v."sessionId"
    HAVING BOOL_OR(v."entry")
  )`;
}

/** The kind of page and the text searched for, over the landing (TRUE without them) */
function landingFilter(scope: VisitsScope): Prisma.Sql {
  const parts: Prisma.Sql[] = [];
  if (scope.pageType) parts.push(Prisma.sql`s."landingType" = ${scope.pageType}`);
  if (scope.q) parts.push(Prisma.sql`s.landing ILIKE ${`%${likeEscape(scope.q)}%`}`);
  return parts.length ? Prisma.join(parts, ' AND ') : Prisma.sql`TRUE`;
}

const BOUNCED = Prisma.sql`(s.views = 1 AND s.active < ${ENGAGED_MS} AND cs."sessionId" IS NULL)`;

export interface LandingRow {
  key: string;
  pageType: string;
  sessions: number;
  prevSessions: number;
  change: number | null;
  bounceRate: number | null;
  avgPages: number | null;
  avgActiveMs: number | null;
  converting: number;
  conversionRate: number | null;
  /** Went on to a sign-up, sign-in, enquiry, contact, pricing or checkout page */
  keyPageRate: number | null;
  topChannel: string | null;
  topSource: string | null;
  /** The commonest page after it; null: most ended there */
  topNext: string | null;
  trend: number[] | null;
}

export interface LandingReport {
  by: 'path' | 'route';
  rows: LandingRow[];
  totals: { sessions: number; bounceRate: number | null; conversionRate: number | null };
  /** Visits by source and landing page, for the matrix (the top sources and pages) */
  sources: string[];
  matrix: Array<{ landing: string; source: string; sessions: number }>;
  channels: string[];
  channelMatrix: Array<{ landing: string; channel: string; sessions: number }>;
  /** Kind of landing page → how the visit ended (`outcomeOf`), for the flow */
  outcomes: Array<{ landingType: string; outcome: string; sessions: number }>;
  days: string[];
}

/** The conversions a visit can end with, most telling first */
const OUTCOME_ORDER = [
  'purchase',
  'job_posted',
  'application_submitted',
  'sign_up',
  'generate_lead',
  'vendor_lead',
  'begin_checkout',
  'call_click',
  'whatsapp_click',
  'job_apply_external',
];

/**
 * How a visit ended: its most telling conversion ("converted:Sign-up"), else
 * the kind of page it was left from ("left:job"; "left" alone: the landing
 * page itself). The console words them.
 */
export function outcomeOf(
  names: string[] | null,
  views: number,
  lastType: string | null,
  labels: Map<string, string>
): string {
  if (names && names.length) {
    const best =
      OUTCOME_ORDER.find((n) => names.includes(n)) ??
      [...names].sort((a, b) => a.localeCompare(b))[0];
    return `converted:${labels.get(best) ?? best}`;
  }
  return views <= 1 ? 'left' : `left:${lastType ?? 'other'}`;
}

export async function landingReport(scope: VisitsScope, limit = 100): Promise<LandingReport> {
  const filter = landingFilter(scope);
  const [rows, prevRows, totals, sourceRows, channelRows, outcomeRows] = await Promise.all([
    prisma.$queryRaw<Raw[]>`
      WITH ${convertedCte(scope)}, ${landingSessions(scope)}
      SELECT s.landing AS key,
             MODE() WITHIN GROUP (ORDER BY s."landingType") AS "pageType",
             COUNT(*)::int AS sessions,
             COUNT(*) FILTER (WHERE ${BOUNCED})::int AS bounces,
             AVG(s.views)::float AS pages,
             AVG(s.active)::float AS active,
             COUNT(cs."sessionId")::int AS converting,
             COUNT(*) FILTER (WHERE s."reachedKey")::int AS "reachedKey",
             MODE() WITHIN GROUP (ORDER BY s.channel) AS "topChannel",
             MODE() WITHIN GROUP (ORDER BY s.source) AS "topSource",
             MODE() WITHIN GROUP (ORDER BY COALESCE(s.next, '')) AS "topNext"
      FROM s LEFT JOIN cs ON cs."sessionId" = s."sessionId"
      WHERE ${filter}
      GROUP BY 1 ORDER BY sessions DESC LIMIT ${limit}`,
    prisma.$queryRaw<Raw[]>`
      WITH ${landingSessions(scope, 'before')}
      SELECT s.landing AS key, COUNT(*)::int AS sessions FROM s WHERE ${filter} GROUP BY 1`,
    prisma.$queryRaw<Raw[]>`
      WITH ${convertedCte(scope)}, ${landingSessions(scope)}
      SELECT COUNT(*)::int AS sessions, COUNT(*) FILTER (WHERE ${BOUNCED})::int AS bounces,
             COUNT(cs."sessionId")::int AS converting
      FROM s LEFT JOIN cs ON cs."sessionId" = s."sessionId" WHERE ${filter}`,
    prisma.$queryRaw<Raw[]>`
      WITH ${landingSessions(scope)}
      SELECT s.landing, s.source, COUNT(*)::int AS sessions FROM s WHERE ${filter} GROUP BY 1, 2`,
    prisma.$queryRaw<Raw[]>`
      WITH ${landingSessions(scope)}
      SELECT s.landing, s.channel, COUNT(*)::int AS sessions FROM s WHERE ${filter} GROUP BY 1, 2`,
    prisma.$queryRaw<Raw[]>`
      WITH ${convertedCte(scope)}, ${landingSessions(scope)}
      SELECT s."landingType", cs.names, s."lastType", LEAST(s.views, 2) AS views, COUNT(*)::int AS sessions
      FROM s LEFT JOIN cs ON cs."sessionId" = s."sessionId" WHERE ${filter}
      GROUP BY 1, 2, 3, 4`,
  ]);

  const prev = new Map(prevRows.map((r) => [String(r.key), num(r.sessions)]));
  const landings: LandingRow[] = rows.map((r) => {
    const sessions = num(r.sessions);
    const before = prev.get(String(r.key)) ?? 0;
    return {
      key: String(r.key),
      pageType: String(r.pageType ?? 'other'),
      sessions,
      prevSessions: before,
      change: change(sessions, before),
      bounceRate: rate(num(r.bounces), sessions),
      avgPages: numOrNull(r.pages),
      avgActiveMs: numOrNull(r.active),
      converting: num(r.converting),
      conversionRate: rate(num(r.converting), sessions),
      keyPageRate: rate(num(r.reachedKey), sessions),
      topChannel: (r.topChannel as string | null) ?? null,
      topSource: (r.topSource as string | null) ?? null,
      topNext: (r.topNext as string | null) || null,
      trend: null,
    };
  });

  // Daily visits for the 30 landing pages at the top
  const days = periodDays(scope);
  const top = landings.slice(0, 30).map((l) => l.key);
  if (top.length) {
    const trend = await prisma.$queryRaw<Raw[]>`
      WITH ${landingSessions(scope)}
      SELECT s.landing AS key, s.day, COUNT(*)::int AS sessions
      FROM s WHERE s.landing IN (${Prisma.join(top)}) GROUP BY 1, 2`;
    const at = new Map(days.map((d, i) => [d, i]));
    const series = new Map<string, number[]>();
    for (const r of trend) {
      const i = at.get(String(r.day));
      if (i === undefined) continue;
      const s = series.get(String(r.key)) ?? new Array<number>(days.length).fill(0);
      s[i] = num(r.sessions);
      series.set(String(r.key), s);
    }
    for (const l of landings) {
      if (top.includes(l.key)) {
        l.trend = series.get(l.key) ?? new Array<number>(days.length).fill(0);
      }
    }
  }

  // The matrices: the top 10 landing pages against the top 8 sources and every channel
  const topLandings = new Set(landings.slice(0, 10).map((l) => l.key));
  const sourceTotals = new Map<string, number>();
  for (const r of sourceRows) {
    sourceTotals.set(String(r.source), (sourceTotals.get(String(r.source)) ?? 0) + num(r.sessions));
  }
  const sources = [...sourceTotals.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([s]) => s);
  const channelTotals = new Map<string, number>();
  for (const r of channelRows) {
    channelTotals.set(
      String(r.channel),
      (channelTotals.get(String(r.channel)) ?? 0) + num(r.sessions)
    );
  }
  const channels = [...channelTotals.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);

  const labels = new Map(CONVERSIONS.map((c) => [c.name, c.label]));
  const outcomes = new Map<string, { landingType: string; outcome: string; sessions: number }>();
  for (const r of outcomeRows) {
    const landingType = String(r.landingType ?? 'other');
    const outcome = outcomeOf(
      (r.names as string[] | null) ?? null,
      num(r.views),
      (r.lastType as string | null) ?? null,
      labels
    );
    const k = `${landingType}\u0000${outcome}`;
    const o = outcomes.get(k) ?? { landingType, outcome, sessions: 0 };
    o.sessions += num(r.sessions);
    outcomes.set(k, o);
  }

  const t = totals[0] ?? {};
  return {
    by: scope.by,
    rows: landings,
    totals: {
      sessions: num(t.sessions),
      bounceRate: rate(num(t.bounces), num(t.sessions)),
      conversionRate: rate(num(t.converting), num(t.sessions)),
    },
    sources,
    matrix: sourceRows
      .filter((r) => topLandings.has(String(r.landing)) && sources.includes(String(r.source)))
      .map((r) => ({
        landing: String(r.landing),
        source: String(r.source),
        sessions: num(r.sessions),
      })),
    channels,
    channelMatrix: channelRows
      .filter((r) => topLandings.has(String(r.landing)))
      .map((r) => ({
        landing: String(r.landing),
        channel: String(r.channel),
        sessions: num(r.sessions),
      })),
    outcomes: [...outcomes.values()].sort((a, b) => b.sessions - a.sessions).slice(0, 80),
    days,
  };
}

// ═══════════════════════════════════════════════════════════════════════
// One landing page
// ═══════════════════════════════════════════════════════════════════════

export interface LandingKpis {
  sessions: number;
  bounceRate: number | null;
  avgPages: number | null;
  avgActiveMs: number | null;
  converting: number;
  conversionRate: number | null;
  keyPageRate: number | null;
}

type Split = Array<{ key: string; sessions: number; converting: number }>;

export interface LandingDetail {
  key: string;
  by: 'path' | 'route';
  now: LandingKpis;
  before: LandingKpis;
  days: Array<{ day: string; sessions: number; converting: number }>;
  channels: Split;
  sources: Split;
  campaigns: Split;
  devices: Split;
  countries: Split;
  /** The page after the landing, or that the visit ended there */
  next: Array<{ key: string; sessions: number }>;
  /** The page the visit was left from */
  ends: Array<{ key: string; sessions: number }>;
  /** What was clicked on the landing page to go on */
  ctas: Array<{ cta: string | null; label: string | null; place: string | null; sessions: number }>;
  conversions: Array<{ name: string; label: string; sessions: number }>;
  depth: Array<{ bucket: string; sessions: number }>;
  time: Array<{ bucket: string; sessions: number }>;
}

const DEPTHS: Array<[string, number, number]> = [
  ['1 page', 1, 1],
  ['2 pages', 2, 2],
  ['3 pages', 3, 3],
  ['4 pages', 4, 4],
  ['5 pages', 5, 5],
  ['6–10 pages', 6, 10],
  ['11 pages +', 11, Number.MAX_SAFE_INTEGER],
];

/** Pages in a visit as buckets, from a column of counts */
export function depthBucketSql(column: Prisma.Sql): Prisma.Sql {
  // The open-ended last bucket is the ELSE. Its stand-in bound (MAX_SAFE_INTEGER) must never
  // be bound: Postgres types it as the column, and the integer page counts (COUNT(*)::int)
  // made the whole query fail ("value … is out of range for type integer")
  return Prisma.sql`CASE ${Prisma.join(
    DEPTHS.slice(0, -1).map(([label, , to]) => Prisma.sql`WHEN ${column} <= ${to} THEN ${label}`),
    ' '
  )} ELSE ${DEPTHS[DEPTHS.length - 1][0]} END`;
}
export const DEPTH_LABELS = DEPTHS.map(([label]) => label);

function onlyThis(scope: VisitsScope): Prisma.Sql {
  return Prisma.sql`s.landing = ${scope.path ?? ''}`;
}

async function landingKpis(scope: VisitsScope, period: Period): Promise<LandingKpis> {
  const [r = {}] = await prisma.$queryRaw<Raw[]>`
    WITH ${convertedCte(scope, period)}, ${landingSessions(scope, period)}
    SELECT COUNT(*)::int AS sessions, COUNT(*) FILTER (WHERE ${BOUNCED})::int AS bounces,
           AVG(s.views)::float AS pages, AVG(s.active)::float AS active,
           COUNT(cs."sessionId")::int AS converting,
           COUNT(*) FILTER (WHERE s."reachedKey")::int AS "reachedKey"
    FROM s LEFT JOIN cs ON cs."sessionId" = s."sessionId"
    WHERE ${onlyThis(scope)}`;
  const sessions = num(r.sessions);
  return {
    sessions,
    bounceRate: rate(num(r.bounces), sessions),
    avgPages: numOrNull(r.pages),
    avgActiveMs: numOrNull(r.active),
    converting: num(r.converting),
    conversionRate: rate(num(r.converting), sessions),
    keyPageRate: rate(num(r.reachedKey), sessions),
  };
}

export async function landingDetail(scope: VisitsScope): Promise<LandingDetail> {
  const here = onlyThis(scope);
  const withS = Prisma.sql`WITH ${convertedCte(scope)}, ${landingSessions(scope)}`;
  const split = (column: Prisma.Sql, limit = 12) => prisma.$queryRaw<Raw[]>`
    ${withS}
    SELECT COALESCE(${column}::text, '(none)') AS key, COUNT(*)::int AS sessions,
           COUNT(cs."sessionId")::int AS converting
    FROM s LEFT JOIN cs ON cs."sessionId" = s."sessionId"
    WHERE ${here}
    GROUP BY 1 ORDER BY sessions DESC LIMIT ${limit}`;

  const [now, before] = await Promise.all([
    landingKpis(scope, 'now'),
    landingKpis(scope, 'before'),
  ]);
  const [
    dayRows,
    channels,
    sources,
    campaigns,
    devices,
    countries,
    next,
    ends,
    ctas,
    conversions,
    depth,
    time,
  ] = await Promise.all([
    prisma.$queryRaw<Raw[]>`
      ${withS}
      SELECT s.day, COUNT(*)::int AS sessions, COUNT(cs."sessionId")::int AS converting
      FROM s LEFT JOIN cs ON cs."sessionId" = s."sessionId" WHERE ${here} GROUP BY 1`,
    split(Prisma.sql`s.channel`),
    split(Prisma.sql`s.source`),
    split(Prisma.sql`s.campaign`),
    split(Prisma.sql`s.device`),
    split(Prisma.sql`s.country`),
    prisma.$queryRaw<Raw[]>`
      ${withS}
      SELECT COALESCE(s.next, '') AS key, COUNT(*)::int AS sessions
      FROM s WHERE ${here} GROUP BY 1 ORDER BY sessions DESC LIMIT 13`,
    prisma.$queryRaw<Raw[]>`
      ${withS}
      SELECT s.last AS key, COUNT(*)::int AS sessions
      FROM s WHERE ${here} AND s.views > 1 GROUP BY 1 ORDER BY sessions DESC LIMIT 12`,
    prisma.$queryRaw<Raw[]>`
      ${withS}
      SELECT n."viaCta" AS cta, n."viaLabel" AS label, n."viaPlace" AS place,
             COUNT(DISTINCT s."sessionId")::int AS sessions
      FROM s JOIN "PageView" n ON n."sessionId" = s."sessionId" AND n."seq" = 2
      WHERE ${here} AND (n."viaCta" IS NOT NULL OR n."viaLabel" IS NOT NULL)
      GROUP BY 1, 2, 3 ORDER BY sessions DESC LIMIT 15`,
    prisma.$queryRaw<Raw[]>`
      ${withS}
      SELECT n AS name, COUNT(*)::int AS sessions
      FROM s JOIN cs ON cs."sessionId" = s."sessionId", UNNEST(cs.names) AS n
      WHERE ${here} GROUP BY 1 ORDER BY sessions DESC`,
    prisma.$queryRaw<Raw[]>`
      ${withS}
      SELECT ${depthBucketSql(Prisma.sql`s.views`)} AS bucket, COUNT(*)::int AS sessions
      FROM s WHERE ${here} GROUP BY 1`,
    prisma.$queryRaw<Raw[]>`
      ${withS}
      SELECT ${timeBucketSql(Prisma.sql`s.active`)} AS bucket, COUNT(*)::int AS sessions
      FROM s WHERE ${here} GROUP BY 1`,
  ]);

  const toSplit = (rows: Raw[]): Split =>
    rows.map((r) => ({
      key: String(r.key),
      sessions: num(r.sessions),
      converting: num(r.converting),
    }));
  const byDay = new Map(dayRows.map((r) => [String(r.day), r]));
  const depthBy = new Map(depth.map((r) => [String(r.bucket), num(r.sessions)]));
  const timeBy = new Map(time.map((r) => [String(r.bucket), num(r.sessions)]));
  const labels = new Map(CONVERSIONS.map((c) => [c.name, c.label]));
  const ended = next.find((r) => String(r.key) === '');

  return {
    key: scope.path ?? '',
    by: scope.by,
    now,
    before,
    days: periodDays(scope).map((day) => ({
      day,
      sessions: num(byDay.get(day)?.sessions),
      converting: num(byDay.get(day)?.converting),
    })),
    channels: toSplit(channels),
    sources: toSplit(sources),
    campaigns: toSplit(campaigns),
    devices: toSplit(devices),
    countries: toSplit(countries),
    next: [
      ...next
        .filter((r) => String(r.key) !== '')
        .slice(0, 12)
        .map((r) => ({ key: String(r.key), sessions: num(r.sessions) })),
      ...(ended ? [{ key: 'Ended here', sessions: num(ended.sessions) }] : []),
    ].sort((a, b) => b.sessions - a.sessions),
    ends: ends.map((r) => ({ key: String(r.key), sessions: num(r.sessions) })),
    ctas: ctas.map((r) => ({
      cta: (r.cta as string | null) ?? null,
      label: (r.label as string | null) ?? null,
      place: (r.place as string | null) ?? null,
      sessions: num(r.sessions),
    })),
    conversions: conversions.map((r) => ({
      name: String(r.name),
      label: labels.get(String(r.name)) ?? String(r.name),
      sessions: num(r.sessions),
    })),
    depth: DEPTH_LABELS.map((bucket) => ({ bucket, sessions: depthBy.get(bucket) ?? 0 })),
    time: TIME_BUCKET_LABELS.map((bucket) => ({ bucket, sessions: timeBy.get(bucket) ?? 0 })),
  };
}
