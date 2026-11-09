/**
 * What a job's live time costs (9 Nov 2026).
 *
 * A job credit (JOB_POST, from a job-posting plan) pays for one period of the
 * job being live: the plan's job validity (feature.job_validity: Free 7 days,
 * Standard 15, Premium 30) from when it was paid. The job keeps when its
 * credit was spent (JobPost.jobCreditAt) and until when it pays for
 * (JobPost.paidUntil, null: the plan sets no limit), with the application
 * limit that came with it (JobPost.applicationCap).
 *
 * - Posting a job (POST /jobs) spends one, as it always did.
 * - Going live again (publishing a draft, reopening a closed or expired job,
 *   or scheduling a draft to publish) is free inside the paid period and
 *   spends a new credit outside it, starting a new period on the current
 *   plan: its validity, boosts and application limit. Before, only posting
 *   took a credit, so a copy or an old job went live for nothing.
 * - Edits can't push the expiry past the paid period, and change the boosts
 *   (Featured, Premium, Urgent) and the number of locations only as the plan
 *   allows, as posting does.
 * - Staff posting or reopening a job grant the period instead (job.service).
 */
import { UrgencyLevel } from '@prisma/client';
import { AppError } from '../middleware/error';
import { consumeResource, getActiveEntitlementsForUser } from './entitlement.service';

/** What the employer's active plans allow a job. */
export interface JobPlanRules {
  /** feature.job_post: a job-posting plan */
  canPost: boolean;
  /** Days a job credit keeps a job live (feature.job_validity); null: no limit */
  validityDays: number | null;
  /** Locations a job may list, the main one included (feature.job_locations); null: no limit */
  locationsCap: number | null;
  /** feature.urgent_hiring_badge */
  urgentBadge: boolean;
  /** Featured: feature.top_listing_boost */
  featured: boolean;
  /** Premium: feature.top_search_visibility */
  premium: boolean;
  /** Applications per job (feature.applications); null: no limit */
  applicationCap: number | null;
}

/** The rules of the employer's active plans (the highest limit of each). */
export async function jobPlanRules(userId: string): Promise<JobPlanRules> {
  const snapshot = await getActiveEntitlementsForUser(userId);
  const features = snapshot.entitlements.flatMap((e) => e.features);
  const maxLimitOf = (key: string): number | null =>
    features
      .filter((f) => f.key === key && f.included && f.countableLimit !== null)
      .reduce<number | null>((max, f) => {
        const limit = f.countableLimit ?? 0;
        return max == null ? limit : Math.max(max, limit);
      }, null);
  return {
    canPost: Boolean(snapshot.features['feature.job_post']),
    validityDays: maxLimitOf('feature.job_validity'),
    locationsCap: maxLimitOf('feature.job_locations'),
    urgentBadge: Boolean(snapshot.features['feature.urgent_hiring_badge']),
    featured: Boolean(snapshot.features['feature.top_listing_boost']),
    premium: Boolean(snapshot.features['feature.top_search_visibility']),
    applicationCap: snapshot.features['feature.unlimited_applications']
      ? null
      : maxLimitOf('feature.applications'),
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Until when a credit spent at `from` keeps a job live (null: no limit). */
export function paidPeriodEnd(rules: Pick<JobPlanRules, 'validityDays'>, from: Date): Date | null {
  return rules.validityDays !== null
    ? new Date(from.getTime() + rules.validityDays * DAY_MS)
    : null;
}

/** Whether the job's paid period is running: paid for, and not past its end. */
export function withinPaidPeriod(
  job: { jobCreditAt: Date | null; paidUntil: Date | null },
  now: Date = new Date()
): boolean {
  return job.jobCreditAt !== null && (job.paidUntil === null || job.paidUntil > now);
}

/**
 * An expiry as the paid period allows. Past the period's end it is the end;
 * cleared, it is the end too (or none, when the period has none). Undefined
 * (not being changed, or unreadable) stays undefined.
 */
export function clampExpiry(
  requested: string | Date | null | undefined,
  limit: Date | null
): Date | null | undefined {
  if (requested === undefined) return undefined;
  if (requested === null || requested === '') return limit;
  const date = new Date(requested);
  if (Number.isNaN(date.getTime())) return undefined;
  return limit && date > limit ? limit : date;
}

const NO_CREDIT =
  "Putting this job live uses 1 job credit (its paid time has ended, or it's a copy that hasn't been paid for), and none are available on your plan. Buy a job plan to continue.";

/**
 * Spend a job credit to put this job live again, as posting one does. 402
 * JOB_CREDIT_REQUIRED without a job-posting plan or a credit left; nothing
 * is changed then.
 */
export async function spendJobCredit(
  userId: string,
  rules: Pick<JobPlanRules, 'canPost'>,
  job: { id: string; title: string }
): Promise<void> {
  if (!rules.canPost) throw new AppError(NO_CREDIT, 402, 'JOB_CREDIT_REQUIRED');
  try {
    await consumeResource({
      userId,
      unit: 'JOB_POST',
      amount: 1,
      refType: 'JOB_POST',
      refId: job.id,
      notes: `Job live again: ${job.title}`,
    });
  } catch (err) {
    if ((err as { statusCode?: number }).statusCode === 402) {
      throw new AppError(NO_CREDIT, 402, 'JOB_CREDIT_REQUIRED');
    }
    throw err;
  }
}

const isUrgent = (level: unknown) =>
  level === UrgencyLevel.URGENT || level === UrgencyLevel.IMMEDIATE;

/** The locations error posting gives, for `cap` locations. */
export function locationsLimitError(cap: number): AppError {
  return new AppError(
    `Your current plan allows ${cap} location${cap === 1 ? '' : 's'} per job. Upgrade to post jobs in more locations.`,
    402,
    'LOCATIONS_LIMIT_EXCEEDED'
  );
}

/**
 * An employer's edit to a job, as their plan allows (posting checks the same).
 * Mutates `data`:
 * - Featured and Premium turn on only with the plan's boosts (turning one off
 *   is always fine; one the job already has stays);
 * - the Urgent badge is set only with the plan's (else Normal);
 * - more locations than the plan allows are refused (402), unless the job
 *   already lists that many.
 */
export function applyPlanToEdit(
  data: Record<string, unknown>,
  job: {
    isFeatured: boolean;
    isPremium: boolean;
    urgencyLevel: UrgencyLevel | null;
    additionalLocations: string[];
  },
  rules: JobPlanRules
): void {
  if (data.isFeatured === true && !job.isFeatured && !rules.featured) delete data.isFeatured;
  if (data.isPremium === true && !job.isPremium && !rules.premium) delete data.isPremium;
  if (isUrgent(data.urgencyLevel) && data.urgencyLevel !== job.urgencyLevel && !rules.urgentBadge) {
    data.urgencyLevel = UrgencyLevel.NORMAL;
  }
  if (Array.isArray(data.additionalLocations) && rules.locationsCap !== null) {
    const total = 1 + data.additionalLocations.length;
    const had = 1 + job.additionalLocations.length;
    if (total > rules.locationsCap && total > had) throw locationsLimitError(rules.locationsCap);
  }
}

/**
 * A job going live on a new credit: the new period's plan decides its boosts,
 * badge and locations, as posting does. Mutates `data`; refuses (402) more
 * locations than the plan allows.
 */
export function applyPlanToRepost(
  data: Record<string, unknown>,
  job: { urgencyLevel: UrgencyLevel | null; additionalLocations: string[] },
  rules: JobPlanRules
): void {
  data.isFeatured = rules.featured;
  data.isPremium = rules.premium;
  if (isUrgent(data.urgencyLevel ?? job.urgencyLevel) && !rules.urgentBadge) {
    data.urgencyLevel = UrgencyLevel.NORMAL;
  }
  const additional = Array.isArray(data.additionalLocations)
    ? data.additionalLocations.length
    : job.additionalLocations.length;
  if (rules.locationsCap !== null && 1 + additional > rules.locationsCap) {
    throw locationsLimitError(rules.locationsCap);
  }
}

/**
 * The application limit for a job: what its paid period recorded, or the
 * poster's current plan, whichever is higher (an upgrade raises it; a lapsed
 * or smaller plan doesn't lower it). Null: no limit.
 */
export function effectiveApplicationCap(
  recorded: number | null,
  current: { unlimited: boolean; cap: number | null }
): number | null {
  if (current.unlimited) return null;
  if (recorded === null && current.cap === null) return null;
  return Math.max(recorded ?? 0, current.cap ?? 0);
}

/**
 * Staff putting a job live (a super admin's edit or moderation) grant its
 * paid period when none is running, without a credit: until the expiry they
 * set, or the job's own if it's still ahead, or with no end. The fields to
 * set; none while a period is running.
 */
export function staffGrantPatch(
  job: { jobCreditAt: Date | null; paidUntil: Date | null; expiresAt: Date | null },
  requestedExpiry?: string | Date | null,
  now: Date = new Date()
): { jobCreditAt?: Date; paidUntil?: Date | null } {
  if (withinPaidPeriod(job, now)) return {};
  const requested = requestedExpiry ? new Date(requestedExpiry) : null;
  const paidUntil =
    requested && !Number.isNaN(requested.getTime())
      ? requested
      : job.expiresAt && job.expiresAt > now
        ? job.expiresAt
        : null;
  return { jobCreditAt: now, paidUntil };
}
