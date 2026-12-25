/**
 * What the visitor-analytics reports share (16 Nov 2026): the query they
 * take, the period and filters as SQL over `PageView`, the sessions that
 * converted, and the small arithmetic.
 */
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { CONVERSIONS } from '../catalog';
import { mediumSql, sourceSql } from '../click-ids';
import { realVisit } from '../real-visits';
import {
  TZ,
  conversionsQuerySchema,
  conversionsScopeOf,
  spanOf,
  type ConversionsScope,
  type Period,
} from '../scope';
import { CHANNELS } from './classify';

const text = (max: number) =>
  z.preprocess(
    (v) => (typeof v === 'string' ? v.trim() || undefined : v),
    z.string().max(max).optional()
  );

/** The conversions query, plus the visitor analytics' own filters */
export const visitsQuerySchema = conversionsQuerySchema.extend({
  channel: z.preprocess(
    (v) => (v === '' || v === 'all' ? undefined : v),
    z.enum(CHANNELS).optional()
  ),
  /** ISO country */
  country: z.preprocess(
    (v) => (typeof v === 'string' && v ? v.toUpperCase() : undefined),
    z
      .string()
      .regex(/^[A-Z]{2}$/)
      .optional()
  ),
  pageType: text(40),
  /** A page (its path), for a page's or a landing page's own report and the heatmap */
  path: text(300),
  /** Pages grouped by their address or by its kind */
  by: z.enum(['path', 'route']).optional(),
  /** The heatmap's device and kind */
  heatDevice: z.enum(['mobile', 'tablet', 'desktop']).optional(),
  heatKind: z.enum(['click', 'rage', 'dead']).optional(),
  /** A text search in a list */
  q: text(100),
  /** Sessions: converted or not */
  converted: z.enum(['yes', 'no']).optional(),
  /** Journeys: steps named by their kind of page, or by their kind of address */
  level: z.enum(['type', 'route']).optional(),
  page: z.coerce.number().int().min(1).max(10_000).optional(),
  limit: z.coerce.number().int().min(5).max(200).optional(),
});
export type VisitsQuery = z.infer<typeof visitsQuerySchema>;

export interface VisitsScope extends ConversionsScope {
  channel: string | null;
  country: string | null;
  pageType: string | null;
  path: string | null;
  by: 'path' | 'route';
  q: string | null;
  level: 'type' | 'route';
}

export function visitsScopeOf(q: VisitsQuery, now = new Date()): VisitsScope {
  return {
    ...conversionsScopeOf(q, now),
    channel: q.channel ?? null,
    country: q.country ?? null,
    pageType: q.pageType ?? null,
    path: q.path ?? null,
    by: q.by ?? 'path',
    q: q.q ?? null,
    level: q.level ?? 'type',
  };
}

/** The visit's source and medium, as every report names them */
export const VIEW_SOURCE = sourceSql('v');
export const VIEW_MEDIUM = mediumSql('v');
/** The India day a page view fell on */
export const VIEW_DAY = Prisma.sql`to_char(((v."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${TZ})::date, 'YYYY-MM-DD')`;

/** The conversion reports have no channel or country filter */
type ViewScope = ConversionsScope & Partial<Pick<VisitsScope, 'channel' | 'country'>>;

/**
 * The period and the visit's filters (device, source, channel, country: the
 * same on every page of a visit; and whether someone made it), over page views
 * aliased `v` (`before`: the period just before). The kind-of-page filter is
 * the pages' own (`pageFilter`), so a visit's totals still count all its pages.
 */
export function viewFilters(scope: ViewScope, period: Period = 'now'): Prisma.Sql {
  const [from, to] = spanOf(scope, period);
  const parts: Prisma.Sql[] = [Prisma.sql`v."createdAt" >= ${from} AND v."createdAt" < ${to}`];
  if (scope.device) parts.push(Prisma.sql`v."device" = ${scope.device}`);
  if (scope.source) parts.push(Prisma.sql`${VIEW_SOURCE} = ${scope.source}`);
  if (scope.channel) parts.push(Prisma.sql`v."channel" = ${scope.channel}`);
  if (scope.country) parts.push(Prisma.sql`v."country" = ${scope.country}`);
  if (scope.visits === 'real') parts.push(realVisit(scope, Prisma.sql`v."sessionId"`, period));
  return Prisma.join(parts, ' AND ');
}

/** The heatmap clicks of the page views the filters keep, aliased `c` */
export const clickFilters = (scope: ViewScope, period: Period = 'now'): Prisma.Sql =>
  Prisma.sql`c."pageViewId" IN (SELECT v."id" FROM "PageView" v WHERE ${viewFilters(scope, period)})`;

/** Not a staff member's doing, over events aliased `e` */
const NOT_STAFF = Prisma.sql`COALESCE(e."props"->>'byStaff', 'false') <> 'true'`;

/**
 * The same filters over the visits' events, aliased `e`. An event knows its
 * device and source; the channel and country are its visit's page views'.
 */
export function eventFilters(scope: ViewScope, period: Period = 'now'): Prisma.Sql {
  const [from, to] = spanOf(scope, period);
  const parts = [Prisma.sql`e."createdAt" >= ${from} AND e."createdAt" < ${to}`, NOT_STAFF];
  if (scope.channel || scope.country) {
    parts.push(
      Prisma.sql`e."sessionId" IN (SELECT v."sessionId" FROM "PageView" v WHERE ${viewFilters(scope, period)})`
    );
  } else {
    if (scope.device) parts.push(Prisma.sql`e."device" = ${scope.device}`);
    if (scope.source) parts.push(Prisma.sql`${sourceSql('e')} = ${scope.source}`);
    parts.push(realVisit(scope, Prisma.sql`e."sessionId"`, period));
  }
  return Prisma.join(parts, ' AND ');
}

/** The cookie choice each visit ended with: the one saved on the way, else the one it began with */
export function cookieChoicesSql(scope: ViewScope): Prisma.Sql {
  const [from, to] = spanOf(scope);
  return Prisma.sql`
    SELECT choice, COUNT(*)::int AS n FROM (
      SELECT (ARRAY_AGG(
                CASE WHEN e."name" <> 'consent_update' THEN e."props"->>'consent'
                     WHEN e."props"->>'analytics' = 'true' AND e."props"->>'marketing' = 'true' THEN 'all'
                     WHEN e."props"->>'analytics' = 'true' THEN 'analytics'
                     WHEN e."props"->>'marketing' = 'true' THEN 'marketing' ELSE 'none' END
                ORDER BY (e."name" = 'consent_update') DESC, e."createdAt" DESC))[1] AS choice
      FROM "TrackingEvent" e
      WHERE e."name" IN ('session_start', 'consent_update')
        AND e."createdAt" >= ${from} AND e."createdAt" < ${to}
        AND e."sessionId" IN (SELECT v."sessionId" FROM "PageView" v WHERE ${viewFilters(scope)})
      GROUP BY e."sessionId"
    ) x
    GROUP BY 1 ORDER BY n DESC`;
}

/** The filtered page views with what came before and after each in its visit, as a table */
export const viewsInOrder = (scope: ViewScope): Prisma.Sql => Prisma.sql`(
        SELECT v.*, LAG(v."route") OVER w AS "prevRoute", LAG(v."pageType") OVER w AS "prevType",
               LEAD(v."id") OVER w AS "nextId", LEAD(v."path") OVER w AS "next",
               LEAD(v."viaCta") OVER w AS "nextCta", LEAD(v."viaLabel") OVER w AS "nextLabel",
               LEAD(v."viaPlace") OVER w AS "nextPlace"
        FROM "PageView" v WHERE ${viewFilters(scope)}
        WINDOW w AS (PARTITION BY v."sessionId" ORDER BY v."seq", v."createdAt")
      )`;

/** The kind of page and the text searched for, over page views aliased `v` (TRUE without them) */
export function pageFilter(scope: VisitsScope): Prisma.Sql {
  const parts: Prisma.Sql[] = [];
  if (scope.pageType) parts.push(Prisma.sql`v."pageType" = ${scope.pageType}`);
  if (scope.q) parts.push(Prisma.sql`v."path" ILIKE ${`%${likeEscape(scope.q)}%`}`);
  return parts.length ? Prisma.join(parts, ' AND ') : Prisma.sql`TRUE`;
}

/** A text for ILIKE, its wildcards taken literally */
export const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** The page as the reports group it: its address, or its kind of address */
export const pageKey = (scope: Pick<VisitsScope, 'by'>) =>
  scope.by === 'route' ? Prisma.sql`v."route"` : Prisma.sql`v."path"`;

/** One page (or kind of address) the report is about */
export function onePage(scope: VisitsScope): Prisma.Sql {
  return scope.by === 'route'
    ? Prisma.sql`v."route" = ${scope.path ?? ''}`
    : Prisma.sql`v."path" = ${scope.path ?? ''}`;
}

/** The conversions each visit made, latest first: `cs ("sessionId", last, first, names)` */
export function convertedCte(scope: ConversionsScope, period: Period = 'now'): Prisma.Sql {
  return Prisma.sql`cs AS (
    SELECT x."sessionId", MAX(x."at") AS last, MIN(x."at") AS first, ARRAY_AGG(DISTINCT x."name") AS names
    FROM (${sessionConversionsSql(scope, period)}) x
    GROUP BY x."sessionId"
  )`;
}

/** The kinds of page people go to to sign up, sign in or get in touch */
export const KEY_PAGE_TYPES = [
  'auth_register',
  'auth_login',
  'enquiry',
  'contact',
  'pricing',
  'checkout',
] as const;

/** Percentiles of a column, as Postgres has them (p75 is what Web Vitals judge by); null with fewer than `least` */
export const p75 = (column: Prisma.Sql, least = 1) =>
  Prisma.sql`CASE WHEN COUNT(${column}) >= ${least}::int THEN percentile_cont(0.75) WITHIN GROUP (ORDER BY ${column}) END`;

/**
 * The conversions each visit made in the period: one row per session and
 * conversion name, staff's own actions left out. A visit is linked by its
 * session id (the page load's, without consent, for the browser's copy); any
 * copy, web or server, links it. Signing in is coming back, so it makes no
 * visit "converted"; only what asks how people sign in counts it
 * (`signIn`).
 */
export function sessionConversionsSql(
  scope: ConversionsScope,
  period: Period = 'now',
  { signIn = false } = {}
) {
  const [from, to] = spanOf(scope, period);
  const names = CONVERSIONS.map((c) => c.name).filter((name) => signIn || name !== 'login');
  return Prisma.sql`
    SELECT e."sessionId", e."name", MIN(e."createdAt") AS "at"
    FROM "TrackingEvent" e
    WHERE e."createdAt" >= ${from} AND e."createdAt" < ${to}
      AND e."sessionId" IS NOT NULL
      AND e."name" IN (${Prisma.join(names)})
      AND ${NOT_STAFF}
    GROUP BY e."sessionId", e."name"`;
}

export const num = (v: unknown): number => {
  if (typeof v === 'bigint') return Number(v);
  if (typeof v === 'number') return v;
  if (v instanceof Prisma.Decimal) return v.toNumber();
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
export const numOrNull = (v: unknown): number | null =>
  v === null || v === undefined ? null : num(v);
export const rate = (part: number, whole: number): number | null =>
  whole > 0 ? part / whole : null;
/** The change from before to now, as a share (0.25 = 25% up); null without a base */
export const change = (now: number, before: number): number | null =>
  before > 0 ? (now - before) / before : now > 0 ? null : 0;

/** Every day of the period, as the India dates the series use */
export function periodDays(scope: { from: Date; to: Date }): string[] {
  const days: string[] = [];
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ });
  const last = fmt.format(new Date(scope.to.getTime() - 1));
  let at = new Date(scope.from.getTime());
  for (let i = 0; i < 400; i++) {
    const day = fmt.format(at);
    if (days[days.length - 1] !== day) days.push(day);
    if (day >= last) break;
    at = new Date(at.getTime() + 24 * 60 * 60 * 1000);
  }
  return days;
}
