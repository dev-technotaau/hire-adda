import { z } from 'zod';
import type { AssistedHiringLevel } from '@prisma/client';
import { prisma } from '../config/prisma';

/**
 * Assisted hiring settings: SystemConfig "assisted_hiring.settings"
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The service-level targets the queue is measured against, what the sweep
 * does on its own (reminders, auto-close), and how CVs are delivered. One
 * JSON document merged over the defaults below and read through a 30-second
 * per-process cache, as the integrity and help desk settings are. An
 * invalid stored part falls back to its default.
 */

export const ASSISTED_HIRING_SETTINGS_KEY = 'assisted_hiring.settings';

/** One level's candidates: so many per vacancy of a role, never fewer than `min` for it */
const levelRuleSchema = z.object({
  perVacancy: z.number().int().min(1).max(10),
  min: z.number().int().min(1).max(20),
});

export const assistedHiringSettingsSchema = z.object({
  sla: z.object({
    /** A paid request should have a specialist within this many hours */
    claimWithinHours: z.number().int().min(1).max(72),
    /** The requirement call should be booked within this many hours of the purchase */
    callWithinHours: z.number().int().min(1).max(120),
    /** Warn the team when the validity ends within this many hours and nothing was delivered */
    dueSoonHours: z.number().int().min(1).max(96),
  }),
  automation: z.object({
    /** The sweep runs at all (alerts, reminders, auto-close) */
    enabled: z.boolean(),
    /** Remind the employer (and the specialist) this many hours before the call */
    callReminderHours: z.number().int().min(1).max(48),
    /** Nudge the employer to fill in the brief after this many hours */
    briefNudgeHours: z.number().int().min(1).max(168),
    /**
     * A delivered request closes at the later of its validity end and this
     * many days after the latest delivery (0: at the validity end)
     */
    autoCompleteAfterDays: z.number().int().min(0).max(30),
  }),
  delivery: z.object({
    /**
     * Most profiles a request from before roles (27 Nov 2026) may hold: its one
     * role promised 5. A role now holds up to twice the profiles it promised
     */
    maxProfiles: z.number().int().min(1).max(20),
    /**
     * The profiles an offer suggests for a role, by its level
     * (assisted-hiring-roles.ts suggestedProfiles; 30 Nov 2026: one rule for
     * every level before)
     */
    byLevel: z.object({
      ENTRY: levelRuleSchema,
      MID: levelRuleSchema,
      SENIOR: levelRuleSchema,
      EXECUTIVE: levelRuleSchema,
      SPECIALIZED: levelRuleSchema,
    } satisfies Record<AssistedHiringLevel, typeof levelRuleSchema>),
    /** …for a role with no level, nor a CTC band that suggests one: per vacancy */
    profilesPerVacancy: z.number().int().min(1).max(10),
    /** …and never fewer than this */
    minProfilesPerRole: z.number().int().min(1).max(20),
    /** Never more than this for any role (staff may set any number on an offer, up to it) */
    maxProfilesPerRole: z.number().int().min(1).max(200),
    /** Stamp delivered CVs (PDF; Word is converted) with the Hire Adda mark and the company's name */
    watermarkCvs: z.boolean(),
    /** The employer may ask once, within the validity, for another batch */
    allowMoreRequest: z.boolean(),
  }),
  extension: z.object({
    /** Longest single extension of a request's validity */
    maxDays: z.number().int().min(1).max(60),
  }),
  defaults: z.object({
    /** Days a request runs: an offer's suggestion, and a request the team opens (27 Nov 2026: 5, was 7) */
    validityDays: z.number().int().min(1).max(60),
  }),
});

export type AssistedHiringSettings = z.infer<typeof assistedHiringSettingsSchema>;

export const DEFAULT_ASSISTED_HIRING_SETTINGS: AssistedHiringSettings = {
  sla: { claimWithinHours: 4, callWithinHours: 24, dueSoonHours: 24 },
  automation: {
    enabled: true,
    callReminderHours: 2,
    briefNudgeHours: 24,
    autoCompleteAfterDays: 3,
  },
  delivery: {
    maxProfiles: 10,
    // Fewer for the levels with fewer people to choose from, but always
    // enough for a real choice if one drops out (the owner, 30 Nov 2026)
    byLevel: {
      ENTRY: { perVacancy: 3, min: 5 },
      MID: { perVacancy: 3, min: 5 },
      SENIOR: { perVacancy: 2, min: 3 },
      EXECUTIVE: { perVacancy: 2, min: 3 },
      SPECIALIZED: { perVacancy: 2, min: 3 },
    },
    profilesPerVacancy: 3,
    minProfilesPerRole: 5,
    maxProfilesPerRole: 60,
    watermarkCvs: true,
    allowMoreRequest: true,
  },
  extension: { maxDays: 14 },
  defaults: { validityDays: 5 },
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
export function parseAssistedHiringSettings(stored: unknown): AssistedHiringSettings {
  const merged = merge(DEFAULT_ASSISTED_HIRING_SETTINGS, stored);
  const parsed = assistedHiringSettingsSchema.safeParse(merged);
  if (parsed.success) return parsed.data;
  const out: Record<string, unknown> = { ...DEFAULT_ASSISTED_HIRING_SETTINGS };
  for (const key of Object.keys(DEFAULT_ASSISTED_HIRING_SETTINGS) as Array<
    keyof AssistedHiringSettings
  >) {
    const value = (merged as Record<string, unknown>)[key];
    if (assistedHiringSettingsSchema.shape[key].safeParse(value).success) out[key] = value;
  }
  return out as AssistedHiringSettings;
}

const CACHE_TTL_MS = 30_000;
let cached: { at: number; value: AssistedHiringSettings } | null = null;

export async function getAssistedHiringSettings(
  opts: { fresh?: boolean } = {}
): Promise<AssistedHiringSettings> {
  if (!opts.fresh && cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;
  const row = await prisma.systemConfig.findUnique({
    where: { key: ASSISTED_HIRING_SETTINGS_KEY },
  });
  const value = parseAssistedHiringSettings(row?.value);
  cached = { at: Date.now(), value };
  return value;
}

/** Merge `patch` into the stored settings and save. Throws a ZodError on invalid input. */
export async function updateAssistedHiringSettings(
  patch: Record<string, unknown>,
  actorId: string | null
): Promise<AssistedHiringSettings> {
  const current = await getAssistedHiringSettings({ fresh: true });
  const next = assistedHiringSettingsSchema.parse(merge(current, patch));
  await prisma.systemConfig.upsert({
    where: { key: ASSISTED_HIRING_SETTINGS_KEY },
    create: {
      key: ASSISTED_HIRING_SETTINGS_KEY,
      value: next as unknown as object,
      updatedBy: actorId,
    },
    update: { value: next as unknown as object, updatedBy: actorId },
  });
  cached = { at: Date.now(), value: next };
  return next;
}
