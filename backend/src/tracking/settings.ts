/**
 * Tag and conversion settings (12 Nov 2026), kept by staff at
 * /super-admin/conversions → Tags & settings (permission `platform.tracking`).
 *
 * The tag ids that load a script (GA4, GTM, the Meta pixel, Clarity and the
 * other pixels) are the frontend's NEXT_PUBLIC_* build values. What lives
 * here is what changes without a deploy: the Google Ads account and its
 * conversion labels, LinkedIn's conversion ids and X's event ids for each
 * conversion, Meta's Conversions API, the GA4 server events, a switch per
 * tag, and how long first-party events are kept.
 *
 * Browsers read the public part (GET /public/tracking-config); the Meta
 * access token is stored encrypted in a row of its own and never leaves the
 * API.
 */
import { z } from 'zod';
import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import { env } from '../config/env';
import logger from '../config/logger';
import { decryptField, encryptField, isEncryptionEnabled } from '../utils/encryption';
import { CONVERSIONS, TRACKING_EVENTS } from './catalog';

const SETTINGS_KEY = 'settings';
const META_TOKEN_KEY = 'meta_capi_token';
const CACHE_KEY = 'tracking:settings:v1';
const CACHE_TTL_S = 300;
/** In this process, so a burst of beacons doesn't ask Redis each time */
const MEMORY_TTL_MS = 30_000;

/** Every tag a browser may load; a switched-off one never loads */
export const TAG_KEYS = [
  'ga4',
  'gtm',
  'google_ads',
  'clarity',
  'contentsquare',
  'posthog',
  'adobe',
  'cloudflare',
  'meta',
  'linkedin',
  'pinterest',
  'reddit',
  'x',
  'tiktok',
  'quora',
  'bing',
  'snap',
] as const;
export type TagKey = (typeof TAG_KEYS)[number];

const conversionName = z
  .string()
  .regex(/^[a-z][a-z0-9_]{1,47}$/)
  .refine((n) => Boolean(TRACKING_EVENTS[n]), 'Not an event in the tracking plan');

/** Conversion → the ad platform's id for it; empty values are dropped */
const conversionMap = (value: RegExp, message: string) =>
  z.preprocess(
    (v) =>
      v && typeof v === 'object'
        ? Object.fromEntries(
            Object.entries(v as Record<string, unknown>).filter(
              ([, id]) => typeof id === 'string' && id.trim() !== ''
            )
          )
        : v,
    z.record(conversionName, z.string().trim().regex(value, message))
  );

export const trackingSettingsSchema = z.object({
  googleAds: z
    .object({
      /** AW-123456789 */
      conversionId: z
        .string()
        .trim()
        .regex(/^(AW-\d{6,14})?$/, 'A Google Ads id looks like AW-123456789')
        .default(''),
      /** Conversion → its label (send_to = `${conversionId}/${label}`) */
      labels: conversionMap(
        /^[A-Za-z0-9_-]{4,64}$/,
        'A conversion label is letters, digits, - and _'
      ).default({}),
      /** Send the person's email (hashed by Google's tag) with each conversion */
      enhancedConversions: z.boolean().default(false),
      /**
       * Calls to the number shown on the site, counted by Google forwarding
       * numbers (Google Ads → Conversions → Phone calls → Calls to a phone
       * number on your website): that conversion's label, and the number
       * exactly as the site shows it.
       */
      callConversion: z
        .object({
          label: z
            .string()
            .trim()
            .regex(/^([A-Za-z0-9_-]{4,64})?$/, 'A conversion label is letters, digits, - and _')
            .default(''),
          phoneNumber: z
            .string()
            .trim()
            .regex(/^([+\d][\d\s().-]{6,24})?$/, 'A phone number as the site shows it')
            .default(''),
        })
        .default({ label: '', phoneNumber: '' }),
    })
    .default({
      conversionId: '',
      labels: {},
      enhancedConversions: false,
      callConversion: { label: '', phoneNumber: '' },
    }),
  linkedin: z
    .object({
      /** Conversion → LinkedIn's numeric conversion id */
      conversions: conversionMap(/^\d{4,15}$/, 'A LinkedIn conversion id is a number').default({}),
    })
    .default({ conversions: {} }),
  x: z
    .object({
      /** Conversion → X's event id (tw-xxxxx-yyyyy) */
      events: conversionMap(
        /^tw-[a-z0-9]{4,10}-[a-z0-9]{4,10}$/,
        'An X event id looks like tw-abcde-fghij'
      ).default({}),
    })
    .default({ events: {} }),
  meta: z
    .object({
      /** Send conversions the API records to Meta's Conversions API too */
      capiEnabled: z.boolean().default(false),
      /** The dataset (pixel) the Conversions API writes to */
      pixelId: z
        .string()
        .trim()
        .regex(/^(\d{5,20})?$/, 'A Meta pixel id is a number')
        .default(''),
      /** Events Manager → Test events: while set, events show there only */
      testEventCode: z
        .string()
        .trim()
        .regex(/^([A-Z0-9]{3,20})?$/, 'A test event code is letters and digits')
        .default(''),
    })
    .default({ capiEnabled: false, pixelId: '', testEventCode: '' }),
  ga4: z
    .object({
      /**
       * Conversions the API records go to GA4 from the API (Measurement
       * Protocol) and the browser leaves them out of GA4, so each is counted
       * once, even with an ad blocker or a closed tab.
       */
      serverEvents: z.boolean().default(true),
    })
    .default({ serverEvents: true }),
  /**
   * The value (₹) each conversion is worth, for the ad platforms' value-based
   * bidding and GA4; a purchase always sends what was paid. Never counted as
   * money in Hire Adda's own reports.
   */
  conversionValues: z
    .preprocess(
      (v) =>
        v && typeof v === 'object'
          ? Object.fromEntries(
              Object.entries(v as Record<string, unknown>).filter(
                ([, n]) => typeof n === 'number' && n > 0
              )
            )
          : v,
      z.record(conversionName, z.number().min(0).max(10_000_000))
    )
    .default({}),
  /** Tags switched off: they don't load and get no events */
  disabledTags: z.array(z.enum(TAG_KEYS)).max(TAG_KEYS.length).default([]),
  /** Hire Adda's own record of funnels, forms and conversions */
  firstParty: z.boolean().default(true),
  /** Days first-party events are kept */
  retentionDays: z.number().int().min(30).max(730).default(180),
});
export type TrackingSettings = z.infer<typeof trackingSettingsSchema>;

/** What PUT /super-admin/conversions/settings takes: the settings, and the token when it changes */
export const trackingSettingsUpdateSchema = z.object({
  settings: trackingSettingsSchema,
  /** A new Conversions API access token; '' removes it; absent keeps it */
  metaAccessToken: z.string().trim().max(512).optional(),
});

export const DEFAULT_TRACKING_SETTINGS: TrackingSettings = trackingSettingsSchema.parse({});

let memory: { at: number; value: TrackingSettings } | null = null;

function normalise(raw: unknown): TrackingSettings {
  const parsed = trackingSettingsSchema.safeParse(raw ?? {});
  if (parsed.success) return parsed.data;
  logger.warn(
    `Tracking settings: the stored value doesn't parse, using the defaults (${parsed.error.message})`
  );
  return DEFAULT_TRACKING_SETTINGS;
}

/** The settings now: this process's copy, else Redis, else the database. Never throws. */
export async function readTrackingSettings(): Promise<TrackingSettings> {
  if (memory && Date.now() - memory.at < MEMORY_TTL_MS) return memory.value;
  let value: TrackingSettings | null = null;
  try {
    const cached = await redis.get(CACHE_KEY);
    if (cached) value = normalise(JSON.parse(cached));
  } catch {
    // Redis down: read the database
  }
  if (!value) {
    try {
      const row = await prisma.trackingSetting.findUnique({ where: { key: SETTINGS_KEY } });
      value = normalise(row?.value);
      redis.set(CACHE_KEY, JSON.stringify(value), 'EX', CACHE_TTL_S).catch(() => undefined);
    } catch (error) {
      logger.warn(`Tracking settings not read: ${(error as Error).message}`);
      value = memory?.value ?? DEFAULT_TRACKING_SETTINGS;
    }
  }
  memory = { at: Date.now(), value };
  return value;
}

async function forget(): Promise<void> {
  memory = null;
  await redis.del(CACHE_KEY).catch(() => undefined);
}

/** The Conversions API access token, decrypted; null when none is kept */
export async function readMetaAccessToken(): Promise<string | null> {
  try {
    const row = await prisma.trackingSetting.findUnique({ where: { key: META_TOKEN_KEY } });
    const stored = (row?.value as { token?: unknown } | null)?.token;
    if (typeof stored !== 'string' || !stored) return null;
    return decryptField(stored);
  } catch (error) {
    logger.warn(`Meta access token not read: ${(error as Error).message}`);
    return null;
  }
}

/** Whether the API can send GA4 events (the Measurement Protocol keys are set) */
export function ga4ServerConfigured(): boolean {
  return Boolean(env.GA_MEASUREMENT_ID && env.GA_API_SECRET);
}

// ═══════════════════════════════════════════════════════════════════════
// What browsers read
// ═══════════════════════════════════════════════════════════════════════

export interface PublicTrackingConfig {
  firstParty: boolean;
  disabledTags: TagKey[];
  /** The API sends these conversions to GA4: the browser leaves them out of GA4 */
  ga4ServerEvents: boolean;
  /** The API sends these conversions to Meta: the browser's copy carries the same event id */
  metaServerEvents: boolean;
  /** The conversions the API records (the browser's copy is a WEB row) */
  serverConversions: string[];
  googleAds: {
    id: string;
    labels: Record<string, string>;
    enhanced: boolean;
    /** Website call conversions: Google swaps this number for a forwarding one */
    call: { label: string; phoneNumber: string } | null;
  } | null;
  linkedin: Record<string, string>;
  x: Record<string, string>;
  /** Each conversion's value (₹) for the ad platforms and GA4 */
  values: Record<string, number>;
}

export async function publicTrackingConfig(): Promise<PublicTrackingConfig> {
  const s = await readTrackingSettings();
  const metaServer =
    s.meta.capiEnabled && Boolean(s.meta.pixelId) && !s.disabledTags.includes('meta');
  return {
    firstParty: s.firstParty,
    disabledTags: s.disabledTags,
    ga4ServerEvents: s.ga4.serverEvents && ga4ServerConfigured(),
    metaServerEvents: metaServer,
    serverConversions: CONVERSIONS.filter((c) => c.source === 'SERVER').map((c) => c.name),
    googleAds:
      s.googleAds.conversionId && !s.disabledTags.includes('google_ads')
        ? {
            id: s.googleAds.conversionId,
            labels: s.googleAds.labels,
            enhanced: s.googleAds.enhancedConversions,
            call:
              s.googleAds.callConversion.label && s.googleAds.callConversion.phoneNumber
                ? s.googleAds.callConversion
                : null,
          }
        : null,
    linkedin: s.disabledTags.includes('linkedin') ? {} : s.linkedin.conversions,
    x: s.disabledTags.includes('x') ? {} : s.x.events,
    values: s.conversionValues,
  };
}

// ═══════════════════════════════════════════════════════════════════════
// Staff reads and changes
// ═══════════════════════════════════════════════════════════════════════

export interface TrackingSettingsView {
  settings: TrackingSettings;
  meta: { accessTokenSet: boolean; encrypted: boolean };
  server: {
    ga4Configured: boolean;
    /** The GA4 property the API sends to (an id, not a secret) */
    ga4MeasurementId: string | null;
  };
  updatedAt: string | null;
  updatedBy: string | null;
}

export async function trackingSettingsView(): Promise<TrackingSettingsView> {
  const [row, tokenRow] = await Promise.all([
    prisma.trackingSetting.findUnique({ where: { key: SETTINGS_KEY } }),
    prisma.trackingSetting.findUnique({ where: { key: META_TOKEN_KEY }, select: { key: true } }),
  ]);
  return {
    settings: normalise(row?.value),
    meta: { accessTokenSet: Boolean(tokenRow), encrypted: isEncryptionEnabled() },
    server: {
      ga4Configured: ga4ServerConfigured(),
      ga4MeasurementId: env.GA_MEASUREMENT_ID || null,
    },
    updatedAt: row?.updatedAt.toISOString() ?? null,
    updatedBy: row?.updatedBy ?? null,
  };
}

/** Save the settings (and the token, when sent); returns what changed, for the audit trail */
export async function updateTrackingSettings(
  input: z.infer<typeof trackingSettingsUpdateSchema>,
  staffId: string
): Promise<{ changed: string[] }> {
  const before = await prisma.trackingSetting.findUnique({ where: { key: SETTINGS_KEY } });
  const previous = normalise(before?.value);
  const next = input.settings;
  const changed: string[] = (Object.keys(next) as (keyof TrackingSettings)[]).filter(
    (k) => JSON.stringify(previous[k]) !== JSON.stringify(next[k])
  );

  await prisma.$transaction(async (tx) => {
    await tx.trackingSetting.upsert({
      where: { key: SETTINGS_KEY },
      create: { key: SETTINGS_KEY, value: next, updatedBy: staffId },
      update: { value: next, updatedBy: staffId },
    });
    if (input.metaAccessToken !== undefined) {
      if (input.metaAccessToken === '') {
        await tx.trackingSetting.deleteMany({ where: { key: META_TOKEN_KEY } });
      } else {
        const value = { token: encryptField(input.metaAccessToken) };
        await tx.trackingSetting.upsert({
          where: { key: META_TOKEN_KEY },
          create: { key: META_TOKEN_KEY, value, updatedBy: staffId },
          update: { value, updatedBy: staffId },
        });
      }
    }
  });
  if (input.metaAccessToken !== undefined) {
    changed.push(input.metaAccessToken === '' ? 'metaAccessToken (removed)' : 'metaAccessToken');
  }
  await forget();
  return { changed };
}
