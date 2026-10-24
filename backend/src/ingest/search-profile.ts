import { JobOrigin, type JobSourceCategory, type JobSourceLegalBasis } from '@prisma/client';
import { resolveSourcePolicy, type SourcePolicy } from './policy/source-policy';

/**
 * What a job's search document carries about where it may appear and how it
 * ranks (free-routes §3.6, §3.8; task 1.9). Native jobs appear everywhere at
 * full weight. External jobs carry their source's ranking weight (0.6 by
 * default; a pin's weight replaces it), only the surfaces their source's
 * policy and licence allow ("alerts" also decides whether job alerts and
 * digests may include them), and the source's attribution copy.
 */

export const SEARCH_SURFACES = [
  'homepage',
  'trending',
  'related',
  'landingCounts',
  'companyPages',
  'rssFeeds',
  'recommendations',
  'alerts',
  // Digests: the recommendation/match digest and the followed-companies digest.
  'matchDigest',
  'followerDigest',
] as const;
export type SearchSurface = (typeof SEARCH_SURFACES)[number];

export interface JobAttribution {
  /** On job cards: "Company site", "via TeamLease", "Official notice" */
  cardLabel: string;
  /** On the job page */
  detailLine: string;
  /** The apply button */
  ctaLabel: string;
  rel: string;
  sourceName: string;
  linkUrl: string | null;
  logoUrl: string | null;
  /** The licence's minimum logo size [width, height] in px (Adzuna: 116×23) */
  minLogoPx: [number, number] | null;
  destinationHost: string | null;
}

export interface JobSearchProfile {
  origin: JobOrigin;
  sourceKey: string | null;
  rankWeight: number;
  surfaces: SearchSurface[];
  alertEligible: boolean;
  attribution: JobAttribution | null;
}

export interface ProfileInput {
  origin?: JobOrigin | null;
  externalApplyUrl?: string | null;
  /** The original posting date, for an external job's alert freshness */
  sourcePostedAt?: Date | string | null;
  company?: { companyName?: string | null } | null;
  source?: {
    key: string;
    displayName?: string;
    category: JobSourceCategory;
    legalBasis: JobSourceLegalBasis;
    policy: unknown;
    route: { defaults: unknown };
  } | null;
  externalLink?: {
    pinned: boolean;
    pinWeight: number | null;
    firstSeenAt?: Date | string | null;
    board?: { legalBasis: JobSourceLegalBasis | null } | null;
  } | null;
}

/** How far before its first sighting an external job may have been posted and still alert. */
export const ALERT_FRESH_DAYS = 3;

/**
 * Job alerts take an external job only if it was new when Hire Adda first saw
 * it (master §8 row 19): posted at most three days before. A board found
 * today lists months of jobs at once; they belong in search, not in alerts.
 * A job whose source gives no date counts as fresh.
 */
export function freshWhenListed(
  job: Pick<ProfileInput, 'sourcePostedAt' | 'externalLink'>
): boolean {
  const posted = job.sourcePostedAt ? new Date(job.sourcePostedAt).getTime() : NaN;
  const seen = job.externalLink?.firstSeenAt
    ? new Date(job.externalLink.firstSeenAt).getTime()
    : NaN;
  if (Number.isNaN(posted) || Number.isNaN(seen)) return true;
  return seen - posted <= ALERT_FRESH_DAYS * 86_400_000;
}

const NATIVE: JobSearchProfile = {
  origin: JobOrigin.NATIVE,
  sourceKey: null,
  rankWeight: 1,
  surfaces: [...SEARCH_SURFACES],
  alertEligible: true,
  attribution: null,
};

function hostOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

/** Fill an attribution template's {company}, {source} and {destinationHost}. */
function fill(
  template: string,
  vars: { company: string; source: string; destinationHost: string }
): string {
  return template
    .replace(/\{company\}/g, vars.company)
    .replace(/\{source\}/g, vars.source)
    .replace(/\{destinationHost\}/g, vars.destinationHost);
}

/** What the job alone doesn't carry: Settings → ranking → default external weight. */
export interface ProfileOptions {
  defaultWeight?: number;
}

/** An external job's effective source policy (route defaults, source policy, licence). */
export function sourcePolicyOf(job: ProfileInput, opts: ProfileOptions = {}): SourcePolicy | null {
  if (job.origin !== JobOrigin.EXTERNAL || !job.source) return null;
  return resolveSourcePolicy({
    defaultWeight: opts.defaultWeight,
    category: job.source.category,
    routeDefaults: job.source.route.defaults,
    sourcePolicy: job.source.policy,
    licence: {
      legalBasis: job.source.legalBasis,
      boardLegalBasis: job.externalLink?.board?.legalBasis ?? null,
      publicApiFullText: false,
    },
  });
}

export function searchProfileFor(job: ProfileInput, opts: ProfileOptions = {}): JobSearchProfile {
  if (job.origin !== JobOrigin.EXTERNAL) return NATIVE;
  const policy = sourcePolicyOf(job, opts);
  if (!job.source || !policy) {
    return {
      origin: JobOrigin.EXTERNAL,
      sourceKey: null,
      rankWeight: opts.defaultWeight ?? 0.6,
      surfaces: [],
      alertEligible: false,
      attribution: null,
    };
  }
  const allowed: Record<SearchSurface, boolean> = {
    homepage: policy.surfaces.homepage,
    trending: policy.surfaces.trending,
    related: policy.surfaces.related,
    landingCounts: policy.surfaces.landingCounts,
    companyPages: policy.surfaces.companyPages,
    rssFeeds: policy.surfaces.rssFeeds && policy.permissions.allowSyndicationFeeds,
    recommendations: policy.surfaces.recommendations && policy.permissions.allowRecommendations,
    alerts:
      policy.surfaces.alerts && policy.permissions.allowAlerts && policy.fanout.alerts !== 'off',
    matchDigest:
      policy.surfaces.recommendations &&
      policy.permissions.allowRecommendations &&
      policy.fanout.matchDigest !== 'off',
    followerDigest: policy.fanout.followers !== 'off',
  };
  const surfaces = SEARCH_SURFACES.filter((s) => allowed[s]);
  const pin = job.externalLink?.pinned ? job.externalLink.pinWeight : null;
  const destinationHost = hostOf(job.externalApplyUrl);
  const vars = {
    company: job.company?.companyName || 'the employer',
    source: job.source.displayName ?? job.source.key,
    destinationHost: destinationHost ?? "the employer's site",
  };
  return {
    origin: JobOrigin.EXTERNAL,
    sourceKey: job.source.key,
    rankWeight: Math.round((pin ?? policy.ranking.weight) * 1000) / 1000,
    surfaces,
    alertEligible: allowed.alerts && freshWhenListed(job),
    attribution: {
      cardLabel: fill(policy.attribution.cardLabel, vars),
      detailLine: fill(policy.attribution.detailLine, vars),
      ctaLabel: fill(policy.attribution.ctaLabel, vars),
      rel: policy.attribution.rel,
      sourceName: vars.source,
      linkUrl: policy.attribution.linkUrl ?? null,
      logoUrl: policy.attribution.logoUrl ?? null,
      minLogoPx: policy.attribution.minLogoPx ?? null,
      destinationHost,
    },
  };
}
