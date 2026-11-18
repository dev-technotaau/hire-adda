import { z } from 'zod';
import {
  FunctionalArea,
  JobSeoMode,
  JobSourceCategory,
  JobSourceLegalBasis,
  JobType,
} from '@prisma/client';

/**
 * Source policy: what a source may do, how much, and how its jobs are shown
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Stored as overrides in `JobSource.policy` and `JobRoute.defaults`, and
 * resolved here as: category defaults ← route defaults ← source overrides,
 * then capped by the licence (master §7.2, §9.4–§9.11; free-routes §3.13).
 * A route or source can tighten anything but never loosen what its legal
 * basis allows.
 *
 * Employers are listed until they opt out (owner decision, 23 Oct 2026): an
 * external job is indexed like an employer's own, subject to the quality
 * gate. A public careers API without the employer's consent shows a snippet
 * unless counsel allows full text, and a page that shows a snippet never
 * carries JobPosting markup, which needs the full description.
 */

const stringList = z.array(z.string().trim().min(1).max(200)).max(500);

export const permissionsSchema = z.object({
  /** Full description on the page; false shows a snippet with the link */
  displayFullText: z.boolean(),
  allowIndexing: z.boolean(),
  allowJobPostingMarkup: z.boolean(),
  allowAlerts: z.boolean(),
  allowRecommendations: z.boolean(),
  allowCloudTalent: z.boolean(),
  allowSyndicationFeeds: z.boolean(),
  /** The employer's logo may be re-hosted and shown */
  allowLogo: z.boolean(),
  /** The apply URL must never be altered (no appended parameters) */
  clickUrlImmutable: z.boolean(),
  /** Days a closed or rejected record's raw item is kept */
  retentionDays: z.number().int().min(1).max(3650),
});

export const capsSchema = z.object({
  maxActive: z.number().int().min(0).max(1_000_000),
  maxNewPerDay: z.number().int().min(0).max(1_000_000),
  /** Per board or per company, so one employer cannot flood the site */
  perBoardMaxActive: z.number().int().min(0).max(100_000),
  perCity: z.record(z.string(), z.number().int().min(0)).optional(),
  perCategory: z.record(z.string(), z.number().int().min(0)).optional(),
});

export const filtersSchema = z.object({
  /** ISO codes; India only in this scope */
  countries: z.array(z.string().trim().min(2).max(3)).min(1).max(5),
  includeCities: stringList.optional(),
  excludeCities: stringList.optional(),
  includeCategories: z.array(z.nativeEnum(FunctionalArea)).optional(),
  excludeCategories: z.array(z.nativeEnum(FunctionalArea)).optional(),
  /** Regular expressions, matched case-insensitively against the title */
  titleInclude: z.string().max(1000).optional(),
  titleExclude: z.string().max(1000).optional(),
  companyAllow: stringList.optional(),
  companyDeny: stringList.optional(),
  jobTypes: z.array(z.nativeEnum(JobType)).optional(),
  minDescriptionChars: z.number().int().min(0).max(20_000),
  requireSalary: z.boolean(),
  remote: z.enum(['include', 'exclude', 'only']),
  experienceMin: z.number().int().min(0).max(60).optional(),
  experienceMax: z.number().int().min(0).max(60).optional(),
});

export const expirySchema = z.object({
  /** Admit only jobs posted (or first seen) within this many days */
  maxAgeDays: z.number().int().min(1).max(3650),
  /** The rolling TTL horizon on the warehouse record */
  ttlDays: z.number().int().min(1).max(3650),
  hardMaxAgeDays: z.number().int().min(1).max(3650),
  missingRunsToClose: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  /** A bulk feed whose job count moves by more than this is suspect */
  massDropGuardPct: z.number().min(1).max(100),
  /** A run that would change or close more than this share of live jobs is held */
  massChangeSharePct: z.number().min(1).max(100),
  /**
   * A source or board with no successful sync for this long is silent: red on
   * the health board, its jobs' time-to-live waits, and it counts toward the
   * outage guard (reconcile/silent-sources.ts). Its jobs stay up: until 18 Nov
   * 2026 a staleness fuse soft-hid them, hence the name. Null: max(3 × cadence, 12 h)
   */
  staleFuseHours: z
    .number()
    .min(1)
    .max(24 * 60)
    .nullable(),
  reportsToHide: z.number().int().min(1).max(50),
  liveness: z.object({
    enabled: z.boolean(),
    everyHours: z
      .number()
      .int()
      .min(1)
      .max(24 * 60),
  }),
});

export const rankingSchema = z.object({
  /** Multiplies the job's search score; native jobs are 1.0 */
  weight: z.number().min(0.1).max(1),
  maxShareTop10: z.number().min(0).max(100).optional(),
});

export const surfacesSchema = z.object({
  homepage: z.boolean(),
  trending: z.boolean(),
  related: z.boolean(),
  landingCounts: z.boolean(),
  companyPages: z.boolean(),
  rssFeeds: z.boolean(),
  recommendations: z.boolean(),
  alerts: z.boolean(),
});

export const seoSchema = z.object({
  mode: z.nativeEnum(JobSeoMode),
  maxNewIndexablePerDay: z.number().int().min(0).max(100_000),
  minDescriptionCharsForIndex: z.number().int().min(0).max(20_000),
  /**
   * 0–100; a job scoring lower is published but kept out of search engines.
   * Publishing has its own minimum (quality.minQualityScore): a record under
   * it waits for review.
   */
  minQualityScoreForIndex: z.number().int().min(0).max(100),
});

export const fanoutSchema = z.object({
  alerts: z.enum(['off', 'digest']),
  matchDigest: z.enum(['off', 'daily', 'weekly']),
  followers: z.enum(['off', 'daily']),
  indexNow: z.boolean(),
  /** Per-job Kafka events (partner webhooks) for this source */
  kafkaPublic: z.boolean(),
  cloudTalent: z.boolean(),
});

export const attributionSchema = z.object({
  /** On job cards: "Company site", "via Talent.com", "Official notice" */
  cardLabel: z.string().trim().min(1).max(60),
  /** On the job page; may use {company}, {source} and {destinationHost} */
  detailLine: z.string().trim().min(1).max(200),
  /** The apply button; may use the same placeholders */
  ctaLabel: z.string().trim().min(1).max(80),
  linkUrl: z.string().url().max(500).optional(),
  logoUrl: z.string().url().max(1000).optional(),
  minLogoPx: z.tuple([z.number().int().min(1), z.number().int().min(1)]).optional(),
  rel: z.enum(['nofollow', 'sponsored', 'nofollow sponsored']),
});

export const applySchema = z.object({
  requireLogin: z.boolean(),
  /** Parameters appended to the apply URL; never when clickUrlImmutable */
  appendParams: z.record(z.string(), z.string().max(200)).optional(),
});

export const boardsPolicySchema = z.object({
  autoApproveDiscovered: z.boolean(),
  minIndiaJobs: z.number().int().min(0).max(100_000),
  noticePeriodDays: z.number().int().min(0).max(60),
});

export const qualitySchema = z.object({
  /** 0–100; records scoring lower are staged for review instead of published */
  minQualityScore: z.number().int().min(0).max(100),
  /** How hard the scam rules weigh on this source (0–1): ATS boards are low-risk */
  scamWeight: z.number().min(0).max(1),
});

export const sourcePolicySchema = z.object({
  permissions: permissionsSchema,
  caps: capsSchema,
  filters: filtersSchema,
  expiry: expirySchema,
  ranking: rankingSchema,
  surfaces: surfacesSchema,
  seo: seoSchema,
  fanout: fanoutSchema,
  attribution: attributionSchema,
  apply: applySchema,
  boards: boardsPolicySchema,
  quality: qualitySchema,
});

export type SourcePolicy = z.infer<typeof sourcePolicySchema>;

/** What a route's defaults or a source's overrides may hold: any part of a policy. */
export const sourcePolicyPatchSchema = z
  .object({
    permissions: permissionsSchema.partial(),
    caps: capsSchema.partial(),
    filters: filtersSchema.partial(),
    expiry: expirySchema
      .omit({ liveness: true })
      .partial()
      .extend({ liveness: expirySchema.shape.liveness.partial().optional() }),
    ranking: rankingSchema.partial(),
    surfaces: surfacesSchema.partial(),
    seo: seoSchema.partial(),
    fanout: fanoutSchema.partial(),
    attribution: attributionSchema.partial(),
    apply: applySchema.partial(),
    boards: boardsPolicySchema.partial(),
    quality: qualitySchema.partial(),
  })
  .partial()
  .strict();

export type SourcePolicyPatch = z.infer<typeof sourcePolicyPatchSchema>;

// ═══════════════════════════════════════════════════════════════════════
// Category defaults (master §9.7, with the free-routes changes)
// ═══════════════════════════════════════════════════════════════════════

const BASE: SourcePolicy = {
  permissions: {
    displayFullText: true,
    allowIndexing: true,
    allowJobPostingMarkup: true,
    allowAlerts: true,
    allowRecommendations: true,
    allowCloudTalent: false,
    allowSyndicationFeeds: true,
    allowLogo: false,
    clickUrlImmutable: true,
    retentionDays: 30,
  },
  // Owner decision, 18 Nov 2026 (were 20,000 live, 5,000 new a day, 300 a board):
  // big employers list thousands of open jobs (Kotak 12,130, IDFC First Bank over
  // 1,100), and 300 a board left them waiting in Staged.
  caps: { maxActive: 100_000, maxNewPerDay: 50_000, perBoardMaxActive: 10_000 },
  filters: {
    countries: ['IN'],
    // An employer's own job is published whatever its description: some post
    // none at all (Kotak on Oracle, Nov 2026). Resellers keep a minimum.
    minDescriptionChars: 0,
    requireSalary: false,
    remote: 'include',
  },
  expiry: {
    maxAgeDays: 45,
    ttlDays: 14,
    // Owner decision, 18 Nov 2026 (was 120): a job still listed closes for its
    // age only after a year; leaving the source, its page or its deadline still
    // close it. It must be at least maxAgeDays (expiryAgeConflict).
    hardMaxAgeDays: 365,
    missingRunsToClose: 1,
    massDropGuardPct: 20,
    massChangeSharePct: 30,
    staleFuseHours: null,
    reportsToHide: 3,
    liveness: { enabled: true, everyHours: 168 },
  },
  // D5: 0.6 by default; Settings → ranking → default external weight replaces it.
  ranking: { weight: 0.6 },
  surfaces: {
    homepage: true,
    trending: true,
    related: true,
    landingCounts: true,
    companyPages: true,
    rssFeeds: true,
    recommendations: true,
    alerts: true,
  },
  seo: {
    mode: JobSeoMode.INDEX_MARKUP,
    // Up to 50,000 new indexable job pages a day per source (owner decision, 4 Nov 2026).
    maxNewIndexablePerDay: 50_000,
    // Indexed whatever the description's length (owner decision, 3 Nov 2026);
    // a job with none carries no JobPosting markup (moderate.indexableSeoMode).
    minDescriptionCharsForIndex: 0,
    // Indexed whatever its quality score once published (owner decision, 4 Nov 2026).
    minQualityScoreForIndex: 0,
  },
  fanout: {
    alerts: 'digest',
    matchDigest: 'daily',
    followers: 'daily',
    // Pinged when a page becomes indexable; the licence caps turn it off for
    // anything that may not be indexed.
    indexNow: true,
    kafkaPublic: false,
    cloudTalent: false,
  },
  attribution: {
    cardLabel: 'Company site',
    detailLine: "Listed on {company}'s careers site",
    ctaLabel: "Apply on {company}'s site",
    rel: 'nofollow',
  },
  apply: { requireLogin: false },
  // A board goes live when approved; its notice tells the employer how to opt
  // out. A route or source can still set a notice period to wait first.
  boards: { autoApproveDiscovered: false, minIndiaJobs: 1, noticePeriodDays: 0 },
  quality: { minQualityScore: 40, scamWeight: 0.5 },
};

type PolicyOverrides = { [K in keyof SourcePolicy]?: Partial<SourcePolicy[K]> };

const CATEGORY_OVERRIDES: Record<JobSourceCategory, PolicyOverrides> = {
  // Public careers APIs: indexed, full text or a snippet as counsel decides
  // (the global `publicApiFullText` switch; see applyLicenceCaps). The
  // employer's logo is the one its own careers API or job pages publish
  // (owner decision, 29 Oct 2026; ingest/companies/branding.ts).
  [JobSourceCategory.ATS_PUBLIC]: {
    permissions: { ...BASE.permissions, allowLogo: true },
    quality: { minQualityScore: 40, scamWeight: 0.3 },
  },
  [JobSourceCategory.CAREERS_SITE]: {
    permissions: { ...BASE.permissions, allowLogo: true },
    quality: { minQualityScore: 40, scamWeight: 0.3 },
  },
  // Partner programmes, employer and staffing feeds: licensed, weighted higher.
  [JobSourceCategory.ATS_PARTNER]: {
    permissions: {
      ...BASE.permissions,
      allowIndexing: true,
      allowJobPostingMarkup: true,
      allowLogo: true,
    },
    caps: { maxActive: 100_000, maxNewPerDay: 50_000, perBoardMaxActive: 10_000 },
    expiry: {
      ...BASE.expiry,
      maxAgeDays: 60,
      ttlDays: 30,
      hardMaxAgeDays: 365,
      missingRunsToClose: 2,
    },
    ranking: { weight: 0.9 },
    boards: { autoApproveDiscovered: false, minIndiaJobs: 0, noticePeriodDays: 0 },
    quality: { minQualityScore: 30, scamWeight: 0.5 },
  },
  [JobSourceCategory.EMPLOYER_FEED]: {
    permissions: {
      ...BASE.permissions,
      allowIndexing: true,
      allowJobPostingMarkup: true,
      allowLogo: true,
    },
    caps: { maxActive: 100_000, maxNewPerDay: 50_000, perBoardMaxActive: 10_000 },
    expiry: {
      ...BASE.expiry,
      maxAgeDays: 60,
      ttlDays: 30,
      hardMaxAgeDays: 365,
      missingRunsToClose: 2,
    },
    ranking: { weight: 0.9 },
    boards: { autoApproveDiscovered: false, minIndiaJobs: 0, noticePeriodDays: 0 },
    quality: { minQualityScore: 30, scamWeight: 1 },
  },
  [JobSourceCategory.STAFFING_FEED]: {
    permissions: { ...BASE.permissions, allowIndexing: true, allowJobPostingMarkup: true },
    caps: { maxActive: 100_000, maxNewPerDay: 50_000, perBoardMaxActive: 10_000 },
    expiry: {
      ...BASE.expiry,
      maxAgeDays: 60,
      ttlDays: 30,
      hardMaxAgeDays: 365,
      missingRunsToClose: 2,
    },
    ranking: { weight: 0.9 },
    attribution: {
      cardLabel: 'via {source}',
      detailLine: 'Listed by {source} for {company}',
      ctaLabel: 'Apply on {destinationHost}',
      rel: 'nofollow',
    },
    boards: { autoApproveDiscovered: false, minIndiaJobs: 0, noticePeriodDays: 0 },
    quality: { minQualityScore: 30, scamWeight: 1 },
    // A reseller's listing with next to no description is usually a copy or spam.
    filters: { ...BASE.filters, minDescriptionChars: 200 },
  },
  // Aggregators: tracking click URLs (never fetched), snippets, low weight,
  // and kept out of search engines and feeds unless the publisher agreement
  // allows them (the source's own policy).
  [JobSourceCategory.AGGREGATOR]: {
    permissions: {
      ...BASE.permissions,
      displayFullText: false,
      allowIndexing: false,
      allowJobPostingMarkup: false,
      allowSyndicationFeeds: false,
    },
    caps: { maxActive: 100_000, maxNewPerDay: 50_000, perBoardMaxActive: 10_000 },
    // Aggregators' listings go stale fast: their ages stay short.
    expiry: {
      ...BASE.expiry,
      maxAgeDays: 30,
      ttlDays: 14,
      hardMaxAgeDays: 45,
      missingRunsToClose: 2,
      reportsToHide: 2,
      liveness: { enabled: false, everyHours: 168 },
    },
    ranking: { weight: 0.4 },
    surfaces: { ...BASE.surfaces, homepage: false, trending: false },
    fanout: { ...BASE.fanout, matchDigest: 'off', followers: 'off' },
    attribution: {
      cardLabel: 'via {source}',
      detailLine: 'Via {source}',
      ctaLabel: 'Apply on {destinationHost}',
      rel: 'nofollow sponsored',
    },
    boards: { autoApproveDiscovered: false, minIndiaJobs: 0, noticePeriodDays: 0 },
    quality: { minQualityScore: 40, scamWeight: 1 },
    // A reseller's listing with next to no description is usually a copy or spam.
    filters: { ...BASE.filters, minDescriptionChars: 200 },
  },
  // Government notices: facts only, the official last date, indexable.
  [JobSourceCategory.GOVERNMENT]: {
    permissions: {
      ...BASE.permissions,
      allowIndexing: true,
      allowJobPostingMarkup: true,
      displayFullText: true,
    },
    caps: { maxActive: 100_000, maxNewPerDay: 50_000, perBoardMaxActive: 10_000 },
    filters: { ...BASE.filters, minDescriptionChars: 0 },
    expiry: {
      ...BASE.expiry,
      maxAgeDays: 3650,
      ttlDays: 3650,
      hardMaxAgeDays: 3650,
      missingRunsToClose: 3,
      reportsToHide: 2,
      liveness: { enabled: false, everyHours: 168 },
    },
    ranking: { weight: 0.8 },
    surfaces: { ...BASE.surfaces, related: false },
    seo: { ...BASE.seo, mode: JobSeoMode.INDEX_MARKUP, minDescriptionCharsForIndex: 0 },
    fanout: { ...BASE.fanout, matchDigest: 'off', followers: 'off' },
    attribution: {
      cardLabel: 'Official notice',
      detailLine: 'From the official notice by {company}',
      ctaLabel: 'View the official notice',
      rel: 'nofollow',
    },
    boards: { autoApproveDiscovered: false, minIndiaJobs: 0, noticePeriodDays: 0 },
    quality: { minQualityScore: 0, scamWeight: 1 },
  },
};

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Deep-merge `patch` over `base`: objects merge, everything else replaces. */
export function deepMerge<T>(base: T, patch: unknown): T {
  if (!isPlainObject(base) || !isPlainObject(patch)) {
    return (patch === undefined ? base : patch) as T;
  }
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    out[key] = isPlainObject(value) && isPlainObject(out[key]) ? deepMerge(out[key], value) : value;
  }
  return out as T;
}

/**
 * The defaults for a category, before any route or source override.
 * `defaultWeight` (Settings → ranking) is the weight of a category that sets
 * none of its own: public careers APIs and careers sites.
 */
export function categoryDefaults(
  category: JobSourceCategory,
  opts: { defaultWeight?: number } = {}
): SourcePolicy {
  const base =
    opts.defaultWeight === undefined
      ? BASE
      : { ...BASE, ranking: { ...BASE.ranking, weight: opts.defaultWeight } };
  return deepMerge(base, CATEGORY_OVERRIDES[category] ?? {});
}

/**
 * A record's time-to-live from a sighting (or a check of its page): the
 * earliest of its hard maximum age (from when it was posted, or first seen),
 * the rolling horizon from now, and the day after its deadline.
 */
export function ttlHorizon(args: {
  postedAt: Date | null;
  firstSeenAt: Date;
  deadline: Date | null;
  expiry: Pick<SourcePolicy['expiry'], 'ttlDays' | 'hardMaxAgeDays'>;
  now: Date;
}): Date {
  const start = args.postedAt ?? args.firstSeenAt;
  const hardMax = start.getTime() + args.expiry.hardMaxAgeDays * 86_400_000;
  const horizon = args.now.getTime() + args.expiry.ttlDays * 86_400_000;
  const deadline = args.deadline ? args.deadline.getTime() : Infinity;
  return new Date(Math.min(hardMax, horizon, deadline + 86_400_000));
}

/**
 * The mass-change guard (runner/finalize.ts suspectReason) holds a run that
 * would change or close more than `massChangeSharePct` of its scope's live
 * jobs, once the scope has this many live jobs.
 */
export const MASS_CHANGE_MIN_LIVE = 10;
/** Closed jobs a run may bring back where the guard doesn't apply */
const REOPEN_MIN = 10;
/** And at most this share of the live jobs (in %) where it does */
const REOPEN_SHARE_PCT = 20;

/**
 * Closed jobs one run may bring back, from the live jobs its scope had at the
 * start: the runner's closures by a rule (age, deadline), and the closed jobs
 * Oracle reads back. Every reopening counts toward the mass-change guard, so a
 * run reopens at most two thirds of the guard's share (20% by default), which
 * leaves room for its own changes; the rest come back at the next runs. A flat
 * minimum of 10 held every run of a Workable board with 19 live jobs (10 of 19
 * is 53%; 18 Nov 2026).
 */
export function reopenBudget(
  live: number,
  massChangeSharePct: number = BASE.expiry.massChangeSharePct
): number {
  if (live < MASS_CHANGE_MIN_LIVE) return REOPEN_MIN;
  // In thirds of a percent, so whole numbers stay whole: 30% × 2/3 in floating
  // point is just under 20%, and would round 6 of 30 down to 5
  const thirds = Math.min(REOPEN_SHARE_PCT * 3, massChangeSharePct * 2);
  return Math.floor((live * thirds) / 300);
}

/**
 * Why an age setting can't stand, or null. A job admitted when up to
 * `maxAgeDays` old closes as soon as it is published when `hardMaxAgeDays` is
 * lower: on 17 Nov 2026 "Admit jobs posted within 240 days" over the default
 * 120-day maximum published 1,630 jobs and closed them within the hour.
 */
export function expiryAgeConflict(
  expiry: Pick<SourcePolicy['expiry'], 'maxAgeDays' | 'hardMaxAgeDays'>
): string | null {
  if (expiry.hardMaxAgeDays >= expiry.maxAgeDays) return null;
  return (
    `"Close at the latest after" (${expiry.hardMaxAgeDays} days) is shorter than ` +
    `"Admit jobs posted within" (${expiry.maxAgeDays} days): a job older than ` +
    `${expiry.hardMaxAgeDays} days would be published and closed again at once. ` +
    `Set it to at least ${expiry.maxAgeDays} days.`
  );
}

/** The expiry settings in force for a category, route defaults and source overrides. */
export function mergedExpiry(
  category: JobSourceCategory,
  routeDefaults: unknown,
  sourcePolicy: unknown
): SourcePolicy['expiry'] {
  return deepMerge(
    deepMerge(categoryDefaults(category), parsePolicyPatch(routeDefaults)),
    parsePolicyPatch(sourcePolicy)
  ).expiry;
}

/** Parse stored overrides, dropping anything that no longer validates. */
export function parsePolicyPatch(value: unknown): SourcePolicyPatch {
  const parsed = sourcePolicyPatchSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : {};
}

export interface LicenceContext {
  legalBasis: JobSourceLegalBasis;
  /** The board's own legal basis, when a board overrides the source's (consent) */
  boardLegalBasis?: JobSourceLegalBasis | null;
  /** Counsel's opinion: public-API jobs may show full text (D13) */
  publicApiFullText: boolean;
}

/**
 * The effective policy for a source (and board): category defaults, then the
 * route's defaults, then the source's overrides, capped by the licence.
 */
export function resolveSourcePolicy(args: {
  category: JobSourceCategory;
  routeDefaults?: unknown;
  sourcePolicy?: unknown;
  licence: LicenceContext;
  /** Settings → ranking → default external weight */
  defaultWeight?: number;
}): SourcePolicy {
  let policy = categoryDefaults(args.category, { defaultWeight: args.defaultWeight });
  policy = deepMerge(policy, parsePolicyPatch(args.routeDefaults));
  policy = deepMerge(policy, parsePolicyPatch(args.sourcePolicy));
  return applyLicenceCaps(policy, args.licence);
}

/**
 * What the legal basis allows, whatever a route or source says (L3, D13).
 * Public careers APIs without the employer's consent: full text only if
 * counsel allows, the apply link untouched, and nothing passed on to Cloud
 * Talent or partners' webhooks. A page that shows a snippet carries no
 * JobPosting markup: Google needs the full description in it.
 */
export function applyLicenceCaps(policy: SourcePolicy, licence: LicenceContext): SourcePolicy {
  const basis = licence.boardLegalBasis ?? licence.legalBasis;
  // A deep copy: the merged policy shares nested objects with the defaults.
  const out = structuredClone(policy);
  if (basis === JobSourceLegalBasis.PUBLIC_CAREERS_API) {
    out.permissions.allowCloudTalent = false;
    out.permissions.clickUrlImmutable = true;
    if (!licence.publicApiFullText) out.permissions.displayFullText = false;
    out.apply.appendParams = undefined;
    out.fanout.kafkaPublic = false;
    out.fanout.cloudTalent = false;
  }
  if (!out.permissions.displayFullText) out.permissions.allowJobPostingMarkup = false;
  if (!out.permissions.allowIndexing) {
    if (out.seo.mode === JobSeoMode.INDEX_MARKUP || out.seo.mode === JobSeoMode.INDEX_NO_MARKUP) {
      out.seo.mode = JobSeoMode.NOINDEX;
    }
    out.fanout.indexNow = false;
  }
  if (!out.permissions.allowJobPostingMarkup && out.seo.mode === JobSeoMode.INDEX_MARKUP) {
    out.seo.mode = JobSeoMode.INDEX_NO_MARKUP;
  }
  if (out.permissions.clickUrlImmutable) out.apply.appendParams = undefined;
  if (!out.permissions.allowAlerts) {
    out.surfaces.alerts = false;
    out.fanout.alerts = 'off';
  }
  if (!out.permissions.allowRecommendations) {
    out.surfaces.recommendations = false;
    out.fanout.matchDigest = 'off';
  }
  if (!out.permissions.allowSyndicationFeeds) out.surfaces.rssFeeds = false;
  if (!out.permissions.allowCloudTalent) out.fanout.cloudTalent = false;
  return out;
}

/** When a scope reading at this cadence counts as silent: the policy's hours, or max(3 × cadence, 12 h). */
export function silentAfterHours(policy: SourcePolicy, cadenceMinutes: number): number {
  if (policy.expiry.staleFuseHours) return policy.expiry.staleFuseHours;
  return Math.max((3 * cadenceMinutes) / 60, 12);
}
