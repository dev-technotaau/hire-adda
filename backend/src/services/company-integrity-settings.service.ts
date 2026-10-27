import { z } from 'zod';
import { prisma } from '../config/prisma';

/**
 * Company integrity settings: SystemConfig "company_integrity.settings"
 * ═══════════════════════════════════════════════════════════════════════
 *
 * How strictly registration and profile saves are checked against the
 * companies already on Hire Adda, who is told, and what the nightly sweep
 * does. One JSON document merged over the defaults below and read through a
 * 30-second per-process cache, as the help desk settings are. An invalid
 * stored part falls back to its default.
 */

export const INTEGRITY_SETTINGS_KEY = 'company_integrity.settings';

export const integritySettingsSchema = z.object({
  enforcement: z.object({
    /** Check registrations and company profile saves at all */
    enabled: z.boolean(),
    /**
     * A company named like a verified one (or a protected name) is held for
     * review once its owner confirms it is a different business: no job goes
     * live until a reviewer clears it or the company is verified.
     */
    holdOnVerifiedNameMatch: z.boolean(),
    /**
     * The same for an unclaimed page with a known website (made from a real
     * employer's public job listings): its name, or its website typed in,
     * holds the new company too, unless the account's email is on that
     * website's domain (then it's offered as theirs to claim or link).
     */
    holdOnUnclaimedNameMatch: z.boolean(),
    /** A verified company's website or email domain can't start a second company */
    blockVerifiedDomainReuse: z.boolean(),
    /** A verified company's PAN can't start a second company (one legal entity, one profile) */
    blockVerifiedPanReuse: z.boolean(),
  }),
  matching: z.object({
    /** Name similarity (0–1) from which a name counts as "similar" to a verified company's */
    similarNameThreshold: z.number().min(0.75).max(0.99),
  }),
  alerts: z.object({
    /** Tell a verified company's owner when someone registers under its name */
    notifyVerifiedOwners: z.boolean(),
    /** The owner says "that's not us": restrict the other company at once */
    restrictOnOwnerDenial: z.boolean(),
    /** Email reviewers about new cases from this severity up (in-app always) */
    emailReviewersFrom: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL', 'NONE']),
  }),
  claims: z.object({
    /** Refuse claims from throwaway inboxes (mailinator, yopmail, …) */
    blockDisposableEmail: z.boolean(),
  }),
  registry: z.object({
    /** Look a GSTIN up in the registry when a request or claim arrives (needs a provider) */
    autoCheck: z.boolean(),
  }),
  sweep: z.object({
    /** The nightly scan for duplicates that got past the checks */
    enabled: z.boolean(),
  }),
  joinRequests: z.object({
    /** Days a request to join a company's team stays open */
    expiryDays: z.number().int().min(3).max(90),
  }),
});

export type IntegritySettings = z.infer<typeof integritySettingsSchema>;

export const DEFAULT_INTEGRITY_SETTINGS: IntegritySettings = {
  enforcement: {
    enabled: true,
    holdOnVerifiedNameMatch: true,
    holdOnUnclaimedNameMatch: true,
    blockVerifiedDomainReuse: true,
    blockVerifiedPanReuse: true,
  },
  matching: { similarNameThreshold: 0.88 },
  alerts: { notifyVerifiedOwners: true, restrictOnOwnerDenial: true, emailReviewersFrom: 'HIGH' },
  claims: { blockDisposableEmail: true },
  registry: { autoCheck: true },
  sweep: { enabled: true },
  joinRequests: { expiryDays: 30 },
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
export function parseIntegritySettings(stored: unknown): IntegritySettings {
  const merged = merge(DEFAULT_INTEGRITY_SETTINGS, stored);
  const parsed = integritySettingsSchema.safeParse(merged);
  if (parsed.success) return parsed.data;
  const out: Record<string, unknown> = { ...DEFAULT_INTEGRITY_SETTINGS };
  for (const key of Object.keys(DEFAULT_INTEGRITY_SETTINGS) as Array<keyof IntegritySettings>) {
    const value = (merged as Record<string, unknown>)[key];
    if (integritySettingsSchema.shape[key].safeParse(value).success) out[key] = value;
  }
  return out as IntegritySettings;
}

const CACHE_TTL_MS = 30_000;
let cached: { at: number; value: IntegritySettings } | null = null;

export async function getIntegritySettings(
  opts: { fresh?: boolean } = {}
): Promise<IntegritySettings> {
  if (!opts.fresh && cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;
  const row = await prisma.systemConfig.findUnique({ where: { key: INTEGRITY_SETTINGS_KEY } });
  const value = parseIntegritySettings(row?.value);
  cached = { at: Date.now(), value };
  return value;
}

/** Merge `patch` into the stored settings and save. Throws a ZodError on invalid input. */
export async function updateIntegritySettings(
  patch: Record<string, unknown>,
  actorId: string | null
): Promise<IntegritySettings> {
  const current = await getIntegritySettings({ fresh: true });
  const next = integritySettingsSchema.parse(merge(current, patch));
  await prisma.systemConfig.upsert({
    where: { key: INTEGRITY_SETTINGS_KEY },
    create: { key: INTEGRITY_SETTINGS_KEY, value: next as unknown as object, updatedBy: actorId },
    update: { value: next as unknown as object, updatedBy: actorId },
  });
  cached = { at: Date.now(), value: next };
  return next;
}
