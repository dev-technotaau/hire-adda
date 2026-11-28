import { z } from 'zod';
import { prisma } from '../config/prisma';

/**
 * Settings for the career-stage features
 * ═══════════════════════════════════════════════════════════════════════
 *
 * docs/candidate-career-stage/STAGE-FEATURES.md §9.2 (27 Nov 2026): a switch
 * per feature, the number of jobs a pay figure needs, how long the cards'
 * numbers are kept, and how far "walk-ins near you" reaches. Kept in
 * SystemConfig ('stage_features.settings'); edited on the super admin's
 * Career stage page (audited). A feature switched off stops showing and
 * stops working; nothing a candidate saved is lost. The anonymous profile's
 * switch only stops new candidates turning it on: those who have it keep it.
 */

export const STAGE_SETTINGS_KEY = 'stage_features.settings';

export const STAGE_FEATURE_SWITCHES = [
  'stageLists',
  'skillsCard',
  'fresherCompanies',
  'walkIns',
  'payInsights',
  'stageAlerts',
  'stageCoach',
  'projectBriefs',
  'interviewPrep',
  'anonymousProfile',
] as const;
export type StageFeatureSwitch = (typeof STAGE_FEATURE_SWITCHES)[number];

export const stageSettingsSchema = z.object({
  enabled: z.object(
    Object.fromEntries(STAGE_FEATURE_SWITCHES.map((k) => [k, z.boolean()])) as Record<
      StageFeatureSwitch,
      z.ZodBoolean
    >
  ),
  /** Jobs that must back a pay figure (F5, H4) */
  payMinJobs: z.number().int().min(10).max(200),
  /** How long the cards' numbers are kept */
  cacheHours: z.number().int().min(1).max(72),
  /** How far "walk-ins near you" reaches */
  walkInKm: z.number().int().min(5).max(100),
});
export type StageSettings = z.infer<typeof stageSettingsSchema>;

export const DEFAULT_STAGE_SETTINGS: StageSettings = {
  enabled: Object.fromEntries(STAGE_FEATURE_SWITCHES.map((k) => [k, true])) as Record<
    StageFeatureSwitch,
    boolean
  >,
  payMinJobs: 20,
  cacheHours: 24,
  walkInKm: 30,
};

/** Stored settings over the defaults; a part that doesn't validate keeps its default. */
export function parseStageSettings(stored: unknown): StageSettings {
  const s = (stored && typeof stored === 'object' ? stored : {}) as Record<string, unknown>;
  const enabledIn = (s.enabled && typeof s.enabled === 'object' ? s.enabled : {}) as Record<
    string,
    unknown
  >;
  const enabled = { ...DEFAULT_STAGE_SETTINGS.enabled };
  for (const k of STAGE_FEATURE_SWITCHES) {
    if (typeof enabledIn[k] === 'boolean') enabled[k] = enabledIn[k] as boolean;
  }
  const num = (key: 'payMinJobs' | 'cacheHours' | 'walkInKm') => {
    const v = s[key];
    return stageSettingsSchema.shape[key].safeParse(v).success
      ? (v as number)
      : DEFAULT_STAGE_SETTINGS[key];
  };
  return {
    enabled,
    payMinJobs: num('payMinJobs'),
    cacheHours: num('cacheHours'),
    walkInKm: num('walkInKm'),
  };
}

const CACHE_TTL_MS = 30_000;
let cached: { at: number; value: StageSettings } | null = null;

export async function getStageSettings(opts: { fresh?: boolean } = {}): Promise<StageSettings> {
  if (!opts.fresh && cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;
  try {
    const row = await prisma.systemConfig.findUnique({ where: { key: STAGE_SETTINGS_KEY } });
    const value = parseStageSettings(row?.value);
    cached = { at: Date.now(), value };
    return value;
  } catch {
    return cached?.value ?? DEFAULT_STAGE_SETTINGS;
  }
}

/** Whether a feature is switched on (on when the settings can't be read). */
export async function stageFeatureOn(feature: StageFeatureSwitch): Promise<boolean> {
  return (await getStageSettings()).enabled[feature] !== false;
}

/** Merge `patch` into the stored settings and save. Throws a ZodError on invalid input. */
export async function updateStageSettings(
  patch: { enabled?: Partial<Record<StageFeatureSwitch, boolean>> } & Partial<
    Omit<StageSettings, 'enabled'>
  >,
  actorId: string | null
): Promise<StageSettings> {
  const current = await getStageSettings({ fresh: true });
  const next = stageSettingsSchema.parse({
    ...current,
    ...patch,
    enabled: { ...current.enabled, ...(patch.enabled ?? {}) },
  });
  await prisma.systemConfig.upsert({
    where: { key: STAGE_SETTINGS_KEY },
    create: { key: STAGE_SETTINGS_KEY, value: next as unknown as object, updatedBy: actorId },
    update: { value: next as unknown as object, updatedBy: actorId },
  });
  cached = { at: Date.now(), value: next };
  return next;
}
