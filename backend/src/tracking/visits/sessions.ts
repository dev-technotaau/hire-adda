/**
 * Visits one by one (visitor analytics, 16 Nov 2026; permission
 * `analytics.journeys`): each visit's source, place, device, pages in order
 * with the time on each, what was clicked to reach each page, how far each
 * was read, the clicks, problems and events on the way, and what it
 * converted. Never who it was: no account, name, email or visitor id is
 * shown, only whether the visit was signed in and as what kind of account.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { CONVERSIONS, TRACKING_EVENTS } from '../catalog';
import { isAdClick, sourceOf } from '../click-ids';
import {
  VIEW_SOURCE,
  convertedCte,
  likeEscape,
  num,
  numOrNull,
  viewFilters,
  type VisitsScope,
} from './sql';

type Raw = Record<string, unknown>;

export interface SessionListItem {
  id: string;
  startedAt: string;
  endedAt: string;
  landing: string;
  landingType: string;
  exitPage: string;
  pages: number;
  activeMs: number;
  durationMs: number;
  channel: string;
  source: string;
  campaign: string | null;
  device: string | null;
  browser: string | null;
  os: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  signedIn: boolean;
  role: string | null;
  consent: string;
  /** What it converted, in words (signing in isn't one) */
  conversions: string[];
  rageClicks: number;
  deadClicks: number;
  errors: number;
  notFound: number;
}

export interface SessionList {
  items: SessionListItem[];
  total: number;
  page: number;
  limit: number;
}

const CONVERSION_LABEL = new Map(
  CONVERSIONS.filter((c) => c.name !== 'login').map((c) => [c.name, c.label])
);

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v ?? ''));

export async function listSessions(
  scope: VisitsScope,
  opts: { page?: number; limit?: number; converted?: 'yes' | 'no' }
): Promise<SessionList> {
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(100, Math.max(5, opts.limit ?? 25));
  const having: Prisma.Sql[] = [];
  if (scope.q) having.push(Prisma.sql`BOOL_OR(v."path" ILIKE ${`%${likeEscape(scope.q)}%`})`);
  if (scope.pageType) having.push(Prisma.sql`BOOL_OR(v."pageType" = ${scope.pageType})`);
  const converted =
    opts.converted === 'yes'
      ? Prisma.sql`cs."sessionId" IS NOT NULL`
      : opts.converted === 'no'
        ? Prisma.sql`cs."sessionId" IS NULL`
        : Prisma.sql`TRUE`;
  const first = Prisma.sql`ORDER BY v."seq", v."createdAt"`;
  const last = Prisma.sql`ORDER BY v."seq" DESC, v."createdAt" DESC`;

  const rows = await prisma.$queryRaw<Raw[]>`
    WITH ${convertedCte(scope)},
    s AS (
      SELECT v."sessionId",
             MIN(v."createdAt") AS "startedAt",
             MAX(COALESCE(v."leftAt", v."createdAt")) AS "endedAt",
             (ARRAY_AGG(v."path" ${first}))[1] AS landing,
             (ARRAY_AGG(v."pageType" ${first}))[1] AS "landingType",
             (ARRAY_AGG(v."path" ${last}))[1] AS "exitPage",
             COUNT(*)::int AS pages,
             SUM(v."activeMs")::bigint AS active,
             SUM(v."durationMs")::bigint AS duration,
             (ARRAY_AGG(v."channel" ${first}))[1] AS channel,
             (ARRAY_AGG(${VIEW_SOURCE} ${first}))[1] AS source,
             (ARRAY_AGG(v."utmCampaign" ${first}))[1] AS campaign,
             (ARRAY_AGG(v."device" ${first}))[1] AS device,
             (ARRAY_AGG(v."browser" ${first}))[1] AS browser,
             (ARRAY_AGG(v."os" ${first}))[1] AS os,
             (ARRAY_AGG(v."country" ${first}))[1] AS country,
             (ARRAY_AGG(v."region" ${first}))[1] AS region,
             (ARRAY_AGG(v."city" ${first}))[1] AS city,
             BOOL_OR(v."userId" IS NOT NULL) AS "signedIn",
             MAX(v."role") AS role,
             MAX(v."level") AS consent,
             SUM(v."rageClicks")::int AS rage,
             SUM(v."deadClicks")::int AS dead,
             SUM(v."jsErrors")::int AS errors,
             COUNT(*) FILTER (WHERE v."status" = 404)::int AS "notFound"
      FROM "PageView" v
      WHERE ${viewFilters(scope)}
      GROUP BY v."sessionId"
      ${having.length ? Prisma.sql`HAVING ${Prisma.join(having, ' AND ')}` : Prisma.empty}
    )
    SELECT s.*, cs.names, COUNT(*) OVER () AS total
    FROM s LEFT JOIN cs ON cs."sessionId" = s."sessionId"
    WHERE ${converted}
    ORDER BY s."startedAt" DESC
    OFFSET ${(page - 1) * limit} LIMIT ${limit}`;

  return {
    items: rows.map((r) => ({
      id: String(r.sessionId),
      startedAt: iso(r.startedAt),
      endedAt: iso(r.endedAt),
      landing: String(r.landing ?? '/'),
      landingType: String(r.landingType ?? 'other'),
      exitPage: String(r.exitPage ?? '/'),
      pages: num(r.pages),
      activeMs: num(r.active),
      durationMs: num(r.duration),
      channel: String(r.channel ?? 'Direct'),
      source: String(r.source ?? '(direct)'),
      campaign: (r.campaign as string | null) ?? null,
      device: (r.device as string | null) ?? null,
      browser: (r.browser as string | null) ?? null,
      os: (r.os as string | null) ?? null,
      country: (r.country as string | null) ?? null,
      region: (r.region as string | null) ?? null,
      city: (r.city as string | null) ?? null,
      signedIn: Boolean(r.signedIn),
      role: (r.role as string | null) ?? null,
      consent: String(r.consent ?? 'BASIC'),
      conversions: ((r.names as string[] | null) ?? []).map((n) => CONVERSION_LABEL.get(n) ?? n),
      rageClicks: num(r.rage),
      deadClicks: num(r.dead),
      errors: num(r.errors),
      notFound: num(r.notFound),
    })),
    total: rows.length ? num(rows[0].total) : 0,
    page,
    limit,
  };
}

export interface SessionTimeline {
  id: string;
  summary: SessionListItem & {
    referrer: string | null;
    medium: string | null;
    term: string | null;
    content: string | null;
    clickIdType: string | null;
    /** That click was on an ad (Facebook tags ordinary links too: tracking/click-ids.ts) */
    clickIsAd: boolean;
    landingPath: string | null;
    /** Visits by the same browser (only with analytics consent; never who it is) */
    visitorVisits: number | null;
  };
  steps: Array<{
    kind: 'page' | 'event';
    at: string;
    /** Page */
    path?: string;
    pageType?: string;
    seq?: number;
    entry?: boolean;
    activeMs?: number;
    durationMs?: number;
    maxScroll?: number;
    clicks?: number;
    rageClicks?: number;
    deadClicks?: number;
    errors?: number;
    status?: number;
    via?: { cta: string | null; label: string | null; place: string | null } | null;
    /** How the site was left, on the visit's last page */
    exitKind?: string | null;
    vitals?: { lcpMs: number | null; inpMs: number | null; cls: number | null };
    /** Event */
    name?: string;
    label?: string;
    category?: string;
    subject?: string | null;
    step?: string | null;
    conversion?: boolean;
    props?: Record<string, unknown> | null;
  }>;
}

/** One visit, page by page and event by event; null when there is no such visit */
export async function sessionTimeline(sessionId: string): Promise<SessionTimeline | null> {
  const views = await prisma.pageView.findMany({
    where: { sessionId },
    orderBy: [{ seq: 'asc' }, { createdAt: 'asc' }],
    take: 500,
  });
  if (!views.length) return null;
  const [events, visitorVisits] = await Promise.all([
    prisma.trackingEvent.findMany({
      // The visit's own record, not the tag check's housekeeping
      where: { sessionId, name: { notIn: ['tag_check'] } },
      orderBy: { createdAt: 'asc' },
      take: 500,
      select: {
        name: true,
        category: true,
        subject: true,
        step: true,
        path: true,
        source: true,
        props: true,
        createdAt: true,
      },
    }),
    views[0].visitorId
      ? prisma.pageView
          .groupBy({ by: ['sessionId'], where: { visitorId: views[0].visitorId } })
          .then((g) => g.length)
      : Promise.resolve(null),
  ]);

  // Staff acting for someone (a byStaff copy) isn't the visit's own doing
  const own = events.filter(
    (e) =>
      !(
        e.props &&
        typeof e.props === 'object' &&
        (e.props as Record<string, unknown>).byStaff === true
      )
  );
  const first = views[0];
  const lastView = views[views.length - 1];
  const converted = [...new Set(own.map((e) => CONVERSION_LABEL.get(e.name)))].filter(
    (label): label is string => label !== undefined
  );
  const sum = (k: 'activeMs' | 'durationMs' | 'rageClicks' | 'deadClicks' | 'jsErrors') =>
    views.reduce((total, v) => total + (v[k] ?? 0), 0);

  const steps: SessionTimeline['steps'] = [
    ...views.map((v) => ({
      kind: 'page' as const,
      at: v.createdAt.toISOString(),
      path: v.path,
      pageType: v.pageType,
      seq: v.seq,
      entry: v.entry,
      activeMs: v.activeMs,
      durationMs: v.durationMs,
      maxScroll: v.maxScroll,
      clicks: v.clicks,
      rageClicks: v.rageClicks,
      deadClicks: v.deadClicks,
      errors: v.jsErrors,
      status: v.status,
      via:
        v.viaCta || v.viaLabel || v.viaPlace
          ? { cta: v.viaCta, label: v.viaLabel, place: v.viaPlace }
          : null,
      exitKind: v === lastView ? v.exitKind : null,
      vitals: { lcpMs: v.lcpMs, inpMs: v.inpMs, cls: v.cls },
    })),
    ...own.map((e) => ({
      kind: 'event' as const,
      at: e.createdAt.toISOString(),
      name: e.name,
      label: TRACKING_EVENTS[e.name]?.label ?? e.name,
      category: e.category,
      subject: e.subject,
      step: e.step,
      path: e.path ?? undefined,
      conversion: CONVERSION_LABEL.has(e.name),
      props:
        e.props && typeof e.props === 'object' && !Array.isArray(e.props)
          ? (e.props as Record<string, unknown>)
          : null,
    })),
  ].sort((a, b) => a.at.localeCompare(b.at) || (a.kind === 'page' ? -1 : 1));

  return {
    id: sessionId,
    summary: {
      id: sessionId,
      startedAt: first.createdAt.toISOString(),
      endedAt: (lastView.leftAt ?? lastView.createdAt).toISOString(),
      landing: first.path,
      landingType: first.pageType,
      exitPage: lastView.path,
      pages: views.length,
      activeMs: sum('activeMs'),
      durationMs: sum('durationMs'),
      channel: first.channel,
      source: sourceOf(first),
      campaign: first.utmCampaign,
      device: first.device,
      browser: first.browser,
      os: first.os,
      country: first.country,
      region: first.region,
      city: first.city,
      signedIn: views.some((v) => v.userId),
      role: views.find((v) => v.role)?.role ?? null,
      consent: first.level,
      conversions: converted,
      rageClicks: sum('rageClicks'),
      deadClicks: sum('deadClicks'),
      errors: sum('jsErrors'),
      notFound: views.filter((v) => v.status === 404).length,
      referrer: first.referrer,
      medium: first.utmMedium,
      term: first.utmTerm,
      content: first.utmContent,
      clickIdType: first.clickIdType,
      clickIsAd: isAdClick(first.clickIdType, first.utmMedium),
      landingPath: first.landingPath,
      visitorVisits: numOrNull(visitorVisits),
    },
    steps,
  };
}
