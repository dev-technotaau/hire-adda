/**
 * Where an accepted hiring request stands in the hire follow-up ("Did you hire
 * through them?"), for the super-admin vendor views (22 Nov 2026).
 *
 * The follow-up exists only for ACCEPTED requests (vendor.service):
 *   - accepting sets `followUpAt` a month on (`respondToLead`);
 *   - the daily job asks when it is due, clears `followUpAt`, stamps
 *     `followUpSentAt` and counts the ask (`sendHireFollowUps`);
 *   - the employer answers hired or not hired (final), or "not yet", which
 *     sets `followUpAt` a month on again while fewer than MAX_FOLLOW_UPS asks
 *     were sent (`recordHireOutcome`);
 *   - staff can remove a hire (`hireVoidedAt`).
 * An ask the employer never answers stays open: it isn't sent again.
 *
 * The seven states below cover every accepted request exactly once, so the
 * counts of FOLLOW_UP_WHERE add up to the accepted total.
 */
import { VendorHireOutcome, VendorLeadStatus, type Prisma } from '@prisma/client';

/** "Did you hire through them?" is asked at most this many times for one request. */
export const MAX_FOLLOW_UPS = 3;

export const FOLLOW_UP_STATES = [
  /** Accepted; the first ask is still to come */
  'NOT_ASKED',
  /** Asked; no answer yet */
  'WAITING',
  /** Answered "not yet"; asked again later */
  'NOT_YET',
  /** Asked the most times without a hired or not-hired answer; not asked again */
  'NO_FINAL_ANSWER',
  /** Answered "yes, we hired", and it counts for the vendor */
  'HIRED',
  /** Answered "yes", then removed by Hire Adda staff (fake or mistaken) */
  'HIRE_REMOVED',
  /** Answered "no" */
  'NOT_HIRED',
] as const;

export type FollowUpState = (typeof FOLLOW_UP_STATES)[number];

export function isFollowUpState(value: unknown): value is FollowUpState {
  return typeof value === 'string' && (FOLLOW_UP_STATES as readonly string[]).includes(value);
}

/** The request fields the follow-up state reads */
export interface FollowUpFields {
  status: VendorLeadStatus | string;
  hireOutcome: VendorHireOutcome | string | null;
  hireVoidedAt: Date | string | null;
  followUpSentAt: Date | string | null;
  followUpAt: Date | string | null;
  followUpCount: number;
}

/** Where a request stands in the follow-up; null when it wasn't accepted (no follow-up). */
export function followUpStateOf(lead: FollowUpFields): FollowUpState | null {
  if (lead.status !== VendorLeadStatus.ACCEPTED) return null;
  if (lead.hireOutcome === VendorHireOutcome.HIRED) {
    return lead.hireVoidedAt ? 'HIRE_REMOVED' : 'HIRED';
  }
  if (lead.hireOutcome === VendorHireOutcome.NOT_HIRED) return 'NOT_HIRED';
  if (!lead.followUpSentAt) return 'NOT_ASKED';
  if (lead.followUpAt) return 'NOT_YET';
  return lead.followUpCount >= MAX_FOLLOW_UPS ? 'NO_FINAL_ANSWER' : 'WAITING';
}

const ACCEPTED = { status: VendorLeadStatus.ACCEPTED };
const NO_ANSWER = { ...ACCEPTED, hireOutcome: null };

/** Each state as a Prisma filter: the same rules as `followUpStateOf` */
export const FOLLOW_UP_WHERE: Record<FollowUpState, Prisma.VendorLeadWhereInput> = {
  NOT_ASKED: { ...NO_ANSWER, followUpSentAt: null },
  WAITING: {
    ...NO_ANSWER,
    followUpSentAt: { not: null },
    followUpAt: null,
    followUpCount: { lt: MAX_FOLLOW_UPS },
  },
  NOT_YET: { ...NO_ANSWER, followUpSentAt: { not: null }, followUpAt: { not: null } },
  NO_FINAL_ANSWER: {
    ...NO_ANSWER,
    followUpSentAt: { not: null },
    followUpAt: null,
    followUpCount: { gte: MAX_FOLLOW_UPS },
  },
  HIRED: { ...ACCEPTED, hireOutcome: VendorHireOutcome.HIRED, hireVoidedAt: null },
  HIRE_REMOVED: {
    ...ACCEPTED,
    hireOutcome: VendorHireOutcome.HIRED,
    hireVoidedAt: { not: null },
  },
  NOT_HIRED: { ...ACCEPTED, hireOutcome: VendorHireOutcome.NOT_HIRED },
};

/** The follow-up of a set of requests, as numbers */
export interface FollowUpFunnel {
  /** Accepted requests: the ones the follow-up covers */
  accepted: number;
  /** How many are in each state (they add up to `accepted`) */
  counts: Record<FollowUpState, number>;
  /** Asked at least once, or answered before being asked */
  asked: number;
  /** A hired or not-hired answer (a removed hire included) */
  answered: number;
  /** Counted hires out of hired-or-not answers (removed hires left out); null before any */
  hireRate: number | null;
}

/** The funnel from each state's count */
export function funnelFromCounts(counts: Record<FollowUpState, number>): FollowUpFunnel {
  const accepted = FOLLOW_UP_STATES.reduce((sum, s) => sum + counts[s], 0);
  const answered = counts.HIRED + counts.HIRE_REMOVED + counts.NOT_HIRED;
  const decided = counts.HIRED + counts.NOT_HIRED;
  return {
    accepted,
    counts,
    asked: accepted - counts.NOT_ASKED,
    answered,
    hireRate: decided > 0 ? counts.HIRED / decided : null,
  };
}
