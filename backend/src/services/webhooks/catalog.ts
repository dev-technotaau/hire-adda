/**
 * The webhook events (11 Nov 2026): what each one means, what its message's
 * `data` holds, and a sample of it. The settings page, the test sender and
 * the public developer page (/developers/webhooks) all read this list, so a
 * new event is added here once.
 *
 * Every message has the same envelope (see `envelope`):
 *   { id, event, apiVersion, createdAt, timestamp, test, company, data }
 */

import { TEAM_PERMISSIONS, type TeamPermission } from '../../config/team-permissions';

export const WEBHOOK_API_VERSION = '2026-11-11';

export type WebhookEventGroup =
  | 'Jobs'
  | 'Applications'
  | 'Candidates'
  | 'Assisted Hiring'
  | 'Company'
  | 'Platform';

export interface WebhookEventSpec {
  key: string;
  group: WebhookEventGroup;
  label: string;
  description: string;
  /** Staff (platform) endpoints only: no company receives it */
  staffOnly?: boolean;
  /**
   * The team permission whose dashboard shows what the message carries
   * (instead of its group's, GROUP_PERMISSION): needed to subscribe to it,
   * and by the person a URL sends as (services/webhooks/access.ts)
   */
  teamPermission?: TeamPermission | null;
  /** The message's `data` for the sample and the test sender */
  sample: () => Record<string, unknown>;
}

// ── Sample objects (the same shapes services/webhooks/payloads.ts builds) ──

const SAMPLE_COMPANY = { id: 'cmp_8f2a1c', name: 'Acme Technologies Pvt Ltd' };

function sampleJob(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: '3b6c2f0e-6a1d-4f0b-9b8e-2a7c5d1e9f30',
    title: 'Senior Accountant',
    status: 'OPEN',
    type: 'FULL_TIME',
    workMode: 'HYBRID',
    location: 'Pune, Maharashtra',
    locations: ['Pune, Maharashtra'],
    experience: { min: 4, max: 7 },
    salary: { min: 800000, max: 1200000, currency: 'INR', disclosed: true },
    openings: 2,
    reference: 'ACME-1042',
    postedAt: '2026-11-11T05:30:00.000Z',
    expiresAt: '2026-12-11T05:30:00.000Z',
    applicationDeadline: null,
    closedAt: null,
    closedReason: null,
    url: 'https://hireadda.in/jobs/senior-accountant-pune-3b6c2f0e',
    dashboardUrl: 'https://hireadda.in/employer/jobs/3b6c2f0e-6a1d-4f0b-9b8e-2a7c5d1e9f30',
    ...overrides,
  };
}

function sampleCandidate(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'c1f4e7a2-2d3b-4c5e-8f9a-0b1c2d3e4f50',
    name: 'Priya Sharma',
    headline: 'Chartered Accountant · 5 years in audit and taxation',
    currentRole: 'Accountant',
    currentCompany: 'Mehta & Co.',
    location: 'Pune, Maharashtra',
    experienceYears: 5,
    skills: ['Tally', 'GST', 'Audit', 'Excel'],
    contact: { email: 'priya.sharma@example.com', phone: '+91 98765 43210' },
    cv: {
      url: 'https://api.hireadda.in/api/v1/integrations/cv/eyJhIjoiYXBwLTEiLCJlIjoxNzMxNjAwMDAwfQ.sig',
      expiresAt: '2026-11-18T05:30:00.000Z',
    },
    profileUrl: 'https://hireadda.in/employer/candidates/c1f4e7a2-2d3b-4c5e-8f9a-0b1c2d3e4f50',
    ...overrides,
  };
}

function sampleApplication(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: '9a8b7c6d-5e4f-4a3b-2c1d-0e9f8a7b6c5d',
    status: 'APPLIED',
    previousStatus: null,
    source: 'CANDIDATE',
    appliedAt: '2026-11-11T06:02:11.000Z',
    updatedAt: '2026-11-11T06:02:11.000Z',
    rejectionReason: null,
    dashboardUrl:
      'https://hireadda.in/employer/jobs/3b6c2f0e-6a1d-4f0b-9b8e-2a7c5d1e9f30/applications',
    ...overrides,
  };
}

const applicationData = (app: Record<string, unknown> = {}) => ({
  application: sampleApplication(app),
  job: sampleJob(),
  candidate: sampleCandidate(),
});

// ── The events ──

export const WEBHOOK_EVENTS: WebhookEventSpec[] = [
  {
    key: 'job.posted',
    group: 'Jobs',
    label: 'Job posted',
    description:
      'A job went live: posted, published from a draft or on schedule, or approved after review.',
    sample: () => ({ job: sampleJob() }),
  },
  {
    key: 'job.updated',
    group: 'Jobs',
    label: 'Job updated',
    description: 'A job was edited.',
    sample: () => ({ job: sampleJob() }),
  },
  {
    key: 'job.paused',
    group: 'Jobs',
    label: 'Job paused',
    description:
      'A job stopped taking applications for now, while Hire Adda reviews your company. It comes back (job.reopened) when the review ends.',
    sample: () => ({ job: sampleJob({ status: 'PAUSED' }), previousStatus: 'OPEN' }),
  },
  {
    key: 'job.reopened',
    group: 'Jobs',
    label: 'Job reopened',
    description:
      'A job went live again: a closed or expired job reopened by your team, or a job paused during a review.',
    sample: () => ({ job: sampleJob(), previousStatus: 'PAUSED' }),
  },
  {
    key: 'job.closed',
    group: 'Jobs',
    label: 'Job closed',
    description:
      'A job stopped taking applications for good: filled, closed by your team or by Hire Adda, or past its closing date. The reason is in job.closedReason (FILLED, CLOSED_BY_EMPLOYER, CLOSED_BY_ADMIN or DEADLINE).',
    sample: () => ({
      job: sampleJob({
        status: 'CLOSED',
        closedAt: '2026-11-25T09:00:00.000Z',
        closedReason: 'FILLED',
      }),
      reason: 'FILLED',
    }),
  },
  {
    key: 'job.expired',
    group: 'Jobs',
    label: 'Job expired',
    description:
      'A job reached its closing date. It is also sent as job.closed with the reason DEADLINE.',
    sample: () => ({
      job: sampleJob({
        status: 'EXPIRED',
        closedAt: '2026-12-11T05:30:00.000Z',
        closedReason: 'DEADLINE',
      }),
    }),
  },
  {
    key: 'job.review_approved',
    group: 'Jobs',
    label: 'Job approved after review',
    description:
      "Hire Adda approved a job that was waiting for review (a company that isn't verified yet); it is live now.",
    sample: () => ({ job: sampleJob(), review: { decision: 'APPROVED', note: null } }),
  },
  {
    key: 'job.review_rejected',
    group: 'Jobs',
    label: 'Job not approved after review',
    description:
      "Hire Adda didn't approve a job that was waiting for review. It is a draft again; the reason is in review.reason.",
    sample: () => ({
      job: sampleJob({ status: 'DRAFT', postedAt: null }),
      review: {
        decision: 'REJECTED',
        reason: 'The salary range is missing for a role that requires it.',
        creditReturned: true,
      },
    }),
  },
  {
    key: 'application.submitted',
    group: 'Applications',
    label: 'Application submitted',
    description:
      "A candidate applied to one of your jobs. Includes the candidate's details, contact and a CV link (valid 7 days).",
    sample: () => applicationData(),
  },
  {
    key: 'application.status_changed',
    group: 'Applications',
    label: 'Application status changed',
    description:
      'An application moved to another stage: by your team, or the candidate withdrew (status WITHDRAWN).',
    sample: () => applicationData({ status: 'SHORTLISTED', previousStatus: 'APPLIED' }),
  },
  {
    key: 'cv.unlocked',
    group: 'Candidates',
    label: 'CV unlocked',
    description:
      "Your company unlocked a candidate's CV and contact details from the CV database (once per candidate).",
    sample: () => ({
      candidate: sampleCandidate({ cv: null }),
      unlockedBy: { id: 'u_41c2', name: 'Rahul Verma' },
      unlockedAt: '2026-11-11T07:15:00.000Z',
    }),
  },
  {
    key: 'assisted_hiring.profiles_delivered',
    group: 'Assisted Hiring',
    label: 'Assisted Hiring profiles delivered',
    description: "Hire Adda's Assisted Hiring team delivered matched profiles to your company.",
    sample: () => ({
      request: {
        id: 'ah_5d7e',
        reference: 'AH-000123',
        roleTitle: 'Senior Accountant',
        batch: 1,
        dashboardUrl: 'https://hireadda.in/employer/assisted-hiring/ah_5d7e',
      },
      profiles: [
        {
          id: 'mp_1a2b',
          name: 'Priya Sharma',
          headline: 'Chartered Accountant',
          experience: '5 years',
          location: 'Pune',
          currentCompany: 'Mehta & Co.',
          skills: ['Tally', 'GST', 'Audit'],
          noticePeriod: '30 days',
          expectedCtc: '₹11 lakh',
          contact: { email: 'priya.sharma@example.com', phone: '+91 98765 43210' },
          notes: 'Strong GST experience; can join in a month.',
        },
      ],
      count: 1,
    }),
  },
  {
    key: 'company.profile_updated',
    group: 'Company',
    label: 'Company profile updated',
    description: "Someone on your team saved the company's profile.",
    sample: () => ({
      company: {
        ...SAMPLE_COMPANY,
        slug: 'acme-technologies',
        isVerified: true,
        url: 'https://hireadda.in/companies/acme-technologies',
      },
      updatedBy: { id: 'u_41c2', name: 'Rahul Verma' },
    }),
  },
  {
    key: 'company.verified',
    group: 'Company',
    label: 'Company verified',
    description: 'Your company got the Verified badge.',
    sample: () => ({
      company: {
        ...SAMPLE_COMPANY,
        slug: 'acme-technologies',
        isVerified: true,
        url: 'https://hireadda.in/companies/acme-technologies',
      },
      via: 'VERIFICATION',
    }),
  },
  {
    key: 'verification.approved',
    group: 'Company',
    teamPermission: 'company.verification',
    label: 'Verification approved',
    description: 'A verification your company submitted (GST, documents, identity) was approved.',
    sample: () => ({
      verification: { id: 'vr_9c1d', type: 'GST', status: 'APPROVED', revoked: false },
    }),
  },
  {
    key: 'verification.rejected',
    group: 'Company',
    teamPermission: 'company.verification',
    label: 'Verification rejected or withdrawn',
    description:
      'A verification your company submitted was rejected, or an approved one was withdrawn (revoked: true).',
    sample: () => ({
      verification: { id: 'vr_9c1d', type: 'GST', status: 'REJECTED', revoked: false },
    }),
  },
  {
    key: 'candidate.profile_updated',
    group: 'Platform',
    label: 'Candidate profile updated',
    description: 'A candidate saved their profile. Staff endpoints only.',
    staffOnly: true,
    sample: () => ({ candidate: { id: 'c1f4e7a2', userId: 'u_77aa' } }),
  },
];

const BY_KEY = new Map(WEBHOOK_EVENTS.map((e) => [e.key, e]));

/** The event, or undefined when there's no such event. */
export function eventSpec(key: string): WebhookEventSpec | undefined {
  return BY_KEY.get(key);
}

/**
 * What each group's messages carry, as the team permission whose dashboard
 * shows it: a job event carries the job ("See jobs"), an application event
 * the applicant with contact and CV ("See applicants"), and so on. Company
 * events carry the company's own page (anyone on the team).
 */
const GROUP_PERMISSION: Record<WebhookEventGroup, TeamPermission | null> = {
  Jobs: 'jobs.view',
  Applications: 'applications.view',
  Candidates: 'candidates.search',
  'Assisted Hiring': 'services.manage',
  Company: null,
  Platform: null,
};

/** The team permission an event's messages need; null when anyone on the team may get them. */
export function eventTeamPermission(key: string): TeamPermission | null {
  const spec = BY_KEY.get(key);
  if (!spec) return null;
  return spec.teamPermission !== undefined ? spec.teamPermission : GROUP_PERMISSION[spec.group];
}

const PERMISSION_LABEL = new Map<string, string>(TEAM_PERMISSIONS.map((p) => [p.key, p.label]));

/** "See applicants": a team permission's name as the team settings show it. */
export function teamPermissionLabel(permission: TeamPermission): string {
  return PERMISSION_LABEL.get(permission) ?? permission;
}

/** Events a company may subscribe to. */
export const COMPANY_EVENT_KEYS = WEBHOOK_EVENTS.filter((e) => !e.staffOnly).map((e) => e.key);

/** Every event (staff endpoints may subscribe to any). */
export const ALL_EVENT_KEYS = WEBHOOK_EVENTS.map((e) => e.key);

/** The event a test send uses when none is picked (v1's test event). */
export const TEST_EVENT = 'test';

/** The message every delivery sends. */
export function envelope(args: {
  eventId: string;
  event: string;
  createdAt: Date;
  test: boolean;
  company: { id: string; name: string } | null;
  data: Record<string, unknown>;
}): Record<string, unknown> {
  const at = args.createdAt.toISOString();
  return {
    id: args.eventId,
    event: args.event,
    apiVersion: WEBHOOK_API_VERSION,
    createdAt: at,
    // v1 sent `timestamp`; kept so v1 receivers keep working
    timestamp: at,
    test: args.test,
    company: args.company,
    data: args.data,
  };
}

/** The catalogue as the settings page and the developer page read it. */
export function publicCatalog(opts: { includeStaffOnly?: boolean } = {}) {
  return {
    apiVersion: WEBHOOK_API_VERSION,
    events: WEBHOOK_EVENTS.filter((e) => opts.includeStaffOnly || !e.staffOnly).map((e) => {
      // Who on a team may subscribe to it (besides Integrations)
      const permission = e.staffOnly ? null : eventTeamPermission(e.key);
      return {
        key: e.key,
        group: e.group,
        label: e.label,
        description: e.description,
        staffOnly: Boolean(e.staffOnly),
        teamPermission: permission,
        teamPermissionLabel: permission ? teamPermissionLabel(permission) : null,
        sample: envelope({
          eventId: 'evt_01HZX3Q8T5V6W7Y8Z9A0B1C2D3',
          event: e.key,
          createdAt: new Date('2026-11-11T06:02:12.000Z'),
          test: false,
          company: e.staffOnly ? null : SAMPLE_COMPANY,
          data: e.sample(),
        }),
      };
    }),
  };
}
