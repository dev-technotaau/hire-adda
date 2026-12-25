/**
 * Recording tracking events (conversion tracking, 12 Nov 2026).
 *
 * - From browsers: POST /public/track (through the BFF's /api/track), a batch
 *   of funnel steps, form events, clicks and conversions. Robots aren't
 *   counted; a visitor who declined analytics (or sends Do Not Track) is
 *   counted without any id that outlives the page; nothing that looks like an
 *   email or a phone number is kept.
 * - From the API itself: `trackServerEvent`, where a conversion is certain (a
 *   sign-up, a payment, a job posted). It keeps a SERVER row with the visit's
 *   attribution (tracking/context.ts), sends the event to GA4 (Measurement
 *   Protocol, as before) and, when switched on, to Meta's Conversions API.
 *   A dedupe key makes a conversion count once however often it's reported.
 *
 * Read at /super-admin/conversions (tracking/reports.ts). Kept for the
 * retention the settings give (180 days unless changed), purged daily
 * (jobs/search-history.worker.ts).
 */
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { clearOldJobPageViews } from '../analytics/job-visits';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { currentRequest } from '../audit/context';
import { getClientId, trackEvent } from '../services/analytics.service';
import { TRACKING_EVENTS, trackingCategoryOf } from './catalog';
import {
  BOT_AGENT,
  cleanClickType,
  cleanPath,
  cleanText,
  deviceOf,
  recallUserContext,
  referrerHost,
  rememberUserContext,
  requestTrackingContext,
  type TrackingContext,
  type TrackingLevel,
} from './context';
import { queueMetaConversion } from './meta-capi';
import type { GeoPlace } from './visits/classify';
import { purgeOldVisitData } from './visits/retention';
import {
  MAX_CLICKS_PER_BATCH,
  pageClickRows,
  pageViewRow,
  pageViewSchema,
  recordPageViews,
} from './visits/ingest';
import { readTrackingSettings } from './settings';

const DAY_MS = 24 * 60 * 60 * 1000;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PROP_KEY = /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/;
const LABEL = /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,63}$/;
const EMAILISH = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const PHONEISH = /^\+?[\d\s().-]{8,20}$/;
/** Keys that would carry personal data: never kept, whatever their value */
const PII_KEY =
  /e-?mail|phone|mobile|whatsapp|passw|otp|token|secret|card|cvv|aadha|pan_?(no|number)|ssn|iban|account_?n|first_?name|last_?name|full_?name|^name$|address|dob|birth|salary/i;
const MAX_PROPS = 20;
/**
 * The most items a list keeps. A visit's tag check (`tag_check` tags) can
 * name every tag there is: 17 in settings TAG_KEYS (12 Nov 2026; it was 10,
 * which dropped the last tags once more than 10 loaded).
 */
const MAX_LIST = 20;
/** Hosts that are this site: a referrer from them is not a source */
const OWN_HOSTS = ['hireadda.in', 'localhost'];

// ═══════════════════════════════════════════════════════════════════════
// Shapes
// ═══════════════════════════════════════════════════════════════════════

const label = (max: number) => z.string().max(max).regex(LABEL);

/** One event from the browser */
export const webEventSchema = z.object({
  name: z.string().regex(/^[a-z][a-z0-9_]{1,47}$/),
  /** The browser's id for this event: a retried send is kept once */
  id: z.string().regex(UUID_V4).optional(),
  /** The funnel or form it belongs to, or what it is about (a lead's kind) */
  subject: label(64).optional(),
  step: label(48).optional(),
  stepIndex: z.number().int().min(0).max(100).optional(),
  path: z.string().max(500).optional(),
  value: z.number().min(0).max(100_000_000).optional(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .optional(),
  props: z.record(z.string(), z.unknown()).optional(),
});
export type WebEventInput = z.infer<typeof webEventSchema>;

/** Who and where, as the page knows it (in memory without consent; tracking/context.ts otherwise) */
export const webContextSchema = z.object({
  vid: z.string().regex(UUID_V4).optional(),
  sid: z.string().regex(UUID_V4).optional(),
  level: z.enum(['FULL', 'BASIC', 'ANONYMOUS']).optional(),
  ref: z.string().max(500).optional(),
  lp: z.string().max(500).optional(),
  utm: z
    .object({
      source: z.string().max(200).optional(),
      medium: z.string().max(200).optional(),
      campaign: z.string().max(200).optional(),
      term: z.string().max(200).optional(),
      content: z.string().max(200).optional(),
    })
    .optional(),
  click: z.string().max(20).optional(),
});

export const trackBatchSchema = z
  .object({
    ctx: webContextSchema.optional(),
    events: z.array(z.unknown()).max(30).default([]),
    /** Page views shown or left (visitor analytics: tracking/visits) */
    views: z.array(z.unknown()).max(10).optional(),
    /** Clicks for the heatmaps */
    clicks: z.array(z.unknown()).max(MAX_CLICKS_PER_BATCH).optional(),
  })
  .refine(
    (b) => b.events.length + (b.views?.length ?? 0) + (b.clicks?.length ?? 0) > 0,
    'An empty batch'
  );

// ═══════════════════════════════════════════════════════════════════════
// Cleaning
// ═══════════════════════════════════════════════════════════════════════

function cleanValue(v: unknown): string | number | boolean | string[] | undefined {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'string') {
    const s = v.trim();
    if (!s || EMAILISH.test(s) || PHONEISH.test(s)) return undefined;
    return s.slice(0, 200);
  }
  if (Array.isArray(v)) {
    const items = v
      .filter((x): x is string => typeof x === 'string')
      .map((x) => x.trim())
      .filter((x) => x && !EMAILISH.test(x) && !PHONEISH.test(x))
      .slice(0, MAX_LIST)
      .map((x) => x.slice(0, 60));
    return items.length ? items : undefined;
  }
  return undefined;
}

/** Plain values under plain keys, nothing that could be personal data, at most 20 */
export function cleanProps(
  props: Record<string, unknown> | undefined | null
): Prisma.InputJsonObject | undefined {
  if (!props || typeof props !== 'object') return undefined;
  const out: Record<string, string | number | boolean | string[]> = {};
  for (const [key, raw] of Object.entries(props)) {
    if (Object.keys(out).length >= MAX_PROPS) break;
    if (!PROP_KEY.test(key) || PII_KEY.test(key)) continue;
    const value = cleanValue(raw);
    if (value !== undefined) out[key] = value;
  }
  return Object.keys(out).length ? out : undefined;
}

function contextFromBody(
  body: z.infer<typeof webContextSchema> | undefined
): Omit<TrackingContext, 'path' | 'gaClientId' | 'gaSessionId' | 'fbp' | 'fbc' | 'marketing'> {
  const level: TrackingLevel = body?.level ?? 'BASIC';
  return {
    level,
    visitorId: level === 'FULL' ? (body?.vid ?? null) : null,
    // Without consent the page's id lives only as long as the page: steps join up, visits don't
    sessionId: body?.sid ?? null,
    utmSource: cleanText(body?.utm?.source),
    utmMedium: cleanText(body?.utm?.medium),
    utmCampaign: cleanText(body?.utm?.campaign, 150),
    utmTerm: cleanText(body?.utm?.term),
    utmContent: cleanText(body?.utm?.content),
    clickIdType: cleanClickType(body?.click),
    landingPath: cleanPath(body?.lp),
    referrer: referrerHost(body?.ref, OWN_HOSTS),
  };
}

// ═══════════════════════════════════════════════════════════════════════
// From browsers
// ═══════════════════════════════════════════════════════════════════════

export interface WebSender {
  userId: string | null;
  role: string | null;
  userAgent: string | null;
  /** The `x-ha-trk` context of the request, when the browser has one */
  header: TrackingContext | null;
  /** Where the request came from (Cloudflare's headers: tracking/visits/classify.ts geoOf) */
  geo?: GeoPlace;
}

/** Store a page's batch. Returns how many events were kept. */
export async function recordWebEvents(
  batch: z.infer<typeof trackBatchSchema>,
  sender: WebSender
): Promise<number> {
  if (!sender.userAgent || BOT_AGENT.test(sender.userAgent)) return 0;
  const settings = await readTrackingSettings();
  if (!settings.firstParty) return 0;

  const ctx = contextFromBody(batch.ctx);
  const identified = ctx.level !== 'ANONYMOUS';
  const userId = identified ? sender.userId : null;
  const device = deviceOf(sender.userAgent);
  if (sender.userId && sender.header) rememberUserContext(sender.userId, sender.header);

  const rows: Prisma.TrackingEventCreateManyInput[] = [];
  for (const raw of batch.events) {
    const parsed = webEventSchema.safeParse(raw);
    if (!parsed.success) continue;
    const e = parsed.data;
    const def = TRACKING_EVENTS[e.name];
    if (!def || def.web === false) continue;
    rows.push({
      name: e.name,
      category: trackingCategoryOf(e.name),
      subject: e.subject ?? null,
      step: e.step ?? null,
      stepIndex: e.stepIndex ?? null,
      visitorId: ctx.visitorId,
      sessionId: ctx.sessionId,
      userId,
      role: userId ? sender.role : null,
      source: 'WEB',
      dedupeKey: e.id ? `w:${e.id}` : null,
      path: cleanPath(e.path),
      referrer: ctx.referrer,
      utmSource: ctx.utmSource,
      utmMedium: ctx.utmMedium,
      utmCampaign: ctx.utmCampaign,
      utmTerm: ctx.utmTerm,
      utmContent: ctx.utmContent,
      clickIdType: ctx.clickIdType,
      landingPath: ctx.landingPath,
      device,
      value: e.value ?? null,
      currency: e.value != null ? (e.currency ?? 'INR') : null,
      props: cleanProps(e.props) ?? Prisma.JsonNull,
    });
  }
  let kept = 0;
  if (rows.length > 0) {
    const { count } = await prisma.trackingEvent.createMany({ data: rows, skipDuplicates: true });
    kept += count;
  }
  kept += await recordViewsAndClicks(batch, sender, ctx, userId, device);
  return kept;
}

/**
 * The batch's page views and heatmap clicks (visitor analytics,
 * tracking/visits): under the same consent as its events, never failing them.
 */
async function recordViewsAndClicks(
  batch: z.infer<typeof trackBatchSchema>,
  sender: WebSender,
  ctx: ReturnType<typeof contextFromBody>,
  userId: string | null,
  device: string | null
): Promise<number> {
  let kept = 0;
  try {
    const now = new Date();
    const views = (batch.views ?? [])
      .map((raw) => pageViewSchema.safeParse(raw))
      .filter((p) => p.success)
      .map((p) =>
        pageViewRow(
          p.data,
          {
            ctx,
            userId,
            role: sender.role,
            userAgent: sender.userAgent,
            device,
            geo: sender.geo ?? { country: null, region: null, city: null, lat: null, lon: null },
          },
          now
        )
      );
    if (views.length > 0) kept += await recordPageViews(views);
    const clicks = pageClickRows(batch.clicks ?? [], now);
    if (clicks.length > 0) {
      const { count } = await prisma.pageClick.createMany({ data: clicks });
      kept += count;
    }
  } catch (error) {
    logger.warn(`Page views not kept: ${(error as Error).message}`);
  }
  return kept;
}

// ═══════════════════════════════════════════════════════════════════════
// From the API
// ═══════════════════════════════════════════════════════════════════════

export interface ServerEventOptions {
  /** The person's role, when the request doesn't say (a sign-up) */
  role?: string | null;
  /** What it is about: a lead's kind, a plan's code */
  subject?: string | null;
  value?: number | null;
  currency?: string | null;
  /**
   * Counts the conversion once: a second call with the same key is ignored
   * (and sent nowhere). `<event>:<record id>`; the browser makes the same key
   * for the ad platforms' event ids.
   */
  dedupeKey?: string | null;
  /** More detail for the first-party record (never personal data) */
  props?: Record<string, unknown>;
  /** What was bought (a purchase): GA4's ecommerce items and Meta's contents */
  items?: ServerItem[];
}

export interface ServerItem {
  id: string;
  name: string;
  /** One unit's price, in rupees */
  price: number;
  quantity: number;
}

type Ga4Params = Record<string, string | number | boolean>;
type Ga4Payload = Record<
  string,
  string | number | boolean | Array<Record<string, string | number>>
>;

const STAFF_ROLES = new Set(['ADMIN', 'SUPER_ADMIN']);

/**
 * Record an event the API is sure of. Never throws, and never holds up the
 * request: call it with `void`. Takes the request's tracking context as it
 * is called, so it may run after the response.
 */
export async function trackServerEvent(
  userId: string | null | undefined,
  event: { name: string; params?: Ga4Params },
  opts: ServerEventOptions = {}
): Promise<void> {
  // Read the request now: after an await the context may be gone
  const req = currentRequest();
  const signedIn = (req as { user?: { id?: string; role?: string } } | undefined)?.user;
  const signedInRole = signedIn?.role ?? null;
  // Staff acting in the consoles (posting a job for a company, editing a
  // profile), or a staff account's own event (signing in at /portal): kept,
  // marked, never a conversion, and sent to no one
  const byStaff = STAFF_ROLES.has(signedInRole ?? '') || STAFF_ROLES.has(String(opts.role ?? ''));
  // The request is the person's own visit only when it is theirs (not staff's, not a provider's webhook)
  const ownVisit = !byStaff && (!signedIn?.id || !userId || signedIn.id === userId);
  const fromRequest = ownVisit ? requestTrackingContext(req) : null;
  const ip = fromRequest ? (req?.ip ?? null) : null;
  const userAgent = fromRequest ? (req?.get('user-agent') ?? null) : null;

  try {
    const settings = await readTrackingSettings();
    let ctx = fromRequest;
    if (userId && ctx) rememberUserContext(userId, ctx);
    if (!ctx && userId) ctx = await recallUserContext(userId);
    const declined = ctx?.level === 'ANONYMOUS';
    const full = ctx?.level === 'FULL';
    const dedupeKey = opts.dedupeKey ? opts.dedupeKey.slice(0, 190) : null;

    if (settings.firstParty) {
      try {
        await prisma.trackingEvent.create({
          data: {
            name: event.name,
            category: trackingCategoryOf(event.name),
            subject: opts.subject?.slice(0, 64) ?? null,
            visitorId: full ? (ctx?.visitorId ?? null) : null,
            sessionId: full ? (ctx?.sessionId ?? null) : null,
            userId: declined ? null : (userId ?? null),
            role: opts.role ?? signedInRole,
            source: 'SERVER',
            dedupeKey,
            path: ctx?.path ?? null,
            referrer: ctx?.referrer ?? null,
            utmSource: ctx?.utmSource ?? null,
            utmMedium: ctx?.utmMedium ?? null,
            utmCampaign: ctx?.utmCampaign ?? null,
            utmTerm: ctx?.utmTerm ?? null,
            utmContent: ctx?.utmContent ?? null,
            clickIdType: ctx?.clickIdType ?? null,
            landingPath: ctx?.landingPath ?? null,
            device: deviceOf(userAgent ?? (ownVisit ? req?.get('user-agent') : null)),
            value: opts.value ?? null,
            currency: opts.value != null ? (opts.currency ?? 'INR') : null,
            props:
              cleanProps({
                ...(event.params ?? {}),
                ...(opts.props ?? {}),
                ...(byStaff ? { byStaff: true } : {}),
              }) ?? Prisma.JsonNull,
          },
        });
      } catch (error) {
        // Already recorded: counted once, sent once
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return;
        logger.warn(`Tracking event ${event.name} not kept: ${(error as Error).message}`);
      }
    }

    // A person who declined analytics, or staff's own action, goes to no one else
    if (declined || byStaff) return;

    // The ad platforms and GA4 get the conversion's value: what was paid, else
    // the value staff gave this conversion (never kept as money here)
    const adValue = opts.value ?? settings.conversionValues[event.name] ?? null;

    // GA4 only with analytics consent: never for a visit that hasn't chosen
    // (13 Nov 2026: a signed-in person who hadn't chosen was sent under an id
    // made from their account)
    if (full && settings.ga4.serverEvents && !settings.disabledTags.includes('ga4')) {
      const clientId = ctx?.gaClientId ?? (userId ? getClientId(userId) : null);
      if (clientId) {
        const params: Ga4Payload = { ...(event.params ?? {}) };
        if (ctx?.gaSessionId) {
          params.session_id = ctx.gaSessionId;
          params.engagement_time_msec = 1;
        }
        if (adValue != null) {
          params.value = adValue;
          params.currency = opts.currency ?? 'INR';
        }
        if (dedupeKey && event.name === 'purchase') {
          params.transaction_id = dedupeKey.replace(/^purchase:/, '');
        }
        if (opts.items?.length) {
          params.items = opts.items.map((i) => ({
            item_id: i.id,
            item_name: i.name,
            price: i.price,
            quantity: i.quantity,
          }));
        }
        await trackEvent(clientId, { name: event.name, params });
      }
    }

    await queueMetaConversion({
      name: event.name,
      userId: userId ?? null,
      ctx,
      ip,
      userAgent,
      dedupeKey,
      value: adValue,
      currency: opts.currency ?? null,
      params: event.params,
      items: opts.items,
    });
  } catch (error) {
    logger.warn(`Tracking event ${event.name} failed: ${(error as Error).message}`);
  }
}

// ═══════════════════════════════════════════════════════════════════════
// Upkeep
// ═══════════════════════════════════════════════════════════════════════

const PURGE_BATCH = 5000;

/** Rows past the retention the settings give (the search-history sweep, every 30 minutes). */
export async function purgeOldTrackingEvents(now = new Date()): Promise<number> {
  const { retentionDays } = await readTrackingSettings();
  const cutoff = new Date(now.getTime() - retentionDays * DAY_MS);
  // First the job pages', whose visits are counted as they go: that needs the
  // rest of each visit. Should it fail, everything waits for the next sweep.
  let total = await clearOldJobPageViews(retentionDays, now);
  // In slices, so the sweep never holds a long lock on a large table
  for (let i = 0; i < 100; i++) {
    const deleted = await prisma.$executeRaw`
      DELETE FROM "TrackingEvent"
      WHERE "id" IN (
        SELECT "id" FROM "TrackingEvent" WHERE "createdAt" < ${cutoff} LIMIT ${PURGE_BATCH}
      )`;
    total += deleted;
    if (deleted < PURGE_BATCH) break;
  }
  // The visitor analytics' page views, heatmap clicks and old resolved alerts
  total += await purgeOldVisitData(retentionDays, now).catch((err: Error) => {
    logger.warn(`Visitor analytics not purged: ${err.message}`);
    return 0;
  });
  return total;
}
