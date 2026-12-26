import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { JobPublishMode } from '@prisma/client';

/**
 * Global settings of the external jobs engine: SystemConfig "ingest.global"
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The engine's state (RUNNING, PAUSED, STOPPED; free-routes §3.13), the
 * counsel gate (D13), global caps, ranking, the SEO ramp, quiet hours, the
 * staged go-live share and the defaults for new routes and sources (master
 * §7.2, §9.1). Read through a 30-second per-process cache, as feature flags
 * are; every write clears it.
 */

export const CONFIG_KEY = 'ingest.global';
export const NOTIFY_PREFS_KEY = 'ingest.notifyPrefs';

export const ENGINE_STATES = ['RUNNING', 'PAUSED', 'STOPPED'] as const;
export type EngineState = (typeof ENGINE_STATES)[number];

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'HH:mm');

export const globalSettingsSchema = z.object({
  /** STOPPED until the super-admin starts the engine */
  state: z.enum(ENGINE_STATES),
  stateChangedAt: z.string().nullable(),
  stateChangedBy: z.string().nullable(),
  stateReason: z.string().max(500).nullable(),
  /**
   * D13: no external job is published until counsel's written opinion on
   * description copyright and the public ATS API terms is recorded.
   */
  counselCleared: z.boolean(),
  counselRef: z.string().max(500).nullable(),
  counselClearedAt: z.string().nullable(),
  counselClearedBy: z.string().nullable(),
  /** Counsel's opinion: jobs from public careers APIs may show full text */
  publicApiFullText: z.boolean(),
  /** D15: 25,000 at launch */
  globalMaxActive: z.number().int().min(0).max(10_000_000),
  /**
   * Staged go-live (task 1.15): the share of eligible records published
   * automatically, by a stable hash of the record; raise it 10 → 100.
   */
  publishSharePct: z.number().int().min(0).max(100),
  ranking: z.object({
    /** Added to native jobs' score */
    nativeBoost: z.number().min(0).max(100),
    /** For sources whose category sets no weight */
    defaultExternalWeight: z.number().min(0.1).max(1),
    /** Off (null) at launch; caps external jobs' share of page 1 */
    maxExternalShareTop10: z.number().min(0).max(100).nullable(),
    homepageMode: z.enum(['native_only', 'native_first', 'mixed']),
  }),
  guestExternalApplyRequiresLogin: z.boolean(),
  cityCaps: z.record(z.string(), z.number().int().min(0)),
  categoryCaps: z.record(z.string(), z.number().int().min(0)),
  seo: z.object({
    maxNewIndexablePerDayGlobal: z.number().int().min(0).max(1_000_000),
    /**
     * Index external jobs: on, jobs that pass the quality gate are indexed
     * when published and the daily promotion (task 2.9) catches up the rest;
     * off, new external jobs are published NOINDEX
     */
    rampEnabled: z.boolean(),
    /** A manual action in Search Console pauses every new indexable page */
    searchConsoleHealthy: z.boolean(),
  }),
  livenessBudgetPerDay: z.number().int().min(0).max(1_000_000),
  /**
   * The crawler's daily limits (ingest/limits.ts; docs/external-jobs-porting,
   * PLAN.md §6). Their ceilings are far below what got the server suspended on
   * 19 Nov 2026 (10,000 new websites and 129,830 missing pages in a day), so no
   * slip of a digit can repeat it. A value stored before that is over its
   * ceiling takes the default (parseGlobalSettings).
   *
   * Websites never contacted before that anything may reach in a day.
   */
  newWebsitesPerDay: z.number().int().min(0).max(1_000),
  /** 404 and 410 answers after which discovery waits for the next day */
  missingPagesPerDay: z.number().int().min(0).max(10_000),
  /** Emails telling an employer it is listed, oldest first; the rest wait */
  noticesPerDay: z.number().int().min(0).max(200),
  /**
   * Board discovery: employers' websites checked a day, spread evenly over it
   * (discovery/pace.ts); 0 stops it. Within the new websites above, of which
   * these checks may use three quarters.
   */
  discoveryWebsitesPerDay: z.number().int().min(0).max(1_000),
  /**
   * Board discovery: names tried a day against each public ATS API (Lever,
   * Ashby, Greenhouse, Personio, Breezy, Workable), spread evenly, India's
   * employers first; 0 stops it. Failed guesses count as missing pages.
   */
  discoveryNameProbesPerDay: z.number().int().min(0).max(1_000),
  /** No scheduled run starts in quiet hours (IST); manual runs still do */
  quietHours: z.object({ enabled: z.boolean(), start: hhmm, end: hhmm }),
  /**
   * Reviews on unclaimed company pages (master §7.4): on, as on any company
   * page; pre-moderated; or off
   */
  unclaimedReviews: z.enum(['on', 'premoderated', 'off']),
  /** "Hide all external jobs" (master §9.14) */
  hideAll: z.object({
    active: z.boolean(),
    at: z.string().nullable(),
    by: z.string().nullable(),
  }),
  /** Super-admin change digest: the hour (IST) it goes out */
  dailyDigestHourIst: z.number().int().min(0).max(23),
  /** Defaults for routes and sources the super-admin adds (D28) */
  newRouteDefaults: z.object({ publishMode: z.nativeEnum(JobPublishMode) }),
  newSourceDefaults: z.object({
    /** Null takes the route's publish mode */
    publishMode: z.nativeEnum(JobPublishMode).nullable(),
  }),
});

export type GlobalSettings = z.infer<typeof globalSettingsSchema>;

export const DEFAULT_GLOBAL_SETTINGS: GlobalSettings = {
  state: 'STOPPED',
  stateChangedAt: null,
  stateChangedBy: null,
  stateReason: null,
  counselCleared: false,
  counselRef: null,
  counselClearedAt: null,
  counselClearedBy: null,
  publicApiFullText: false,
  globalMaxActive: 25_000,
  // Staged go-live (task 1.15): a tenth of eligible records first; the
  // runbook raises it to 100 once the first days look right.
  publishSharePct: 10,
  ranking: {
    nativeBoost: 12,
    defaultExternalWeight: 0.6,
    maxExternalShareTop10: null,
    homepageMode: 'native_first',
  },
  guestExternalApplyRequiresLogin: false,
  cityCaps: {},
  categoryCaps: {},
  // Employers are listed until they opt out (owner decision, 23 Oct 2026):
  // external jobs and company pages are indexed, and reviewed, like any.
  seo: {
    // Owner decision, 4 Nov 2026 (was 2,000): the schema's ceiling.
    maxNewIndexablePerDayGlobal: 1_000_000,
    rampEnabled: true,
    searchConsoleHealthy: true,
  },
  livenessBudgetPerDay: 20_000,
  // Owner decisions, 23 and 24 Nov 2026: the level nobody complained about
  newWebsitesPerDay: 300,
  missingPagesPerDay: 3_000,
  noticesPerDay: 20,
  // The pilot's first week (PLAN.md §7): 50 websites a day and no name probes.
  // Raised here step by step, up to 300 and 100, while its thresholds hold.
  discoveryWebsitesPerDay: 50,
  discoveryNameProbesPerDay: 0,
  quietHours: { enabled: false, start: '23:00', end: '06:00' },
  unclaimedReviews: 'on',
  hideAll: { active: false, at: null, by: null },
  dailyDigestHourIst: 8,
  newRouteDefaults: { publishMode: JobPublishMode.REVIEW_FIRST },
  newSourceDefaults: { publishMode: null },
};

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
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

/** Stored settings over the defaults; anything invalid falls back to its default. */
export function parseGlobalSettings(stored: unknown): GlobalSettings {
  // A key the stored row lacks (one added after it was saved) takes its default.
  const merged = merge(DEFAULT_GLOBAL_SETTINGS, stored);
  const parsed = globalSettingsSchema.safeParse(merged);
  if (parsed.success) return parsed.data;
  // Keep whatever top-level parts still validate.
  const out: Record<string, unknown> = { ...DEFAULT_GLOBAL_SETTINGS };
  for (const key of Object.keys(DEFAULT_GLOBAL_SETTINGS) as Array<keyof GlobalSettings>) {
    const shape = globalSettingsSchema.shape[key];
    const value = (merged as Record<string, unknown>)[key];
    if (shape.safeParse(value).success) out[key] = value;
  }
  return out as GlobalSettings;
}

const CACHE_TTL_MS = 30_000;
let cached: { at: number; value: GlobalSettings } | null = null;

/** The engine's global settings (cached for 30 s in this process). */
export async function getGlobalSettings(opts: { fresh?: boolean } = {}): Promise<GlobalSettings> {
  if (!opts.fresh && cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;
  const row = await prisma.systemConfig.findUnique({ where: { key: CONFIG_KEY } });
  const value = parseGlobalSettings(row?.value);
  cached = { at: Date.now(), value };
  return value;
}

export function clearGlobalSettingsCache(): void {
  cached = null;
}

/** Merge `patch` into the stored settings and save. Returns the new settings. */
export async function updateGlobalSettings(
  patch: Partial<GlobalSettings> | Record<string, unknown>,
  actorId: string | null
): Promise<GlobalSettings> {
  const current = await getGlobalSettings({ fresh: true });
  const next = globalSettingsSchema.parse(merge(current, patch));
  await prisma.systemConfig.upsert({
    where: { key: CONFIG_KEY },
    create: { key: CONFIG_KEY, value: next as unknown as object, updatedBy: actorId },
    update: { value: next as unknown as object, updatedBy: actorId },
  });
  cached = { at: Date.now(), value: next };
  return next;
}

// ── Per-admin notification preferences (free-routes §3.15) ───────────────

export const CHANGE_KINDS = [
  'TITLE',
  'SALARY',
  'LOCATION',
  'DESCRIPTION',
  'EXPIRY',
  'COMPANY',
  'CLOSED',
  'REOPENED',
  'MASS_CLOSE',
  'SUSPECT_RUN',
  'SOURCE_HEALTH',
  'OPT_OUT',
  'REPORT',
  'COMPANY_MATCH',
  'GOV_NOTICE',
] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];

export const notifyPrefsSchema = z.object({
  /** Kinds of change that send an in-app notification */
  inApp: z.array(z.enum(CHANGE_KINDS)),
  /** Whether the daily change digest email goes to this admin */
  dailyDigest: z.boolean(),
  /** Whether the weekly analytics report goes to this admin (free-routes §3.17) */
  weeklyReport: z.boolean().default(true),
});
export type NotifyPrefs = z.infer<typeof notifyPrefsSchema>;

export const DEFAULT_NOTIFY_PREFS: NotifyPrefs = {
  inApp: [
    'TITLE',
    'SALARY',
    'LOCATION',
    'COMPANY',
    'REOPENED',
    'MASS_CLOSE',
    'SUSPECT_RUN',
    'SOURCE_HEALTH',
    'OPT_OUT',
    'REPORT',
    'COMPANY_MATCH',
    'GOV_NOTICE',
  ],
  dailyDigest: true,
  weeklyReport: true,
};

/** Every super-admin's preferences, keyed by user id (missing ones take the defaults). */
export async function getAllNotifyPrefs(): Promise<Record<string, NotifyPrefs>> {
  const row = await prisma.systemConfig.findUnique({ where: { key: NOTIFY_PREFS_KEY } });
  const out: Record<string, NotifyPrefs> = {};
  if (isPlainObject(row?.value)) {
    for (const [userId, value] of Object.entries(row.value)) {
      const parsed = notifyPrefsSchema.safeParse(value);
      if (parsed.success) out[userId] = parsed.data;
    }
  }
  return out;
}

export async function getNotifyPrefs(userId: string): Promise<NotifyPrefs> {
  return (await getAllNotifyPrefs())[userId] ?? DEFAULT_NOTIFY_PREFS;
}

export async function setNotifyPrefs(userId: string, prefs: NotifyPrefs): Promise<NotifyPrefs> {
  const all = await getAllNotifyPrefs();
  all[userId] = notifyPrefsSchema.parse(prefs);
  await prisma.systemConfig.upsert({
    where: { key: NOTIFY_PREFS_KEY },
    create: { key: NOTIFY_PREFS_KEY, value: all as unknown as object, updatedBy: userId },
    update: { value: all as unknown as object, updatedBy: userId },
  });
  return all[userId];
}
