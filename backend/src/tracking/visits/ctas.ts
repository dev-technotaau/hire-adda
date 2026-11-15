/**
 * Entry points (visitor analytics, 16 Nov 2026): how people reach the pages
 * that turn visitors into accounts and leads (sign-up, sign-in, the hiring
 * enquiry, contact, pricing, checkout) and the windows that do the same
 * (contact, enquiry): from which page, which button or link (a marked call
 * to action, else the clicked link's words) and where on the page it sat,
 * which source or campaign brought those who began there, and what they went
 * on to convert. And every call to action and link that led somewhere, with
 * what followed.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { CONVERSIONS } from '../catalog';
import { classifyPath } from './classify';
import {
  KEY_PAGE_TYPES,
  VIEW_SOURCE,
  change,
  convertedCte,
  num,
  rate,
  sessionConversionsSql,
  viewFilters,
  type VisitsScope,
} from './sql';

type Raw = Record<string, unknown>;

export const KEY_PAGE_LABEL: Record<(typeof KEY_PAGE_TYPES)[number], string> = {
  auth_register: 'Sign-up page',
  auth_login: 'Sign-in page',
  enquiry: 'Hiring enquiry',
  contact: 'Contact page',
  pricing: 'Pricing',
  checkout: 'Checkout',
};

interface Via {
  cta: string | null;
  label: string | null;
  place: string | null;
}

export interface EntryTarget {
  pageType: string;
  label: string;
  views: number;
  sessions: number;
  prevViews: number;
  change: number | null;
  /** Came from another page of the site, or began the visit here */
  fromSite: number;
  fromOutside: number;
  converting: number;
  conversionRate: number | null;
  conversions: Array<{ name: string; label: string; sessions: number }>;
  fromPages: Array<{ key: string; pageType: string; views: number }>;
  ctas: Array<Via & { views: number; fromPage: string | null }>;
  sources: Array<{ key: string; channel: string; views: number }>;
  campaigns: Array<{ key: string; views: number }>;
}

export interface EntryPointsReport {
  targets: EntryTarget[];
  /** The kind of page they were on, against the key page or window they went to */
  matrix: Array<{ from: string; to: string; views: number }>;
  /** Every call to action and clicked link that opened another page */
  ctas: Array<
    Via & {
      fromType: string | null;
      toType: string | null;
      topTarget: string | null;
      navigations: number;
      sessions: number;
      converting: number;
      conversionRate: number | null;
    }
  >;
  /** Marked calls to action (data-track-cta) as clicked, wherever they led */
  ctaClicks: Array<{
    cta: string;
    place: string | null;
    clicks: number;
    prevClicks: number;
    change: number | null;
  }>;
  /** Windows opened (contact, enquiry, sign-in…) and what opened them */
  modals: Array<{
    modal: string;
    opens: number;
    prevOpens: number;
    change: number | null;
    sessions: number;
    converting: number;
    conversionRate: number | null;
    via: Array<{ key: string; opens: number }>;
    pages: Array<{ key: string; pageType: string; opens: number }>;
  }>;
}

/** The period, device and source over tracking events aliased `e` (as the conversion reports filter) */
function eventFilters(scope: VisitsScope, period: 'now' | 'before' = 'now'): Prisma.Sql {
  const [from, to] = period === 'now' ? [scope.from, scope.to] : [scope.prevFrom, scope.prevTo];
  const parts: Prisma.Sql[] = [Prisma.sql`e."createdAt" >= ${from} AND e."createdAt" < ${to}`];
  if (scope.device) parts.push(Prisma.sql`e."device" = ${scope.device}`);
  if (scope.source) {
    parts.push(
      Prisma.sql`COALESCE(NULLIF(e."utmSource", ''), e."referrer", '(direct)') = ${scope.source}`
    );
  }
  parts.push(Prisma.sql`COALESCE(e."props"->>'byStaff', 'false') <> 'true'`);
  return Prisma.join(parts, ' AND ');
}

const TOP_PER_TARGET = 8;
const KEY_TYPES = Prisma.join([...KEY_PAGE_TYPES]);

export async function entryPointsReport(scope: VisitsScope): Promise<EntryPointsReport> {
  const keyView = Prisma.sql`${viewFilters(scope)} AND v."pageType" IN (${KEY_TYPES})`;
  const [
    targetRows,
    prevRows,
    fromRows,
    viaRows,
    sourceRows,
    campaignRows,
    afterRows,
    matrixRows,
    ctaRows,
    clickRows,
    prevClickRows,
    modalRows,
    prevModalRows,
    modalVia,
    modalPages,
  ] = await Promise.all([
    prisma.$queryRaw<Raw[]>`
      WITH ${convertedCte(scope)}
      SELECT v."pageType", COUNT(*)::int AS views, COUNT(DISTINCT v."sessionId")::int AS sessions,
             COUNT(*) FILTER (WHERE NOT v."entry")::int AS "fromSite",
             COUNT(*) FILTER (WHERE v."entry")::int AS "fromOutside",
             COUNT(DISTINCT v."sessionId") FILTER (WHERE cs.last >= v."createdAt")::int AS converting
      FROM "PageView" v LEFT JOIN cs ON cs."sessionId" = v."sessionId"
      WHERE ${keyView}
      GROUP BY 1`,
    prisma.$queryRaw<Raw[]>`
      SELECT v."pageType", COUNT(*)::int AS views FROM "PageView" v
      WHERE ${viewFilters(scope, 'before')} AND v."pageType" IN (${KEY_TYPES})
      GROUP BY 1`,
    // The page before, by its kind of address
    prisma.$queryRaw<Raw[]>`
      SELECT * FROM (
        SELECT v."pageType" AS target, p."route" AS key, MODE() WITHIN GROUP (ORDER BY p."pageType") AS "fromType",
               COUNT(*)::int AS views,
               ROW_NUMBER() OVER (PARTITION BY v."pageType" ORDER BY COUNT(*) DESC) AS rank
        FROM "PageView" v
        JOIN "PageView" p ON p."sessionId" = v."sessionId" AND p."seq" = v."seq" - 1
        WHERE ${keyView} AND NOT v."entry"
        GROUP BY 1, 2
      ) x WHERE rank <= ${TOP_PER_TARGET}`,
    prisma.$queryRaw<Raw[]>`
      SELECT * FROM (
        SELECT v."pageType" AS target, v."viaCta" AS cta, v."viaLabel" AS label, v."viaPlace" AS place,
               MODE() WITHIN GROUP (ORDER BY v."fromPath") AS "fromPage",
               COUNT(*)::int AS views,
               ROW_NUMBER() OVER (PARTITION BY v."pageType" ORDER BY COUNT(*) DESC) AS rank
        FROM "PageView" v
        WHERE ${keyView} AND (v."viaCta" IS NOT NULL OR v."viaLabel" IS NOT NULL)
        GROUP BY 1, 2, 3, 4
      ) x WHERE rank <= 10`,
    prisma.$queryRaw<Raw[]>`
      SELECT * FROM (
        SELECT v."pageType" AS target, ${VIEW_SOURCE} AS key, MAX(v."channel") AS channel,
               COUNT(*)::int AS views,
               ROW_NUMBER() OVER (PARTITION BY v."pageType" ORDER BY COUNT(*) DESC) AS rank
        FROM "PageView" v WHERE ${keyView} AND v."entry"
        GROUP BY 1, 2
      ) x WHERE rank <= ${TOP_PER_TARGET}`,
    prisma.$queryRaw<Raw[]>`
      SELECT * FROM (
        SELECT v."pageType" AS target, v."utmCampaign" AS key, COUNT(*)::int AS views,
               ROW_NUMBER() OVER (PARTITION BY v."pageType" ORDER BY COUNT(*) DESC) AS rank
        FROM "PageView" v WHERE ${keyView} AND v."utmCampaign" IS NOT NULL
        GROUP BY 1, 2
      ) x WHERE rank <= 6`,
    prisma.$queryRaw<Raw[]>`
      WITH c AS (${sessionConversionsSql(scope)}),
      seen AS (
        SELECT v."pageType" AS target, v."sessionId", MIN(v."createdAt") AS at
        FROM "PageView" v WHERE ${keyView} GROUP BY 1, 2
      )
      SELECT seen.target, c."name", COUNT(DISTINCT c."sessionId")::int AS sessions
      FROM seen JOIN c ON c."sessionId" = seen."sessionId" AND c."at" >= seen.at
      GROUP BY 1, 2`,
    prisma.$queryRaw<Raw[]>`
      SELECT CASE WHEN v."entry" THEN '(began here)' ELSE COALESCE(p."pageType", '(unknown)') END AS "from",
             v."pageType" AS "to", COUNT(*)::int AS views
      FROM "PageView" v
      LEFT JOIN "PageView" p ON p."sessionId" = v."sessionId" AND p."seq" = v."seq" - 1
      WHERE ${keyView}
      GROUP BY 1, 2`,
    prisma.$queryRaw<Raw[]>`
      WITH ${convertedCte(scope)}
      SELECT v."viaCta" AS cta, v."viaLabel" AS label, v."viaPlace" AS place,
             MODE() WITHIN GROUP (ORDER BY p."pageType") AS "fromType",
             MODE() WITHIN GROUP (ORDER BY v."pageType") AS "toType",
             MODE() WITHIN GROUP (ORDER BY v."route") AS "topTarget",
             COUNT(*)::int AS navigations,
             COUNT(DISTINCT v."sessionId")::int AS sessions,
             COUNT(DISTINCT v."sessionId") FILTER (WHERE cs.last >= v."createdAt")::int AS converting
      FROM "PageView" v
      LEFT JOIN "PageView" p ON p."sessionId" = v."sessionId" AND p."seq" = v."seq" - 1
      LEFT JOIN cs ON cs."sessionId" = v."sessionId"
      WHERE ${viewFilters(scope)} AND (v."viaCta" IS NOT NULL OR v."viaLabel" IS NOT NULL)
      GROUP BY 1, 2, 3
      ORDER BY navigations DESC
      LIMIT 100`,
    prisma.$queryRaw<Raw[]>`
      SELECT e."props"->>'cta' AS cta, e."props"->>'place' AS place, COUNT(*)::int AS clicks
      FROM "TrackingEvent" e
      WHERE e."name" = 'cta_click' AND ${eventFilters(scope)}
      GROUP BY 1, 2 ORDER BY clicks DESC LIMIT 60`,
    prisma.$queryRaw<Raw[]>`
      SELECT e."props"->>'cta' AS cta, e."props"->>'place' AS place, COUNT(*)::int AS clicks
      FROM "TrackingEvent" e
      WHERE e."name" = 'cta_click' AND ${eventFilters(scope, 'before')}
      GROUP BY 1, 2`,
    prisma.$queryRaw<Raw[]>`
      WITH c AS (${sessionConversionsSql(scope)})
      SELECT COALESCE(e."subject", 'window') AS modal, COUNT(*)::int AS opens,
             COUNT(DISTINCT e."sessionId")::int AS sessions,
             COUNT(DISTINCT e."sessionId") FILTER (WHERE EXISTS (
               SELECT 1 FROM c WHERE c."sessionId" = e."sessionId" AND c."at" >= e."createdAt"
             ))::int AS converting
      FROM "TrackingEvent" e
      WHERE e."name" = 'modal_open' AND ${eventFilters(scope)}
      GROUP BY 1 ORDER BY opens DESC LIMIT 30`,
    prisma.$queryRaw<Raw[]>`
      SELECT COALESCE(e."subject", 'window') AS modal, COUNT(*)::int AS opens
      FROM "TrackingEvent" e
      WHERE e."name" = 'modal_open' AND ${eventFilters(scope, 'before')}
      GROUP BY 1`,
    prisma.$queryRaw<Raw[]>`
      SELECT * FROM (
        SELECT COALESCE(e."subject", 'window') AS modal,
               COALESCE(e."props"->>'cta', e."props"->>'via', '(not known)') AS key,
               COUNT(*)::int AS opens,
               ROW_NUMBER() OVER (PARTITION BY COALESCE(e."subject", 'window') ORDER BY COUNT(*) DESC) AS rank
        FROM "TrackingEvent" e
        WHERE e."name" = 'modal_open' AND ${eventFilters(scope)}
        GROUP BY 1, 2
      ) x WHERE rank <= 8`,
    prisma.$queryRaw<Raw[]>`
      SELECT * FROM (
        SELECT COALESCE(e."subject", 'window') AS modal, COALESCE(e."path", '/') AS key,
               COUNT(*)::int AS opens,
               ROW_NUMBER() OVER (PARTITION BY COALESCE(e."subject", 'window') ORDER BY COUNT(*) DESC) AS rank
        FROM "TrackingEvent" e
        WHERE e."name" = 'modal_open' AND ${eventFilters(scope)}
        GROUP BY 1, 2
      ) x WHERE rank <= 8`,
  ]);

  const labels = new Map(CONVERSIONS.map((c) => [c.name, c.label]));
  const prev = new Map(prevRows.map((r) => [String(r.pageType), num(r.views)]));
  const byTarget = <T>(rows: Raw[], map: (r: Raw) => T) => {
    const out = new Map<string, T[]>();
    for (const r of rows) {
      const k = String(r.target);
      out.set(k, [...(out.get(k) ?? []), map(r)]);
    }
    return out;
  };
  const fromPages = byTarget(fromRows, (r) => ({
    key: String(r.key),
    pageType: String(r.fromType ?? 'other'),
    views: num(r.views),
  }));
  const vias = byTarget(viaRows, (r) => ({
    cta: (r.cta as string | null) ?? null,
    label: (r.label as string | null) ?? null,
    place: (r.place as string | null) ?? null,
    views: num(r.views),
    fromPage: (r.fromPage as string | null) ?? null,
  }));
  const sources = byTarget(sourceRows, (r) => ({
    key: String(r.key),
    channel: String(r.channel ?? 'Direct'),
    views: num(r.views),
  }));
  const campaigns = byTarget(campaignRows, (r) => ({ key: String(r.key), views: num(r.views) }));
  const after = byTarget(afterRows, (r) => ({
    name: String(r.name),
    label: labels.get(String(r.name)) ?? String(r.name),
    sessions: num(r.sessions),
  }));
  const found = new Map(targetRows.map((r) => [String(r.pageType), r]));

  const targets: EntryTarget[] = KEY_PAGE_TYPES.map((pageType) => {
    const r = found.get(pageType) ?? {};
    const views = num(r.views);
    const sessions = num(r.sessions);
    const before = prev.get(pageType) ?? 0;
    return {
      pageType,
      label: KEY_PAGE_LABEL[pageType],
      views,
      sessions,
      prevViews: before,
      change: change(views, before),
      fromSite: num(r.fromSite),
      fromOutside: num(r.fromOutside),
      converting: num(r.converting),
      conversionRate: rate(num(r.converting), sessions),
      conversions: (after.get(pageType) ?? []).sort((a, b) => b.sessions - a.sessions),
      fromPages: (fromPages.get(pageType) ?? []).sort((a, b) => b.views - a.views),
      ctas: (vias.get(pageType) ?? []).sort((a, b) => b.views - a.views),
      sources: (sources.get(pageType) ?? []).sort((a, b) => b.views - a.views),
      campaigns: (campaigns.get(pageType) ?? []).sort((a, b) => b.views - a.views),
    };
  });

  // The windows, by the kind of page they opened on (from their path)
  const modalPageList = new Map<string, Array<{ key: string; pageType: string; opens: number }>>();
  const matrix = matrixRows.map((r) => ({
    from: String(r.from),
    to: String(r.to),
    views: num(r.views),
  }));
  for (const r of modalPages) {
    const modal = String(r.modal);
    const key = String(r.key);
    const pageType = classifyPath(key).pageType;
    modalPageList.set(modal, [
      ...(modalPageList.get(modal) ?? []),
      { key, pageType, opens: num(r.opens) },
    ]);
  }
  const modalMatrix = new Map<string, number>();
  for (const [modal, pages] of modalPageList) {
    for (const p of pages) {
      const k = `${p.pageType}\u0000window:${modal}`;
      modalMatrix.set(k, (modalMatrix.get(k) ?? 0) + p.opens);
    }
  }
  for (const [k, views] of modalMatrix) {
    const [from, to] = k.split('\u0000');
    matrix.push({ from, to, views });
  }

  const prevClicks = new Map(
    prevClickRows.map((r) => [`${String(r.cta)}\u0000${String(r.place ?? '')}`, num(r.clicks)])
  );
  const prevModals = new Map(prevModalRows.map((r) => [String(r.modal), num(r.opens)]));
  const modalVias = new Map<string, Array<{ key: string; opens: number }>>();
  for (const r of modalVia) {
    const modal = String(r.modal);
    modalVias.set(modal, [
      ...(modalVias.get(modal) ?? []),
      { key: String(r.key), opens: num(r.opens) },
    ]);
  }

  return {
    targets,
    matrix,
    ctas: ctaRows.map((r) => ({
      cta: (r.cta as string | null) ?? null,
      label: (r.label as string | null) ?? null,
      place: (r.place as string | null) ?? null,
      fromType: (r.fromType as string | null) ?? null,
      toType: (r.toType as string | null) ?? null,
      topTarget: (r.topTarget as string | null) ?? null,
      navigations: num(r.navigations),
      sessions: num(r.sessions),
      converting: num(r.converting),
      conversionRate: rate(num(r.converting), num(r.sessions)),
    })),
    ctaClicks: clickRows
      .filter((r) => r.cta)
      .map((r) => {
        const clicks = num(r.clicks);
        const before = prevClicks.get(`${String(r.cta)}\u0000${String(r.place ?? '')}`) ?? 0;
        return {
          cta: String(r.cta),
          place: (r.place as string | null) ?? null,
          clicks,
          prevClicks: before,
          change: change(clicks, before),
        };
      }),
    modals: modalRows.map((r) => {
      const modal = String(r.modal);
      const opens = num(r.opens);
      const before = prevModals.get(modal) ?? 0;
      return {
        modal,
        opens,
        prevOpens: before,
        change: change(opens, before),
        sessions: num(r.sessions),
        converting: num(r.converting),
        conversionRate: rate(num(r.converting), num(r.sessions)),
        via: (modalVias.get(modal) ?? []).sort((a, b) => b.opens - a.opens),
        pages: (modalPageList.get(modal) ?? []).sort((a, b) => b.opens - a.opens),
      };
    }),
  };
}
