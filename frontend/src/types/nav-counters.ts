/**
 * The dashboard sidebar's counters: GET /nav/counters (backend
 * services/nav-counters.service.ts, where the keys are defined and every
 * count is explained). Here: what each counts, worded for the badge's
 * screen-reader text and tooltip, and its tone.
 */

export type NavCounterKey =
  // Staff
  | 'verifications'
  | 'gstRechecksDue'
  | 'jobsToReview'
  | 'companyClaims'
  | 'companyIntegrity'
  | 'reviewsToModerate'
  | 'reviewReports'
  | 'suggestionsToReview'
  | 'assistedHiring'
  | 'supportTickets'
  | 'hiringEnquiries'
  | 'contactMessages'
  | 'refundRequests'
  | 'refundsPending'
  | 'disputes'
  | 'quoteRequests'
  | 'fraudFlags'
  | 'failedWebhooks'
  | 'auditAlerts'
  | 'analyticsAlerts'
  | 'xjSourcesFailing'
  | 'xjBoardsToReview'
  | 'xjConnectRequests'
  | 'xjSuspectRuns'
  | 'xjQuarantine'
  | 'xjCompanyReview'
  | 'xjDuplicates'
  | 'xjOptOutRequests'
  | 'xjGovFlags'
  | 'xjReports'
  | 'communityReports'
  | 'communityScheduleProblems'
  // Candidates and employers
  | 'myTicketsAwaitingReply'
  | 'myVerificationChanges'
  | 'myPlansExpiring'
  // Candidates
  | 'applicationUpdates'
  | 'savedJobsClosingSoon'
  | 'connectRequestsPending'
  // Employers
  | 'newApplications'
  | 'jobsExpiringSoon'
  | 'assistedHiringDelivered'
  | 'vendorLeadsPending'
  | 'vendorHireFollowUps'
  | 'subscriptionsHalted';

/** Only the counters the signed-in user may see; one that couldn't be counted is absent. */
export type NavCounts = Partial<Record<NavCounterKey, number>>;

export interface NavCountersPayload {
  counts: NavCounts;
  generatedAt: string;
}

/**
 * `attention`: work waiting on the viewer (amber, like the team requests
 * badge). `info`: something new to look at (the brand colour, like the
 * unread notification badges).
 */
export type NavCounterTone = 'attention' | 'info';

/** "1 thing" / "2 things" */
const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export const NAV_COUNTER_META: Record<
  NavCounterKey,
  { label: (count: number) => string; tone: NavCounterTone }
> = {
  verifications: {
    label: (c) => `${n(c, 'verification', 'verifications')} to review`,
    tone: 'attention',
  },
  gstRechecksDue: {
    label: (c) => `${n(c, 'verified GSTIN', 'verified GSTINs')} due a re-check`,
    tone: 'attention',
  },
  jobsToReview: {
    label: (c) => `${n(c, 'job', 'jobs')} waiting for review`,
    tone: 'attention',
  },
  companyClaims: {
    label: (c) => `${n(c, 'company claim', 'company claims')} to decide`,
    tone: 'attention',
  },
  companyIntegrity: {
    label: (c) => `${n(c, 'company identity case', 'company identity cases')} to check`,
    tone: 'attention',
  },
  reviewsToModerate: {
    label: (c) => `${n(c, 'company review', 'company reviews')} to moderate`,
    tone: 'attention',
  },
  reviewReports: {
    label: (c) => `${n(c, 'report', 'reports')} about company reviews`,
    tone: 'attention',
  },
  suggestionsToReview: {
    label: (c) => `${n(c, 'value people added', 'values people added')} waiting for review`,
    tone: 'attention',
  },
  assistedHiring: {
    label: (c) =>
      `${n(c, 'assisted hiring request', 'assisted hiring requests')} unclaimed or overdue`,
    tone: 'attention',
  },
  supportTickets: { label: (c) => `${n(c, 'ticket', 'tickets')} to answer`, tone: 'attention' },
  hiringEnquiries: { label: (c) => n(c, 'new enquiry', 'new enquiries'), tone: 'attention' },
  contactMessages: { label: (c) => n(c, 'unread message', 'unread messages'), tone: 'attention' },
  refundRequests: {
    label: (c) => `${n(c, 'refund request', 'refund requests')} to review`,
    tone: 'attention',
  },
  refundsPending: {
    label: (c) => `${n(c, 'refund', 'refunds')} not settled yet`,
    tone: 'attention',
  },
  disputes: { label: (c) => `${n(c, 'dispute', 'disputes')} open`, tone: 'attention' },
  quoteRequests: {
    label: (c) => n(c, 'new quote request', 'new quote requests'),
    tone: 'attention',
  },
  fraudFlags: {
    label: (c) => `${n(c, 'high-risk flag', 'high-risk flags')} to review`,
    tone: 'attention',
  },
  failedWebhooks: {
    label: (c) => n(c, 'failed payment webhook', 'failed payment webhooks'),
    tone: 'attention',
  },
  auditAlerts: {
    label: (c) => n(c, 'unread audit alert', 'unread audit alerts'),
    tone: 'attention',
  },
  analyticsAlerts: {
    label: (c) => `${n(c, 'analytics alert', 'analytics alerts')} needing attention`,
    tone: 'attention',
  },
  xjSourcesFailing: { label: (c) => n(c, 'source failing', 'sources failing'), tone: 'attention' },
  xjBoardsToReview: {
    label: (c) => `${n(c, 'board', 'boards')} to review`,
    tone: 'attention',
  },
  xjConnectRequests: {
    label: (c) => n(c, 'connect request', 'connect requests'),
    tone: 'attention',
  },
  xjSuspectRuns: {
    label: (c) => `${n(c, 'held run', 'held runs')} to confirm or reject`,
    tone: 'attention',
  },
  xjQuarantine: { label: (c) => `${n(c, 'job', 'jobs')} in quarantine`, tone: 'attention' },
  xjCompanyReview: {
    label: (c) => `${n(c, 'job', 'jobs')} waiting for a company check`,
    tone: 'attention',
  },
  xjDuplicates: {
    label: (c) => `${n(c, 'duplicate group', 'duplicate groups')} to review`,
    tone: 'attention',
  },
  xjOptOutRequests: {
    label: (c) => n(c, 'opt-out request', 'opt-out requests'),
    tone: 'attention',
  },
  xjGovFlags: {
    label: (c) => `${n(c, 'flagged notice', 'flagged notices')} to check`,
    tone: 'attention',
  },
  xjReports: { label: (c) => n(c, 'open report', 'open reports'), tone: 'attention' },
  communityReports: {
    label: (c) => n(c, 'open report', 'open reports'),
    tone: 'attention',
  },
  communityScheduleProblems: {
    label: (c) =>
      `${n(c, 'scheduled post', 'scheduled posts')} that couldn’t be published or missed ${
        c === 1 ? 'its' : 'their'
      } time`,
    tone: 'attention',
  },
  myTicketsAwaitingReply: {
    label: (c) => `${n(c, 'ticket', 'tickets')} waiting for your reply`,
    tone: 'attention',
  },
  myVerificationChanges: {
    label: (c) => `${n(c, 'verification', 'verifications')} sent back for changes`,
    tone: 'attention',
  },
  myPlansExpiring: {
    label: (c) => `${n(c, 'plan', 'plans')} ending within a week`,
    tone: 'attention',
  },
  applicationUpdates: {
    label: (c) => n(c, 'application update', 'application updates'),
    tone: 'info',
  },
  savedJobsClosingSoon: {
    label: (c) => `${n(c, 'saved job', 'saved jobs')} closing within 3 days`,
    tone: 'attention',
  },
  connectRequestsPending: {
    label: (c) => `${n(c, 'employer', 'employers')} asking to connect`,
    tone: 'attention',
  },
  newApplications: { label: (c) => n(c, 'new application', 'new applications'), tone: 'info' },
  jobsExpiringSoon: {
    label: (c) => `${n(c, 'job', 'jobs')} expiring within 3 days`,
    tone: 'attention',
  },
  assistedHiringDelivered: {
    label: (c) => `${n(c, 'shortlist', 'shortlists')} delivered to review`,
    tone: 'info',
  },
  vendorLeadsPending: {
    label: (c) => `${n(c, 'lead', 'leads')} waiting for your answer`,
    tone: 'attention',
  },
  vendorHireFollowUps: {
    label: (c) => `${n(c, 'request', 'requests')} asking whether you hired`,
    tone: 'attention',
  },
  subscriptionsHalted: {
    label: (c) => `${n(c, 'subscription', 'subscriptions')} halted: payment needed`,
    tone: 'attention',
  },
};
