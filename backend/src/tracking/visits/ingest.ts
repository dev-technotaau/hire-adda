/**
 * Recording page views and the clicks behind the heatmaps (visitor
 * analytics, 16 Nov 2026). They come with a page's tracking batch
 * (POST /public/track, `views` and `clicks` beside its `events`).
 *
 * A page view is sent when the page shows (`start`) and again when it is
 * left or hidden (`leave`, with how long it held the visitor, the scroll, the
 * clicks, the errors and the Web Vitals), and once more when the visitor first
 * moves, touches or presses something (`acted`): what a robot never does
 * (tracking/real-visits.ts). All carry the page's own id: the
 * first to arrive makes the row, the next only adds to it (time, scroll and
 * counts never go down), so a lost or late beacon costs nothing. An id can't
 * be moved to another visit. Robots and the switched-off first-party record
 * keep nothing, as for the events.
 */
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { cleanPath, cleanText, type TrackingContext } from '../context';
import { browserOf, channelOf, classifyPath, deviceOfWidth, osOf, type GeoPlace } from './classify';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const LABEL = /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,63}$/;
const EMAILISH = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const PHONEISH = /\+?\d[\d\s().-]{7,}\d/;
const DAY_MS = 24 * 60 * 60 * 1000;
/** A page shown longer than this was left open: its time stops counting here */
const MAX_PAGE_MS = 2 * 60 * 60 * 1000;
/** Clicks kept from one batch, and from one page view's batches in all */
export const MAX_CLICKS_PER_BATCH = 60;

const ms = z.number().int().min(0).max(DAY_MS);
const count = z.number().int().min(0).max(100_000);

/** One page view's beacon, as the page sends it (frontend lib/analytics/page-tracker.ts) */
export const pageViewSchema = z.object({
  id: z.string().regex(UUID_V4),
  /**
   * The visit the page showed in, when the page knows it: a page left after its
   * visit ran out (30 minutes idle) is still its old visit's
   */
  sid: z.string().regex(UUID_V4).optional(),
  /** start: the page showed; leave: it was left or hidden */
  t: z.enum(['start', 'leave']),
  path: z.string().max(500),
  seq: z.number().int().min(1).max(10_000).optional(),
  entry: z.boolean().optional(),
  from: z.string().max(500).optional(),
  via: z
    .object({
      cta: z.string().max(64).optional(),
      label: z.string().max(80).optional(),
      place: z.string().max(40).optional(),
    })
    .optional(),
  vw: z.number().int().min(100).max(10_000).optional(),
  status: z.number().int().min(100).max(599).optional(),
  /** How long ago the page showed, ms (dates a row its leave beacon made) */
  age: ms.optional(),
  active: ms.optional(),
  dur: ms.optional(),
  scroll: z.number().int().min(0).max(100).optional(),
  docH: z.number().int().min(0).max(5_000_000).optional(),
  clicks: count.optional(),
  /** The mouse moved, or a key, a wheel or a finger was used on it */
  acted: z.boolean().optional(),
  rage: count.optional(),
  dead: count.optional(),
  errors: count.optional(),
  vitals: z
    .object({
      lcp: ms.optional(),
      inp: ms.optional(),
      cls: z.number().min(0).max(100).optional(),
      ttfb: ms.optional(),
      fcp: ms.optional(),
    })
    .optional(),
  next: z.string().max(500).optional(),
  exit: z.enum(['next', 'outbound', 'hidden']).optional(),
});
export type PageViewBeacon = z.infer<typeof pageViewSchema>;

/** One click for the heatmaps */
export const pageClickSchema = z.object({
  pv: z.string().regex(UUID_V4).optional(),
  path: z.string().max(500),
  x: z.number().min(0).max(100),
  y: z.number().int().min(0).max(5_000_000),
  vw: z.number().int().min(100).max(10_000),
  docH: z.number().int().min(0).max(5_000_000).optional(),
  k: z.enum(['click', 'rage', 'dead']).optional(),
  el: z.string().max(160).optional(),
  label: z.string().max(80).optional(),
  cta: z.string().max(64).optional(),
});

/** A label, button text or element description: short, and never an email or a number to call */
export function cleanLabel(value: unknown, max = 60): string | null {
  const text = cleanText(value, max);
  if (!text || PHONEISH.test(text) || EMAILISH.test(text)) return null;
  return text;
}

const cta = (value: string | undefined) => (value && LABEL.test(value) ? value : null);
const capMs = (value: number | undefined) => Math.min(value ?? 0, MAX_PAGE_MS);
const vital = (value: number | undefined) =>
  value === undefined ? null : Math.round(Math.min(value, 120_000));

/** Who, from where and on what: what every page view of the batch shares */
export interface ViewSender {
  /** The visit's context (consent, ids, first-touch source) as the batch carries it */
  ctx: Pick<
    TrackingContext,
    | 'level'
    | 'visitorId'
    | 'sessionId'
    | 'referrer'
    | 'utmSource'
    | 'utmMedium'
    | 'utmCampaign'
    | 'utmTerm'
    | 'utmContent'
    | 'clickIdType'
    | 'landingPath'
  >;
  userId: string | null;
  role: string | null;
  userAgent: string | null;
  device: string | null;
  geo: GeoPlace;
}

/** The row a beacon makes, or the values it adds to one */
export function pageViewRow(beacon: PageViewBeacon, sender: ViewSender, now = new Date()) {
  const path = cleanPath(beacon.path) ?? '/';
  const { route, pageType } = classifyPath(path);
  const ctx = sender.ctx;
  const leave = beacon.t === 'leave';
  const age = Math.min(beacon.age ?? beacon.dur ?? 0, MAX_PAGE_MS);
  return {
    id: beacon.id,
    visitorId: ctx.visitorId,
    // A page view always belongs to a visit: the page load's own id without consent
    sessionId: beacon.sid ?? ctx.sessionId ?? beacon.id,
    userId: sender.userId,
    role: sender.userId ? sender.role : null,
    level: ctx.level,
    path,
    route,
    pageType,
    seq: beacon.seq ?? 1,
    entry: beacon.entry ?? false,
    fromPath: cleanPath(beacon.from) ?? null,
    viaCta: cta(beacon.via?.cta),
    viaLabel: cleanLabel(beacon.via?.label),
    viaPlace: cleanLabel(beacon.via?.place, 40),
    referrer: ctx.referrer,
    utmSource: ctx.utmSource,
    utmMedium: ctx.utmMedium,
    utmCampaign: ctx.utmCampaign,
    utmTerm: ctx.utmTerm,
    utmContent: ctx.utmContent,
    clickIdType: ctx.clickIdType,
    landingPath: ctx.landingPath,
    channel: channelOf(ctx),
    device: sender.device,
    browser: browserOf(sender.userAgent),
    os: osOf(sender.userAgent),
    viewport: beacon.vw ? Math.round(beacon.vw / 10) * 10 : null,
    country: sender.geo.country,
    region: sender.geo.region,
    city: sender.geo.city,
    geoLat: sender.geo.lat,
    geoLon: sender.geo.lon,
    status: beacon.status ?? 200,
    activeMs: capMs(beacon.active),
    durationMs: capMs(beacon.dur),
    maxScroll: beacon.scroll ?? 0,
    docHeight: beacon.docH ?? null,
    clicks: beacon.clicks ?? 0,
    acted: beacon.acted ?? null,
    rageClicks: beacon.rage ?? 0,
    deadClicks: beacon.dead ?? 0,
    jsErrors: beacon.errors ?? 0,
    lcpMs: vital(beacon.vitals?.lcp),
    inpMs: vital(beacon.vitals?.inp),
    cls:
      beacon.vitals?.cls === undefined
        ? null
        : Math.round(Math.min(beacon.vitals.cls, 100) * 1000) / 1000,
    ttfbMs: vital(beacon.vitals?.ttfb),
    fcpMs: vital(beacon.vitals?.fcp),
    nextPath: cleanPath(beacon.next) ?? null,
    exitKind: beacon.exit ?? null,
    leftAt: leave ? now : null,
    createdAt: leave ? new Date(now.getTime() - age) : now,
  };
}

type Row = ReturnType<typeof pageViewRow>;

/**
 * Make or add to each page view. One statement a view: the first beacon makes
 * the row, the next keeps the larger time, scroll and counts and fills what it
 * newly knows (where they went next, the Web Vitals). Never moves a view to
 * another visit.
 */
export async function recordPageViews(rows: Row[]): Promise<number> {
  let kept = 0;
  for (const r of rows) {
    const done = await prisma.$executeRaw`
      INSERT INTO "PageView" (
        "id", "visitorId", "sessionId", "userId", "role", "level", "path", "route", "pageType",
        "seq", "entry", "fromPath", "viaCta", "viaLabel", "viaPlace", "referrer", "utmSource",
        "utmMedium", "utmCampaign", "utmTerm", "utmContent", "clickIdType", "landingPath",
        "channel", "device", "browser", "os", "viewport", "country", "region", "city", "geoLat",
        "geoLon", "status", "activeMs", "durationMs", "maxScroll", "docHeight", "clicks", "acted",
        "rageClicks", "deadClicks", "jsErrors", "lcpMs", "inpMs", "cls", "ttfbMs", "fcpMs",
        "nextPath", "exitKind", "leftAt", "createdAt"
      ) VALUES (
        ${r.id}, ${r.visitorId}, ${r.sessionId}, ${r.userId}, ${r.role}, ${r.level}, ${r.path},
        ${r.route}, ${r.pageType}, ${r.seq}, ${r.entry}, ${r.fromPath}, ${r.viaCta},
        ${r.viaLabel}, ${r.viaPlace}, ${r.referrer}, ${r.utmSource}, ${r.utmMedium},
        ${r.utmCampaign}, ${r.utmTerm}, ${r.utmContent}, ${r.clickIdType}, ${r.landingPath},
        ${r.channel}, ${r.device}, ${r.browser}, ${r.os}, ${r.viewport}, ${r.country},
        ${r.region}, ${r.city}, ${r.geoLat}, ${r.geoLon}, ${r.status}, ${r.activeMs},
        ${r.durationMs}, ${r.maxScroll}, ${r.docHeight}, ${r.clicks}, ${r.acted}, ${r.rageClicks},
        ${r.deadClicks}, ${r.jsErrors}, ${r.lcpMs}, ${r.inpMs}, ${r.cls}, ${r.ttfbMs},
        ${r.fcpMs}, ${r.nextPath}, ${r.exitKind}, ${r.leftAt}, ${r.createdAt}
      )
      ON CONFLICT ("id") DO UPDATE SET
        "activeMs" = GREATEST("PageView"."activeMs", EXCLUDED."activeMs"),
        "durationMs" = GREATEST("PageView"."durationMs", EXCLUDED."durationMs"),
        "maxScroll" = GREATEST("PageView"."maxScroll", EXCLUDED."maxScroll"),
        "docHeight" = COALESCE(EXCLUDED."docHeight", "PageView"."docHeight"),
        "clicks" = GREATEST("PageView"."clicks", EXCLUDED."clicks"),
        "acted" = GREATEST("PageView"."acted", EXCLUDED."acted"),
        "rageClicks" = GREATEST("PageView"."rageClicks", EXCLUDED."rageClicks"),
        "deadClicks" = GREATEST("PageView"."deadClicks", EXCLUDED."deadClicks"),
        "jsErrors" = GREATEST("PageView"."jsErrors", EXCLUDED."jsErrors"),
        "status" = GREATEST("PageView"."status", EXCLUDED."status"),
        "lcpMs" = COALESCE(EXCLUDED."lcpMs", "PageView"."lcpMs"),
        "inpMs" = GREATEST("PageView"."inpMs", EXCLUDED."inpMs"),
        "cls" = GREATEST("PageView"."cls", EXCLUDED."cls"),
        "ttfbMs" = COALESCE("PageView"."ttfbMs", EXCLUDED."ttfbMs"),
        "fcpMs" = COALESCE("PageView"."fcpMs", EXCLUDED."fcpMs"),
        "nextPath" = COALESCE(EXCLUDED."nextPath", "PageView"."nextPath"),
        "exitKind" = COALESCE(EXCLUDED."exitKind", "PageView"."exitKind"),
        "leftAt" = COALESCE(EXCLUDED."leftAt", "PageView"."leftAt"),
        "userId" = COALESCE("PageView"."userId", EXCLUDED."userId"),
        "role" = COALESCE("PageView"."role", EXCLUDED."role")
      WHERE "PageView"."sessionId" = EXCLUDED."sessionId"
    `;
    kept += Number(done);
  }
  return kept;
}

/** The heatmap points of a batch: at most MAX_CLICKS_PER_BATCH, nothing personal */
export function pageClickRows(raw: unknown[], now = new Date()): Prisma.PageClickCreateManyInput[] {
  const rows: Prisma.PageClickCreateManyInput[] = [];
  for (const item of raw.slice(0, MAX_CLICKS_PER_BATCH)) {
    const parsed = pageClickSchema.safeParse(item);
    if (!parsed.success) continue;
    const c = parsed.data;
    const path = cleanPath(c.path) ?? '/';
    rows.push({
      pageViewId: c.pv ?? null,
      path,
      route: classifyPath(path).route,
      device: deviceOfWidth(c.vw),
      viewport: Math.round(c.vw / 10) * 10,
      x: Math.round(c.x * 10) / 10,
      y: c.y,
      docHeight: c.docH ?? null,
      kind: c.k ?? 'click',
      element: cleanLabel(c.el, 160),
      label: cleanLabel(c.label),
      cta: cta(c.cta),
      createdAt: now,
    });
  }
  return rows;
}
