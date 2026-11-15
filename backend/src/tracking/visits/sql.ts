/**
 * What the visitor-analytics reports share (16 Nov 2026): the query they
 * take, the period and filters as SQL over `PageView`, the sessions that
 * converted, and the small arithmetic.
 */
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { CONVERSIONS } from '../catalog';
import { conversionsQuerySchema, conversionsScopeOf, type ConversionsScope } from '../reports';
import { CHANNELS } from './classify';

export const TZ = 'Asia/Kolkata';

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

/** The visit's source as the conversion reports group it (utm_source, else the referrer, else direct) */
export const VIEW_SOURCE = Prisma.sql`COALESCE(NULLIF(v."utmSource", ''), v."referrer", '(direct)')`;
/** The India day a page view fell on */
export const VIEW_DAY = Prisma.sql`to_char(((v."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${TZ})::date, 'YYYY-MM-DD')`;

/**
 * The period and the visit's filters (device, source, channel, country: the
 * same on every page of a visit), over page views aliased `v` (`before`: the
 * period just before). The kind-of-page filter is the pages' own
 * (`pageFilter`), so a visit's totals still count all its pages.
 */
export function viewFilters(scope: VisitsScope, period: 'now' | 'before' = 'now'): Prisma.Sql {
  const [from, to] = period === 'now' ? [scope.from, scope.to] : [scope.prevFrom, scope.prevTo];
  const parts: Prisma.Sql[] = [Prisma.sql`v."createdAt" >= ${from} AND v."createdAt" < ${to}`];
  if (scope.device) parts.push(Prisma.sql`v."device" = ${scope.device}`);
  if (scope.source) parts.push(Prisma.sql`${VIEW_SOURCE} = ${scope.source}`);
  if (scope.channel) parts.push(Prisma.sql`v."channel" = ${scope.channel}`);
  if (scope.country) parts.push(Prisma.sql`v."country" = ${scope.country}`);
  return Prisma.join(parts, ' AND ');
}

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
export function convertedCte(scope: VisitsScope, period: 'now' | 'before' = 'now'): Prisma.Sql {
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

/** Percentiles of a column, as Postgres has them (p75 is what Web Vitals judge by) */
export const p75 = (column: Prisma.Sql) =>
  Prisma.sql`percentile_cont(0.75) WITHIN GROUP (ORDER BY ${column})`;

/** The event names that are conversions (any copy, web or server, links a visit) */
export const CONVERSION_NAMES = CONVERSIONS.map((c) => c.name);

/**
 * The conversions each visit made in the period: one row per session and
 * conversion name, staff's own actions left out. A visit is linked by its
 * session id (the page load's, without consent, for the browser's copy).
 */
export function sessionConversionsSql(scope: VisitsScope, period: 'now' | 'before' = 'now') {
  const [from, to] = period === 'now' ? [scope.from, scope.to] : [scope.prevFrom, scope.prevTo];
  return Prisma.sql`
    SELECT e."sessionId", e."name", MIN(e."createdAt") AS "at"
    FROM "TrackingEvent" e
    WHERE e."createdAt" >= ${from} AND e."createdAt" < ${to}
      AND e."sessionId" IS NOT NULL
      AND e."name" IN (${Prisma.join(CONVERSION_NAMES)})
      AND COALESCE(e."props"->>'byStaff', 'false') <> 'true'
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
