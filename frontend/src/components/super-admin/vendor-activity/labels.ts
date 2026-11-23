/**
 * Words for the super-admin vendor activity views (22 Nov 2026): request
 * statuses, where an accepted request stands in the hire follow-up, and where
 * an employer connect came from.
 */
import type { VendorLeadStatus } from '@/services/vendor.service';
import type {
  SaActivityRequest,
  SaConnectSource,
  SaFollowUpState,
} from '@/services/super-admin-vendors.service';

type BadgeVariant = 'success' | 'warning' | 'error' | 'info' | 'neutral' | 'secondary' | 'accent';

export const REQUEST_STATUSES: readonly VendorLeadStatus[] = [
  'PENDING',
  'RESPONDED',
  'ACCEPTED',
  'DECLINED',
  'EXPIRED',
];

export const REQUEST_STATUS_LABELS: Record<VendorLeadStatus, string> = {
  PENDING: 'Waiting for the vendor',
  RESPONDED: 'Vendor replied',
  ACCEPTED: 'Accepted',
  DECLINED: 'Declined',
  EXPIRED: 'Expired unanswered',
};

export const REQUEST_STATUS_VARIANTS: Record<VendorLeadStatus, BadgeVariant> = {
  PENDING: 'warning',
  RESPONDED: 'info',
  ACCEPTED: 'success',
  DECLINED: 'error',
  EXPIRED: 'neutral',
};

/** In the funnel's order: not asked, open, then the answers */
export const FOLLOW_UP_STATES: readonly SaFollowUpState[] = [
  'NOT_ASKED',
  'WAITING',
  'NOT_YET',
  'NO_FINAL_ANSWER',
  'HIRED',
  'NOT_HIRED',
  'HIRE_REMOVED',
];

export const FOLLOW_UP_LABELS: Record<SaFollowUpState, string> = {
  NOT_ASKED: 'Not asked yet',
  WAITING: 'Asked, no answer',
  NOT_YET: 'Said “not yet”',
  NO_FINAL_ANSWER: 'Asked 3 times, no final answer',
  HIRED: 'Hired through them',
  NOT_HIRED: 'Not hired',
  HIRE_REMOVED: 'Hire removed by staff',
};

/** What each state means, for its tooltip and the filter */
export const FOLLOW_UP_HINTS: Record<SaFollowUpState, string> = {
  NOT_ASKED: 'Accepted; “Did you hire through them?” goes out a month after the vendor accepts.',
  WAITING: 'The employer was asked and hasn’t answered. It isn’t sent again.',
  NOT_YET: 'The employer answered “not yet”; they’re asked again a month later.',
  NO_FINAL_ANSWER: 'Asked the most times (3) without a hired or not-hired answer.',
  HIRED: 'The employer hired through the vendor: a placement on the vendor’s profile.',
  NOT_HIRED: 'The employer didn’t hire through the vendor.',
  HIRE_REMOVED: 'The employer said hired, and Hire Adda staff removed it as fake or mistaken.',
};

export const FOLLOW_UP_VARIANTS: Record<SaFollowUpState, BadgeVariant> = {
  NOT_ASKED: 'neutral',
  WAITING: 'warning',
  NOT_YET: 'info',
  NO_FINAL_ANSWER: 'neutral',
  HIRED: 'success',
  NOT_HIRED: 'secondary',
  HIRE_REMOVED: 'error',
};

export const CONNECT_SOURCES: readonly SaConnectSource[] = ['MARKETPLACE', 'JOB_BOARD', 'BACKFILL'];

export const CONNECT_SOURCE_LABELS: Record<SaConnectSource, string> = {
  MARKETPLACE: 'Find Employers',
  JOB_BOARD: 'Job board',
  BACKFILL: 'Job-board reveal before 22 Nov 2026',
};

export function connectSourceLabel(source: string): string {
  return CONNECT_SOURCE_LABELS[source as SaConnectSource] ?? source;
}

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/** The follow-up of one request, with its dates: "Asked 2 times, last 3 Dec 2026" */
export function followUpDetail(r: SaActivityRequest): string | null {
  switch (r.followUp) {
    case null:
      return null;
    case 'NOT_ASKED':
      return r.followUpAt ? `First ask ${day(r.followUpAt)}` : 'First ask a month after accepting';
    case 'WAITING':
    case 'NO_FINAL_ANSWER':
      return r.followUpSentAt
        ? `Asked ${r.followUpCount} time${r.followUpCount === 1 ? '' : 's'}, last ${day(r.followUpSentAt)}`
        : null;
    case 'NOT_YET':
      return r.followUpAt ? `Next ask ${day(r.followUpAt)}` : null;
    case 'HIRED':
    case 'NOT_HIRED':
    case 'HIRE_REMOVED':
      return r.hireOutcomeAt ? `Answered ${day(r.hireOutcomeAt)}` : null;
    default:
      return null;
  }
}

/** A person's name, or their email when they have none */
export function personName(p: {
  email: string;
  firstName?: string | null;
  lastName?: string | null;
}): string {
  return [p.firstName, p.lastName].filter(Boolean).join(' ').trim() || p.email;
}

/** The activity page with filters set: `?tab=requests&vendor=…` */
export function activityHref(
  tab: 'requests' | 'connects',
  params: Record<string, string | undefined> = {},
): string {
  const search = new URLSearchParams({ tab });
  for (const [key, value] of Object.entries(params)) if (value) search.set(key, value);
  return `/super-admin/vendors/activity?${search.toString()}`;
}
