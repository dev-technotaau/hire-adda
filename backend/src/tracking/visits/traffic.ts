/**
 * Traffic (visitor analytics, 16 Nov 2026): visits, pages, people and how
 * engaged they were, against the period before; by day, by hour of the week,
 * by channel, device, browser, system, country, kind of page and consent.
 *
 * A visit is a session (with analytics consent the visit's id, without it the
 * page load's), "engaged" as GA4 counts it: two pages or more, 10 seconds in
 * use, or a conversion. People are counted only where they allowed it.
 * Automated visits are left out unless asked for (tracking/real-visits.ts).
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { realVisit } from '../real-visits';
import { TZ, type Period } from '../scope';
import {
  VIEW_DAY,
  change,
  cookieChoicesSql,
  num,
  periodDays,
  rate,
  sessionConversionsSql,
  viewFilters,
  type VisitsScope,
} from './sql';

const ENGAGED_MS = 10_000;

export interface TrafficKpis {
  views: number;
  sessions: number;
  /** Distinct visitors (only those with analytics consent have an id) */
  visitors: number;
  newVisitors: number;
  returningVisitors: number;
  engagedSessions: number;
  engagedRate: number | null;
  bounceRate: number | null;
  viewsPerSession: number | null;
  /** Time in use per visit, and on the page per page view, ms */
  avgSessionActiveMs: number | null;
  avgPageActiveMs: number | null;
  convertingSessions: number;
  conversionRate: number | null;
  signedInSessions: number;
  /** Share of visits with analytics consent (the ones that join up across reloads) */
  consentedShare: number | null;
}

export interface TrafficReport {
  now: TrafficKpis;
  before: TrafficKpis;
  change: Record<keyof TrafficKpis, number | null>;
  days: Array<{
    day: string;
    views: number;
    sessions: number;
    engaged: number;
    converting: number;
  }>;
  /** Hour of the week (India time): 1 = Monday … 7 = Sunday, hour 0–23 */
  hours: Array<{ dow: number; hour: number; views: number; sessions: number }>;
  channels: Array<{
    channel: string;
    sessions: number;
    views: number;
    engagedRate: number | null;
    converting: number;
    conversionRate: number | null;
    before: number;
    change: number | null;
  }>;
  devices: Array<{ key: string; sessions: number }>;
  browsers: Array<{ key: string; sessions: number }>;
  systems: Array<{ key: string; sessions: number }>;
  countries: Array<{ key: string; sessions: number }>;
  pageTypes: Array<{ key: string; views: number; activeMs: number | null }>;
  /** The cookie choice each visit ended with (as the overview counts them) */
  consent: Array<{ key: string; sessions: number }>;
  /** Right now (as of the report, at most a minute old): whatever the period */
  live: LiveNow;
}

export interface LiveNow {
  /** Visits with a page shown or left in the last 5 minutes */
  activeVisits: number;
  views30m: number;
  /** Page views a minute, the last 30 minutes (oldest first) */
  perMinute: number[];
  pages: Array<{ path: string; visits: number }>;
  channels: Array<{ key: string; visits: number }>;
}

/**
 * Who is on the site now: the last 5 minutes' visits and the last 30 minutes'
 * page views. Without the automated ones, a visit shows once its visitor has
 * moved, touched or clicked something.
 */
export async function liveNow(visits: VisitsScope['visits'], now = new Date()): Promise<LiveNow> {
  const five = new Date(now.getTime() - 5 * 60_000);
  const thirty = new Date(now.getTime() - 30 * 60_000);
  const threeHours = new Date(now.getTime() - 3 * 60 * 60_000);
  const recent = Prisma.sql`(v."createdAt" >= ${five} OR v."leftAt" >= ${five})`;
  const span = { from: threeHours, to: now, prevFrom: threeHours, prevTo: threeHours, visits };
  const window = Prisma.sql`v."createdAt" >= ${threeHours} AND ${realVisit(span, Prisma.sql`v."sessionId"`)}`;
  const [counts, minutes, pages, channels] = await Promise.all([
    prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT COUNT(DISTINCT v."sessionId") FILTER (WHERE ${recent})::int AS active,
             COUNT(*) FILTER (WHERE v."createdAt" >= ${thirty})::int AS views
      FROM "PageView" v WHERE ${window}`,
    prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT date_trunc('minute', v."createdAt") AS minute, COUNT(*)::int AS views
      FROM "PageView" v WHERE ${window} AND v."createdAt" >= ${thirty} AND v."createdAt" < ${now}
      GROUP BY 1`,
    prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT v."path", COUNT(DISTINCT v."sessionId")::int AS visits
      FROM "PageView" v WHERE ${window} AND ${recent}
      GROUP BY 1 ORDER BY visits DESC LIMIT 8`,
    prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT v."channel" AS key, COUNT(DISTINCT v."sessionId")::int AS visits
      FROM "PageView" v WHERE ${window} AND ${recent}
      GROUP BY 1 ORDER BY visits DESC`,
  ]);
  const perMinute = new Array<number>(30).fill(0);
  const thisMinute = Math.floor(now.getTime() / 60_000);
  for (const m of minutes) {
    if (!(m.minute instanceof Date)) continue;
    const ago = thisMinute - Math.floor(m.minute.getTime() / 60_000);
    if (ago >= 0 && ago < 30) perMinute[29 - ago] += num(m.views);
  }
  return {
    activeVisits: num(counts[0]?.active),
    views30m: num(counts[0]?.views),
    perMinute,
    pages: pages.map((p) => ({ path: String(p.path), visits: num(p.visits) })),
    channels: channels.map((c) => ({ key: String(c.key), visits: num(c.visits) })),
  };
}

/** One row per visit in the period, with whether it converted */
function sessionsCte(scope: VisitsScope, period: Period) {
  return Prisma.sql`
    s AS (
      SELECT v."sessionId",
             COUNT(*)::int AS views,
             SUM(v."activeMs")::bigint AS active,
             MAX(v."visitorId") AS visitor,
             BOOL_OR(v."userId" IS NOT NULL) AS "signedIn",
             BOOL_OR(v."level" = 'FULL') AS consented,
             MAX(v."channel") AS channel
      FROM "PageView" v
      WHERE ${viewFilters(scope, period)}
      GROUP BY v."sessionId"
    ),
    c AS (SELECT DISTINCT "sessionId" FROM (${sessionConversionsSql(scope, period)}) x)`;
}

async function kpis(scope: VisitsScope, period: Period): Promise<TrafficKpis> {
  const from = period === 'now' ? scope.from : scope.prevFrom;
  const [row] = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    WITH ${sessionsCte(scope, period)}
    SELECT
      COUNT(*)::int AS sessions,
      COALESCE(SUM(s.views), 0)::int AS views,
      COUNT(DISTINCT s.visitor)::int AS visitors,
      COUNT(*) FILTER (WHERE s.views >= 2 OR s.active >= ${ENGAGED_MS} OR c."sessionId" IS NOT NULL)::int AS engaged,
      COUNT(*) FILTER (WHERE s.views = 1 AND s.active < ${ENGAGED_MS} AND c."sessionId" IS NULL)::int AS bounces,
      COALESCE(SUM(s.active), 0)::bigint AS active,
      COUNT(c."sessionId")::int AS converting,
      COUNT(*) FILTER (WHERE s."signedIn")::int AS "signedIn",
      COUNT(*) FILTER (WHERE s.consented)::int AS consented
    FROM s LEFT JOIN c ON c."sessionId" = s."sessionId"`;
  const [people] = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    WITH p AS (
      SELECT DISTINCT v."visitorId" FROM "PageView" v
      WHERE ${viewFilters(scope, period)} AND v."visitorId" IS NOT NULL
    )
    SELECT
      COUNT(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM "PageView" e WHERE e."visitorId" = p."visitorId" AND e."createdAt" < ${from}
      ))::int AS returning,
      COUNT(*)::int AS total
    FROM p`;
  const sessions = num(row?.sessions);
  const views = num(row?.views);
  const returning = num(people?.returning);
  return {
    views,
    sessions,
    visitors: num(row?.visitors),
    newVisitors: num(people?.total) - returning,
    returningVisitors: returning,
    engagedSessions: num(row?.engaged),
    engagedRate: rate(num(row?.engaged), sessions),
    bounceRate: rate(num(row?.bounces), sessions),
    viewsPerSession: rate(views, sessions),
    avgSessionActiveMs: rate(num(row?.active), sessions),
    avgPageActiveMs: rate(num(row?.active), views),
    convertingSessions: num(row?.converting),
    conversionRate: rate(num(row?.converting), sessions),
    signedInSessions: num(row?.signedIn),
    consentedShare: rate(num(row?.consented), sessions),
  };
}

type KeyRow = { key: string | null; n: unknown };

async function split(scope: VisitsScope, column: Prisma.Sql, limit = 12) {
  const rows = await prisma.$queryRaw<KeyRow[]>`
    SELECT ${column} AS key, COUNT(DISTINCT v."sessionId")::int AS n
    FROM "PageView" v WHERE ${viewFilters(scope)}
    GROUP BY 1 ORDER BY n DESC LIMIT ${limit}`;
  return rows.map((r) => ({ key: r.key ?? '(unknown)', sessions: num(r.n) }));
}

export async function trafficReport(scope: VisitsScope): Promise<TrafficReport> {
  const [now, before] = await Promise.all([kpis(scope, 'now'), kpis(scope, 'before')]);
  const changes = Object.fromEntries(
    (Object.keys(now) as Array<keyof TrafficKpis>).map((k) => {
      const a = now[k];
      const b = before[k];
      return [k, typeof a === 'number' && typeof b === 'number' ? change(a, b) : null];
    })
  ) as Record<keyof TrafficKpis, number | null>;

  const [
    dayRows,
    hourRows,
    channelRows,
    channelBefore,
    devices,
    browsers,
    systems,
    countries,
    types,
    consent,
    live,
  ] = await Promise.all([
    prisma.$queryRaw<Array<Record<string, unknown>>>`
        WITH ${sessionsCte(scope, 'now')},
        d AS (
          SELECT ${VIEW_DAY} AS day, v."sessionId", COUNT(*)::int AS views
          FROM "PageView" v WHERE ${viewFilters(scope)}
          GROUP BY 1, 2
        )
        SELECT d.day,
               SUM(d.views)::int AS views,
               COUNT(*)::int AS sessions,
               COUNT(*) FILTER (WHERE s.views >= 2 OR s.active >= ${ENGAGED_MS} OR c."sessionId" IS NOT NULL)::int AS engaged,
               COUNT(c."sessionId")::int AS converting
        FROM d JOIN s ON s."sessionId" = d."sessionId"
        LEFT JOIN c ON c."sessionId" = d."sessionId"
        GROUP BY d.day ORDER BY d.day`,
    prisma.$queryRaw<Array<Record<string, unknown>>>`
        SELECT EXTRACT(ISODOW FROM ((v."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${TZ}))::int AS dow,
               EXTRACT(HOUR FROM ((v."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${TZ}))::int AS hour,
               COUNT(*)::int AS views,
               COUNT(DISTINCT v."sessionId")::int AS sessions
        FROM "PageView" v WHERE ${viewFilters(scope)}
        GROUP BY 1, 2`,
    prisma.$queryRaw<Array<Record<string, unknown>>>`
        WITH ${sessionsCte(scope, 'now')}
        SELECT s.channel,
               COUNT(*)::int AS sessions,
               SUM(s.views)::int AS views,
               COUNT(*) FILTER (WHERE s.views >= 2 OR s.active >= ${ENGAGED_MS} OR c."sessionId" IS NOT NULL)::int AS engaged,
               COUNT(c."sessionId")::int AS converting
        FROM s LEFT JOIN c ON c."sessionId" = s."sessionId"
        GROUP BY s.channel ORDER BY sessions DESC`,
    prisma.$queryRaw<Array<Record<string, unknown>>>`
        SELECT v."channel", COUNT(DISTINCT v."sessionId")::int AS sessions
        FROM "PageView" v WHERE ${viewFilters(scope, 'before')}
        GROUP BY 1`,
    split(scope, Prisma.sql`v."device"`),
    split(scope, Prisma.sql`v."browser"`),
    split(scope, Prisma.sql`v."os"`),
    split(scope, Prisma.sql`v."country"`, 15),
    prisma.$queryRaw<Array<Record<string, unknown>>>`
        SELECT v."pageType" AS key, COUNT(*)::int AS views, AVG(v."activeMs")::float AS active
        FROM "PageView" v WHERE ${viewFilters(scope)}
        GROUP BY 1 ORDER BY views DESC`,
    prisma.$queryRaw<{ choice: string | null; n: unknown }[]>`${cookieChoicesSql(scope)}`,
    liveNow(scope.visits),
  ]);

  const byDay = new Map(dayRows.map((r) => [String(r.day), r]));
  const prevChannel = new Map(channelBefore.map((r) => [String(r.channel), num(r.sessions)]));
  return {
    now,
    before,
    change: changes,
    days: periodDays(scope).map((day) => {
      const r = byDay.get(day);
      return {
        day,
        views: num(r?.views),
        sessions: num(r?.sessions),
        engaged: num(r?.engaged),
        converting: num(r?.converting),
      };
    }),
    hours: hourRows.map((r) => ({
      dow: num(r.dow),
      hour: num(r.hour),
      views: num(r.views),
      sessions: num(r.sessions),
    })),
    channels: channelRows.map((r) => {
      const sessions = num(r.sessions);
      const prev = prevChannel.get(String(r.channel)) ?? 0;
      return {
        channel: String(r.channel),
        sessions,
        views: num(r.views),
        engagedRate: rate(num(r.engaged), sessions),
        converting: num(r.converting),
        conversionRate: rate(num(r.converting), sessions),
        before: prev,
        change: change(sessions, prev),
      };
    }),
    devices,
    browsers,
    systems,
    countries,
    pageTypes: types.map((r) => ({
      key: String(r.key),
      views: num(r.views),
      activeMs: r.active === null ? null : num(r.active),
    })),
    consent: consent.map((r) => ({ key: r.choice ?? 'unknown', sessions: num(r.n) })),
    live,
  };
}
