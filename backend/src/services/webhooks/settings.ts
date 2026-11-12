import { z } from 'zod';
import { prisma } from '../../config/prisma';

/**
 * Webhook and API key limits: SystemConfig "webhooks.settings" (11 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * What every company's webhooks and API keys work within, edited on Super
 * Admin → Webhooks. The point is twofold: one slow or broken receiver can't
 * hold up everyone else's deliveries, and no account can turn our servers
 * into a sender of floods of requests to someone else's site (the VPS host
 * suspends the server for that). One JSON document over the defaults, read
 * through a 30-second per-process cache; a part that doesn't validate keeps
 * its default.
 */

export const WEBHOOK_SETTINGS_KEY = 'webhooks.settings';

export const webhookSettingsSchema = z.object({
  limits: z.object({
    /** URLs a company may have */
    maxEndpointsPerCompany: z.number().int().min(1).max(50),
    /** Delivery attempts to one URL a minute; more wait for the next minute */
    perEndpointPerMinute: z.number().int().min(1).max(600),
    /** Delivery attempts for one company a minute, over all its URLs */
    perCompanyPerMinute: z.number().int().min(1).max(2000),
    /** Delivery attempts a minute over every company: the ceiling on what we send */
    globalPerMinute: z.number().int().min(10).max(20000),
    /** Test messages a company may send an hour */
    testsPerHour: z.number().int().min(1).max(200),
    /** Deliveries a company may send again by hand an hour */
    resendsPerHour: z.number().int().min(1).max(500),
  }),
  delivery: z.object({
    /** Attempts before a delivery fails for good (about a day with the schedule) */
    maxAttempts: z.number().int().min(1).max(12),
    /** A URL switches itself off after this many failed attempts in a row */
    autoDisableAfterFailures: z.number().int().min(5).max(500),
    /** Seconds a receiver has to answer */
    timeoutSeconds: z.number().int().min(3).max(30),
  }),
  retention: z.object({
    /** Delivery records (and what was sent) are deleted after this many days */
    deliveryDays: z.number().int().min(1).max(90),
  }),
  apiKeys: z.object({
    /** Active keys a company may have */
    maxPerCompany: z.number().int().min(1).max(50),
    /** Requests one key may make a minute */
    requestsPerMinute: z.number().int().min(10).max(6000),
  }),
});

export type WebhookSettings = z.infer<typeof webhookSettingsSchema>;

export const DEFAULT_WEBHOOK_SETTINGS: WebhookSettings = {
  limits: {
    maxEndpointsPerCompany: 5,
    perEndpointPerMinute: 60,
    perCompanyPerMinute: 120,
    globalPerMinute: 1200,
    testsPerHour: 10,
    resendsPerHour: 30,
  },
  delivery: { maxAttempts: 8, autoDisableAfterFailures: 25, timeoutSeconds: 10 },
  retention: { deliveryDays: 30 },
  apiKeys: { maxPerCompany: 5, requestsPerMinute: 60 },
};

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function merge<T>(base: T, patch: unknown): T {
  if (!isPlainObject(base) || !isPlainObject(patch)) return (patch ?? base) as T;
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined || !(key in out)) continue;
    out[key] = isPlainObject(value) && isPlainObject(out[key]) ? merge(out[key], value) : value;
  }
  return out as T;
}

/** Stored settings over the defaults; any part that doesn't validate keeps its default. */
export function parseWebhookSettings(stored: unknown): WebhookSettings {
  const merged = merge(DEFAULT_WEBHOOK_SETTINGS, stored);
  const parsed = webhookSettingsSchema.safeParse(merged);
  if (parsed.success) return parsed.data;
  const out: Record<string, unknown> = { ...DEFAULT_WEBHOOK_SETTINGS };
  for (const key of Object.keys(DEFAULT_WEBHOOK_SETTINGS) as Array<keyof WebhookSettings>) {
    const value = (merged as Record<string, unknown>)[key];
    if (webhookSettingsSchema.shape[key].safeParse(value).success) out[key] = value;
  }
  return out as WebhookSettings;
}

const CACHE_TTL_MS = 30_000;
let cached: { at: number; value: WebhookSettings } | null = null;

export async function getWebhookSettings(opts: { fresh?: boolean } = {}): Promise<WebhookSettings> {
  if (!opts.fresh && cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;
  const row = await prisma.systemConfig
    .findUnique({ where: { key: WEBHOOK_SETTINGS_KEY } })
    .catch(() => null);
  const value = parseWebhookSettings(row?.value);
  cached = { at: Date.now(), value };
  return value;
}

/** Merge `patch` into the stored settings and save. Throws a ZodError on invalid input. */
export async function updateWebhookSettings(
  patch: Record<string, unknown>,
  actorId: string | null
): Promise<WebhookSettings> {
  const current = await getWebhookSettings({ fresh: true });
  const next = webhookSettingsSchema.parse(merge(current, patch));
  await prisma.systemConfig.upsert({
    where: { key: WEBHOOK_SETTINGS_KEY },
    create: { key: WEBHOOK_SETTINGS_KEY, value: next as unknown as object, updatedBy: actorId },
    update: { value: next as unknown as object, updatedBy: actorId },
  });
  cached = { at: Date.now(), value: next };
  return next;
}

/**
 * When the next attempt is due after `attempt` failed ones: 1, 5 and 30
 * minutes, then 2, 4, 6 and 11 hours (8 attempts over about 24 hours), 12
 * hours past that, with up to 10% added so retries to many URLs don't land
 * in the same second.
 */
export const RETRY_SCHEDULE_MINUTES = [1, 5, 30, 120, 240, 360, 660, 720, 720, 720, 720];

export function nextAttemptDelayMs(failedAttempts: number): number {
  const minutes =
    RETRY_SCHEDULE_MINUTES[Math.min(failedAttempts - 1, RETRY_SCHEDULE_MINUTES.length - 1)] ?? 1;
  const base = minutes * 60_000;
  return base + Math.floor(Math.random() * base * 0.1);
}
