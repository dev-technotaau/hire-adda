import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { decodeEntities } from '../ingest/pipeline/text';
import { bumpTags, COMMUNITY_SETTINGS_TAG, tagVersions } from '../services/cache-tags';
import { CONTENT_LIMITS } from './content';
import { publisherLetter, type PublisherView } from './publisher';

/**
 * The community feed's settings (docs/community-feed/PLAN.md 6.9).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Kept in SystemConfig ('community.settings') and edited on the panel's
 * Settings page. The defaults are the locked decisions (PLAN.md section 2).
 * A stored value that's missing or no longer valid takes its default, one
 * setting at a time, so one bad value never resets the rest.
 *
 * Read on most requests, so a copy stays in Redis under its tag's version
 * (services/cache-tags.ts). Saving moves the version on: every server reads
 * the new settings on its next request, and one that read the old ones just
 * before can only save them under the old version.
 */

export const COMMUNITY_SETTINGS_KEY = 'community.settings';
const CACHE_KEY = 'community:settings';
const CACHE_SECONDS = 300;

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 09:00');
// Read back as typed, as a post's plain fields are (content.ts)
const words = (max: number, min = 0) =>
  z
    .string()
    .transform((v) => decodeEntities(v).trim())
    .pipe(z.string().min(min).max(max));
const uniqueWords = (max: number, count: number) =>
  z
    .array(words(max, 1))
    .max(count)
    .transform((list) => {
      const seen = new Set<string>();
      return list.filter((v) => !seen.has(v.toLowerCase()) && seen.add(v.toLowerCase()));
    });

const SORTS = ['newest', 'trending', 'useful', 'shared', 'viewed', 'closing'] as const;
export type CommunitySort = (typeof SORTS)[number];
export const COMMUNITY_SORTS: readonly CommunitySort[] = SORTS;

export const settingsSchema = z.object({
  page: z.object({
    /** Off until it's switched on (D17): the page, its menu item, sitemaps and feeds */
    on: z.boolean(),
    offMessage: words(300, 1),
    heading: words(90, 1),
    intro: words(240, 1),
    seoTitle: words(70, 1),
    seoDescription: words(200, 1),
  }),
  publisher: z.object({
    name: words(CONTENT_LIMITS.publisher, 2),
    line: words(CONTENT_LIMITS.publisherLine),
    /** A CommunityMedia of kind PICTURE; null: Hire Adda's own logo */
    logoId: z.string().uuid().nullable(),
  }),
  feed: z.object({
    pageSize: z.union([z.literal(10), z.literal(20), z.literal(50)]),
    sort: z.enum(SORTS),
    view: z.enum(['full', 'compact', 'grid']),
    /** The promotional cards: in the right rail, and one after every so many posts */
    cards: z.boolean(),
    cardEvery: z.number().int().min(3).max(20),
  }),
  reactions: z.object({
    useful: z.boolean(),
    notUseful: z.boolean(),
    share: z.boolean(),
    polls: z.boolean(),
    /** Which totals visitors see (D6); staff always see them all */
    showUseful: z.boolean(),
    showNotUseful: z.boolean(),
    showShares: z.boolean(),
  }),
  posting: z.object({
    maxMedia: z.number().int().min(1).max(CONTENT_LIMITS.media),
    maxText: z.number().int().min(500).max(20_000),
    photos: z.boolean(),
    videos: z.boolean(),
    audio: z.boolean(),
    files: z.boolean(),
    polls: z.boolean(),
    videoLinks: z.boolean(),
    linkPreviews: z.boolean(),
    buttons: z.boolean(),
    backgrounds: z.boolean(),
    labels: uniqueWords(CONTENT_LIMITS.label, 30),
    sources: uniqueWords(CONTENT_LIMITS.source, 100),
    /** Warn about a likely repeat of a post from the last so many days; 0: never */
    duplicateDays: z.number().int().min(0).max(180),
  }),
  endDates: z.object({
    /** How long a requirement stays open unless it says (D7) */
    openDays: z.number().int().min(1).max(365),
    /**
     * Whether closed posts move to Archive by themselves. Off (Never): every
     * closed post stays on the site, marked Closed, whatever date it was given.
     */
    autoArchive: z.boolean(),
    /** How long a closed post stays before it moves to Archive, while that's on */
    archiveDays: z.number().int().min(0).max(365),
  }),
  scheduling: z
    .object({
      /** When posts spread out over the day are published */
      from: clock,
      to: clock,
      gapMinutes: z.number().int().min(1).max(720),
      /** A post later than this is held instead of published (the server was down) */
      lateHours: z.number().int().min(1).max(72),
    })
    .refine((s) => s.from < s.to, {
      message: 'Posting hours must end after they start',
      path: ['to'],
    }),
  safety: z.object({
    /** One tap shows the contact details (D2); off: always shown */
    oneTapContact: z.boolean(),
    /** Staff confirm the details may be shown (D10) */
    contactConsent: z.boolean(),
    message: words(160, 1),
    /** Hide a post after this many separate reports; 0: never (staff decide) */
    hideAfterReports: z.number().int().min(0).max(50),
  }),
  seo: z.object({
    /** Which post pages search engines may list (D8) */
    list: z.enum(['REQUIREMENTS_AND_LONG', 'EVERYTHING', 'NONE']),
    minWords: z.number().int().min(0).max(500),
  }),
  trash: z.object({
    /** How long Trash keeps a post (D5) */
    days: z.number().int().min(1).max(365),
  }),
  storage: z.object({
    /** Off: the nightly clean-up only lists the files it would delete, and deletes none */
    deleteUnused: z.boolean(),
  }),
});

export type CommunitySettings = z.infer<typeof settingsSchema>;

export const DEFAULT_SETTINGS: CommunitySettings = {
  page: {
    on: false,
    offMessage: 'The Community Feed is taking a short break. Please check back soon.',
    heading: 'Fresh hiring requirements, shared every day',
    intro:
      'Find new openings and walk-ins, then contact the recruiter directly. No sign-up needed.',
    seoTitle: 'Community Feed: new jobs, walk-ins and hiring posts',
    seoDescription:
      'New hiring requirements and walk-ins across India, posted by the Hire Adda team. Search, filter and contact recruiters directly, with no sign-up.',
  },
  publisher: { name: 'Hire Adda', line: '', logoId: null },
  feed: { pageSize: 20, sort: 'newest', view: 'full', cards: true, cardEvery: 5 },
  reactions: {
    useful: true,
    notUseful: true,
    share: true,
    polls: true,
    showUseful: true,
    showNotUseful: false,
    showShares: true,
  },
  posting: {
    maxMedia: 10,
    maxText: 10_000,
    photos: true,
    videos: true,
    audio: true,
    files: true,
    polls: true,
    videoLinks: true,
    linkPreviews: true,
    buttons: true,
    backgrounds: true,
    labels: [
      'Urgent',
      'Walk-in',
      'Freshers',
      'Work from home',
      'Immediate joining',
      'Part-time',
      'Internship',
    ],
    sources: ['WhatsApp group', 'WhatsApp channel', 'Email', 'Phone call', 'Social media'],
    duplicateDays: 30,
  },
  endDates: { openDays: 30, autoArchive: true, archiveDays: 15 },
  scheduling: { from: '09:00', to: '20:00', gapMinutes: 20, lateHours: 6 },
  safety: {
    oneTapContact: true,
    contactConsent: true,
    message: 'Never pay money to get a job.',
    hideAfterReports: 0,
  },
  seo: { list: 'REQUIREMENTS_AND_LONG', minWords: 50 },
  trash: { days: 30 },
  storage: { deleteUnused: false },
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Stored settings over the defaults: each one that doesn't validate keeps its default. */
export function parseSettings(stored: unknown): CommunitySettings {
  const given = isRecord(stored) ? stored : {};
  const next: Record<string, unknown> = {};
  for (const [section, defaults] of Object.entries(DEFAULT_SETTINGS)) {
    const schema = settingsSchema.shape[section as keyof CommunitySettings] as z.ZodType;
    const sent = isRecord(given[section]) ? (given[section] as Record<string, unknown>) : {};
    const merged: Record<string, unknown> = { ...defaults };
    for (const key of Object.keys(defaults)) {
      if (sent[key] === undefined) continue;
      const tried = schema.safeParse({ ...merged, [key]: sent[key] });
      if (tried.success) merged[key] = (tried.data as Record<string, unknown>)[key];
    }
    // Two values that only work together (the posting hours) are tried together
    const whole = schema.safeParse({ ...merged, ...pickKeys(sent, Object.keys(defaults)) });
    next[section] = whole.success ? whole.data : merged;
  }
  return next as unknown as CommunitySettings;
}

function pickKeys(from: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  return Object.fromEntries(keys.filter((k) => from[k] !== undefined).map((k) => [k, from[k]]));
}

export interface StoredSettings {
  settings: CommunitySettings;
  /** When they were last saved; null: never */
  updatedAt: string | null;
  updatedBy: string | null;
}

/** The settings as saved, read straight from the database (the Settings page). */
export async function loadSettings(): Promise<StoredSettings> {
  const row = await prisma.systemConfig.findUnique({ where: { key: COMMUNITY_SETTINGS_KEY } });
  return {
    settings: parseSettings(row?.value),
    updatedAt: row?.updatedAt.toISOString() ?? null,
    updatedBy: row?.updatedBy ?? null,
  };
}

/** The settings now, from Redis when it has them. */
export async function getSettings(): Promise<CommunitySettings> {
  const version = await tagVersions([COMMUNITY_SETTINGS_TAG]);
  const key = version ? `${CACHE_KEY}:${version}` : null;
  if (key) {
    try {
      const copy = await redis.get(key);
      if (copy) return parseSettings(JSON.parse(copy));
    } catch (err) {
      logger.warn('Community settings: the saved copy was not read', {
        err: err instanceof Error ? err.message : err,
      });
    }
  }
  const { settings } = await loadSettings();
  if (key) {
    await redis.set(key, JSON.stringify(settings), 'EX', CACHE_SECONDS).catch(() => {});
  }
  return settings;
}

/**
 * Save the settings, whole. `lastSeen` is when the page loaded them: if
 * someone saved since, this is refused instead of undoing their change.
 */
export async function saveSettings(
  input: unknown,
  opts: { lastSeen: string | null; actorId: string }
): Promise<{ before: CommunitySettings; saved: StoredSettings }> {
  const next = settingsSchema.parse(input);
  const result = await prisma.$transaction(async (tx) => {
    // One save at a time, the first included (there's no row to lock yet)
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${COMMUNITY_SETTINGS_KEY}))`;
    const row = await tx.systemConfig.findUnique({ where: { key: COMMUNITY_SETTINGS_KEY } });
    const current = row?.updatedAt.toISOString() ?? null;
    if (current !== opts.lastSeen) {
      throw new AppError(
        'Someone else changed the settings. Reload to see their changes, then make yours.',
        409,
        'STALE_WRITE'
      );
    }
    const value = next as unknown as Prisma.InputJsonValue;
    const saved = await tx.systemConfig.upsert({
      where: { key: COMMUNITY_SETTINGS_KEY },
      create: { key: COMMUNITY_SETTINGS_KEY, value, updatedBy: opts.actorId },
      update: { value, updatedBy: opts.actorId },
    });
    return { before: parseSettings(row?.value), saved };
  });
  await bumpTags([COMMUNITY_SETTINGS_TAG]);
  return {
    before: result.before,
    saved: {
      settings: next,
      updatedAt: result.saved.updatedAt.toISOString(),
      updatedBy: opts.actorId,
    },
  };
}

/** The default publisher as people see them. `logoUrl` is its own logo's address, if it has one. */
export function defaultPublisher(
  settings: CommunitySettings,
  logoUrl: string | null = null
): PublisherView {
  return {
    name: settings.publisher.name,
    line: settings.publisher.line || null,
    logo: logoUrl ?? DEFAULT_LOGO,
    letter: publisherLetter(settings.publisher.name),
    gradient: 0,
    official: true,
    kind: 'COMPANY',
  };
}

/** Hire Adda's logo for a post's publisher: a small copy made for the feed (frontend/public) */
export const DEFAULT_LOGO = '/icons/community-logo.webp';
