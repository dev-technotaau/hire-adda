import type { Request } from 'express';
import { Role } from '@prisma/client';
import logger from '../config/logger';
import prisma from '../config/prisma';
import { redis } from '../config/redis';
import type { TeamPermission } from '../config/team-permissions';
import { hasPermission } from '../middleware/require-permission';
import { loadEmployerContext } from '../middleware/team-permission';
import type { EmployerContext } from './employer-context.service';

/**
 * Sidebar attention counters (9 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * One request, `GET /api/v1/nav/counters`, answers every number the dashboard
 * sidebar shows beside a tab: the work waiting in a staff queue, and the few
 * things a candidate or an employer has to act on.
 *
 * Each counter:
 * - is computed only for someone who may open its page. Staff need the
 *   permission the page needs: a support agent without `view_all` counts
 *   their own assignments, a verification reviewer only the subjects they
 *   review. An employer needs the team permission and, for the company's
 *   counters, a working seat. A candidate counts their own records;
 * - counts what its page lists as waiting, by the same rules (the external
 *   jobs overview, the pages' own filters), so the badge and the page agree.
 *   The staff dashboard's "Needs you now" is these same counters, read from
 *   the menu;
 * - is cached in Redis for a few seconds, one value for everyone in the same
 *   scope (a staff queue is one number for all staff, a company's counter one
 *   for its team), and concurrent misses on a pod share one query;
 * - fails alone: one that errors or runs too long is left out of the answer
 *   (no badge), and the others are still answered.
 * Queues that could grow large stop counting at 1,000; the sidebar shows 99+.
 *
 * The keys are mirrored in frontend/src/types/nav-counters.ts.
 */

export const NAV_COUNTER_KEYS = [
  // Staff
  'verifications',
  'gstRechecksDue',
  'jobsToReview',
  'companyClaims',
  'companyIntegrity',
  'reviewsToModerate',
  'reviewReports',
  'suggestionsToReview',
  'assistedHiring',
  'supportTickets',
  'hiringEnquiries',
  'contactMessages',
  'refundRequests',
  'refundsPending',
  'disputes',
  'quoteRequests',
  'fraudFlags',
  'failedWebhooks',
  'auditAlerts',
  'analyticsAlerts',
  'xjSourcesFailing',
  'xjBoardsToReview',
  'xjConnectRequests',
  'xjSuspectRuns',
  'xjQuarantine',
  'xjCompanyReview',
  'xjDuplicates',
  'xjOptOutRequests',
  'xjGovFlags',
  'xjReports',
  'communityReports',
  'communityScheduleProblems',
  // Candidates and employers
  'myTicketsAwaitingReply',
  'myVerificationChanges',
  'myPlansExpiring',
  // Candidates
  'applicationUpdates',
  'savedJobsClosingSoon',
  'connectRequestsPending',
  // Employers
  'newApplications',
  'jobsExpiringSoon',
  'assistedHiringDelivered',
  'vendorLeadsPending',
  'vendorHireFollowUps',
  'subscriptionsHalted',
] as const;

export type NavCounterKey = (typeof NAV_COUNTER_KEYS)[number];
export type NavCounts = Partial<Record<NavCounterKey, number>>;

/** Who is asking. */
interface Viewer {
  userId: string;
  role: Role;
  isStaff: boolean;
  /** A staff permission (looked up once per request, see hasPermission) */
  can: (key: string) => Promise<boolean>;
  /** The employer's company and seat; null for an employer in no company */
  employer: EmployerContext | null;
}

/** A counter for one viewer: the query, and the cached value it shares. */
interface Resolved {
  /** Everyone with the same scope shares one cached value */
  scope: string;
  ttlSeconds: number;
  count: () => Promise<number>;
}

type CounterDef = (viewer: Viewer) => Promise<Resolved | null> | Resolved | null;

/** Where a queue could be large, counting stops here (the sidebar shows 99+). */
const CAP = 1_000;
const DAY_MS = 86_400_000;
/** Staff queues: a resolved item drops off within this */
const QUEUE_TTL = 15;
/** Someone's own records */
const PERSONAL_TTL = 30;
/** Counts that read more (the external jobs engine's) */
const HEAVY_TTL = 60;
/** One counter's query may take this long before it is left out */
const COUNT_TIMEOUT_MS = 4_000;

const inDays = (days: number) => new Date(Date.now() + days * DAY_MS);

// ── Staff ─────────────────────────────────────────────────────────────────

/** A staff queue: one number for everyone who holds the permission. */
function staffQueue(
  permission: string,
  count: () => Promise<number>,
  ttlSeconds = QUEUE_TTL
): CounterDef {
  return async (v) =>
    v.isStaff && (await v.can(permission)) ? { scope: 'all', ttlSeconds, count } : null;
}

/** Verification requests to decide, of the subjects the reviewer reviews (verification.controller). */
const verifications: CounterDef = async (v) => {
  if (!v.isStaff) return null;
  let subjects: Role[] | undefined;
  if (v.role !== Role.SUPER_ADMIN) {
    subjects = [];
    if (await v.can('verifications.candidate.view')) subjects.push(Role.CANDIDATE);
    if (await v.can('verifications.employer.view')) subjects.push(Role.EMPLOYER);
    if (subjects.length === 0) return null;
  }
  return {
    scope: subjects ? subjects.sort().join(',') : 'all',
    ttlSeconds: QUEUE_TTL,
    count: () =>
      prisma.verificationRequest.count({
        where: { status: 'PENDING', ...(subjects ? { user: { role: { in: subjects } } } : {}) },
      }),
  };
};

/**
 * Verified companies whose GSTIN needs a super admin (gst-recheck.service.ts):
 * due a re-check, or last found inactive with the badge still on. They decide
 * how each is checked (the paid registry, or by hand). Counting reads only
 * stored data; a minute's cache, so the badge follows their actions soon.
 */
const gstRechecksDue: CounterDef = async (v) =>
  v.role === Role.SUPER_ADMIN
    ? {
        scope: 'all',
        ttlSeconds: 60,
        count: async () => {
          const { dueGstRechecks } = await import('./gst-recheck.service');
          return (await dueGstRechecks()).length;
        },
      }
    : null;

/**
 * Jobs from companies that aren't verified, waiting for review before going
 * live (job-review.service.ts; Jobs → Waiting for review): for staff who can
 * open the page and decide them.
 */
const jobsToReview: CounterDef = async (v) =>
  v.isStaff && (await v.can('jobs.listing.view')) && (await v.can('jobs.moderation.approve'))
    ? {
        scope: 'all',
        ttlSeconds: QUEUE_TTL,
        count: () =>
          prisma.jobReview.count({
            where: { decision: null, job: { status: 'PENDING_REVIEW' } },
            take: CAP,
          }),
      }
    : null;

/**
 * Values people added to the suggestion lists, waiting for review
 * (services/suggestions; Suggestion lists → Review): for staff who can
 * approve or reject them.
 */
const suggestionsToReview: CounterDef = async (v) =>
  v.isStaff && (await v.can('suggestions.view')) && (await v.can('suggestions.review'))
    ? {
        scope: 'all',
        ttlSeconds: QUEUE_TTL,
        count: () =>
          prisma.suggestionEntry.count({
            where: { status: 'PENDING', source: 'USER' },
            take: CAP,
          }),
      }
    : null;

/** Tickets waiting on support: the whole queue with `view_all`, else the agent's own. */
const supportTickets: CounterDef = async (v) => {
  if (!v.isStaff) return null;
  const all = await v.can('support.tickets.view_all');
  if (!all && !(await v.can('support.tickets.view'))) return null;
  return {
    scope: all ? 'all' : `assigned:${v.userId}`,
    ttlSeconds: QUEUE_TTL,
    count: () =>
      prisma.supportTicket.count({
        where: {
          status: { in: ['OPEN', 'IN_PROGRESS'] },
          isSpam: false,
          ...(all ? {} : { assignedToId: v.userId }),
        },
      }),
  };
};

/** The admin's unread audit alerts (audit/alerts.ts sends them as security notifications). */
const auditAlerts: CounterDef = async (v) =>
  v.isStaff && (await v.can('platform.audit_logs.view'))
    ? {
        scope: `user:${v.userId}`,
        ttlSeconds: QUEUE_TTL,
        count: () =>
          prisma.notification.count({
            where: {
              userId: v.userId,
              isRead: false,
              category: 'security',
              link: { startsWith: '/admin/audit-logs' },
            },
          }),
      }
    : null;

/**
 * Sources the external jobs overview shows red (blocked, circuit open, failing,
 * stale). None while the engine is paused or stopped: every source is silent
 * then, on purpose, and the dashboard says the engine is stopped.
 */
async function failingSources(): Promise<number> {
  const { getGlobalSettings } = await import('../ingest/policy/global-settings');
  if ((await getGlobalSettings()).state !== 'RUNNING') return 0;
  const { healthBoard } = await import('../ingest/admin/overview');
  const routes = await healthBoard();
  return routes.flatMap((r) => r.sources).filter((s) => s.health.light === 'red').length;
}

// ── Candidates and employers ──────────────────────────────────────────────

const isPublicRole = (v: Viewer) => v.role === Role.CANDIDATE || v.role === Role.EMPLOYER;

/**
 * Whether the employer's seat allows a team permission: anyone in no company
 * (no team rules apply), else a working seat that holds it.
 */
function seatAllows(v: Viewer, permission: TeamPermission): boolean {
  if (v.role !== Role.EMPLOYER) return false;
  const ctx = v.employer;
  if (!ctx) return true;
  return ctx.status === 'ACTIVE' && ctx.permissions.includes(permission);
}

/** Whose billing account and vendor profile it is: the company's owner, or the employer. */
const ownerOf = (v: Viewer) => v.employer?.ownerUserId ?? v.userId;

/** A counter about the employer's company, for a seat with the permission. */
function companyCounter(
  permission: TeamPermission,
  count: (companyId: string) => Promise<number>
): CounterDef {
  return (v) => {
    const companyId = v.employer?.companyId;
    if (!companyId || !seatAllows(v, permission)) return null;
    return {
      scope: `company:${companyId}`,
      ttlSeconds: PERSONAL_TTL,
      count: () => count(companyId),
    };
  };
}

/**
 * Plans running out within a week that nothing renews: not a subscription's,
 * not set to renew, and no plan already bought to follow it.
 */
async function plansExpiring(userId: string): Promise<number> {
  const now = new Date();
  const ending = await prisma.entitlement.findMany({
    where: {
      userId,
      status: 'ACTIVE',
      autoRenew: false,
      sourceSubscriptionId: null,
      validUntil: { gte: now, lte: inDays(7) },
    },
    select: { planId: true, validUntil: true },
    take: 20,
  });
  if (ending.length === 0) return 0;
  // Bought again: a purchase starts at once beside the old plan (validFrom is
  // when it was paid), so what counts is that it runs on past it
  const successors = await prisma.entitlement.findMany({
    where: {
      userId,
      status: 'ACTIVE',
      planId: { in: [...new Set(ending.map((e) => e.planId))] },
      validUntil: { gt: now },
    },
    select: { planId: true, validUntil: true },
  });
  return ending.filter(
    (e) => !successors.some((s) => s.planId === e.planId && s.validUntil > e.validUntil)
  ).length;
}

/** The candidate's unread application status updates (not their own submissions). */
async function applicationUpdates(userId: string): Promise<number> {
  const rows = await prisma.$queryRaw<Array<{ n: number }>>`
    SELECT count(*)::int AS n
    FROM "Notification"
    WHERE "userId" = ${userId}
      AND "isRead" = false
      AND category = 'application_update'
      AND metadata->>'status' IS NOT NULL`;
  return rows[0]?.n ?? 0;
}

// ── The counters ──────────────────────────────────────────────────────────

const COUNTERS: Record<NavCounterKey, CounterDef> = {
  // Staff queues
  verifications,
  gstRechecksDue,
  jobsToReview,
  // Claims to decide: new ones, and those whose answers came back (the page's "Needs review")
  companyClaims: staffQueue('company_claims.view', () =>
    prisma.companyClaim.count({ where: { status: { in: ['SUBMITTED', 'RESUBMITTED'] } } })
  ),
  // Possible duplicates and impersonations nobody has decided
  companyIntegrity: staffQueue('company_integrity.view', () =>
    prisma.companyIdentityCase.count({ where: { status: 'OPEN' }, take: CAP })
  ),
  reviewsToModerate: staffQueue('reviews.view', () =>
    prisma.companyReview.count({ where: { status: { in: ['PENDING', 'FLAGGED'] } }, take: CAP })
  ),
  reviewReports: staffQueue('reviews.reports.view', () =>
    prisma.companyReviewReport.count({ where: { resolved: false }, take: CAP })
  ),
  suggestionsToReview,
  // Nobody has it yet, or its validity ended without a delivery
  assistedHiring: staffQueue('assisted_hiring.view', () =>
    prisma.assistedHiringRequest.count({
      where: {
        OR: [
          {
            assignedAdminId: null,
            status: { in: ['PENDING', 'CALL_SCHEDULED', 'IN_PROGRESS', 'DELIVERED'] },
          },
          {
            status: { in: ['PENDING', 'CALL_SCHEDULED', 'IN_PROGRESS'] },
            expiresAt: { lt: new Date() },
          },
        ],
      },
    })
  ),
  supportTickets,
  hiringEnquiries: staffQueue('support.enquiries.view', () =>
    prisma.hiringEnquiry.count({ where: { status: 'NEW' } })
  ),
  contactMessages: staffQueue('support.contact.view', () =>
    prisma.contactMessage.count({ where: { isRead: false }, take: CAP })
  ),
  refundRequests: staffQueue('billing.refunds.view', () =>
    prisma.refundRequest.count({ where: { status: 'PENDING' } })
  ),
  // Refunds sent to Razorpay and not settled yet (the Financial Centre's "Refunds pending")
  refundsPending: staffQueue('billing.refunds.view', () =>
    prisma.refund.count({ where: { status: 'PENDING' } })
  ),
  disputes: staffQueue('billing.disputes.view', () =>
    prisma.dispute.count({ where: { status: { in: ['OPEN', 'UNDER_REVIEW'] } } })
  ),
  quoteRequests: staffQueue('billing.quotes.view', () =>
    prisma.quoteRequest.count({ where: { status: 'NEW' } })
  ),
  fraudFlags: staffQueue('billing.fraud.view', () =>
    prisma.fraudSignalEvent.count({
      where: { reviewedAt: null, severity: { in: ['HIGH', 'CRITICAL'] } },
      take: CAP,
    })
  ),
  failedWebhooks: staffQueue('billing.webhooks.view', () =>
    prisma.razorpayWebhookEvent.count({ where: { status: 'FAILED' }, take: CAP })
  ),
  auditAlerts,
  // The visitor analytics' open critical and warning alerts (tracking/visits/attention.ts)
  analyticsAlerts: staffQueue(
    'analytics.conversions',
    () =>
      prisma.analyticsAlert.count({
        where: { status: 'open', severity: { in: ['critical', 'warning'] } },
      }),
    HEAVY_TTL
  ),
  // The external jobs engine (ingest/admin: overview, review, duplicates, boards)
  xjSourcesFailing: staffQueue('external_jobs.sources.view', failingSources, HEAVY_TTL),
  xjBoardsToReview: staffQueue(
    'external_jobs.boards.view',
    () => prisma.jobSourceBoard.count({ where: { status: 'CANDIDATE' }, take: CAP }),
    HEAVY_TTL
  ),
  xjConnectRequests: staffQueue('external_jobs.boards.view', () =>
    prisma.atsConnectRequest.count({ where: { status: 'PENDING' } })
  ),
  xjSuspectRuns: staffQueue('external_jobs.runs.view', () =>
    prisma.jobIngestRun.count({ where: { status: 'SUSPECT', suspectDecision: null } })
  ),
  xjQuarantine: staffQueue(
    'external_jobs.review.view',
    () => prisma.externalJobLink.count({ where: { state: 'QUARANTINED' }, take: CAP }),
    HEAVY_TTL
  ),
  xjCompanyReview: staffQueue(
    'external_jobs.review.view',
    () =>
      prisma.externalJobLink.count({
        where: {
          state: 'STAGED',
          decisions: { path: ['stagedReason'], equals: 'COMPANY_REVIEW' },
        },
        take: CAP,
      }),
    HEAVY_TTL
  ),
  xjDuplicates: staffQueue(
    'external_jobs.duplicates.view',
    () => prisma.jobDuplicateCluster.count({ where: { status: 'NEEDS_REVIEW' }, take: CAP }),
    HEAVY_TTL
  ),
  xjOptOutRequests: staffQueue('external_jobs.notices.view', () =>
    prisma.employerOptOutRequest.count({ where: { status: 'OPEN' } })
  ),
  xjGovFlags: staffQueue('external_jobs.government.view', () =>
    prisma.govNoticeFlag.count({ where: { status: 'OPEN' }, take: CAP })
  ),
  xjReports: staffQueue('external_jobs.reports.view', () =>
    prisma.jobReport.count({ where: { status: 'OPEN' }, take: CAP })
  ),
  communityReports: staffQueue('community.reports.view', () =>
    prisma.communityReport.count({ where: { status: 'OPEN' }, take: CAP })
  ),
  communityScheduleProblems: staffQueue('community.posts.view', () =>
    prisma.communityPost.count({
      where: { status: 'SCHEDULED', scheduleProblem: { not: null } },
      take: CAP,
    })
  ),

  // Candidates and employers: their own support tickets waiting on their answer
  myTicketsAwaitingReply: (v) =>
    isPublicRole(v)
      ? {
          scope: `user:${v.userId}`,
          ttlSeconds: PERSONAL_TTL,
          count: () =>
            prisma.supportTicket.count({
              where: { userId: v.userId, status: 'AWAITING_REPLY', isSpam: false },
            }),
        }
      : null,
  // A verification sent back for changes (a candidate's own, an employer's company's)
  myVerificationChanges: (v) => {
    if (v.role === Role.CANDIDATE) {
      return {
        scope: `user:${v.userId}`,
        ttlSeconds: PERSONAL_TTL,
        count: () =>
          prisma.verificationRequest.count({
            where: { userId: v.userId, status: 'REQUESTED_CHANGES' },
          }),
      };
    }
    if (!seatAllows(v, 'company.verification')) return null;
    const ownerId = ownerOf(v);
    return {
      scope: `user:${ownerId}`,
      ttlSeconds: PERSONAL_TTL,
      count: () =>
        prisma.verificationRequest.count({
          where: { userId: ownerId, status: 'REQUESTED_CHANGES' },
        }),
    };
  },
  myPlansExpiring: (v) => {
    if (v.role === Role.CANDIDATE) {
      return {
        scope: `user:${v.userId}`,
        ttlSeconds: PERSONAL_TTL,
        count: () => plansExpiring(v.userId),
      };
    }
    if (!seatAllows(v, 'billing.view')) return null;
    const ownerId = ownerOf(v);
    return {
      scope: `user:${ownerId}`,
      ttlSeconds: PERSONAL_TTL,
      count: () => plansExpiring(ownerId),
    };
  },

  // Candidates
  applicationUpdates: (v) =>
    v.role === Role.CANDIDATE
      ? {
          scope: `user:${v.userId}`,
          ttlSeconds: PERSONAL_TTL,
          count: () => applicationUpdates(v.userId),
        }
      : null,
  savedJobsClosingSoon: (v) => {
    if (v.role !== Role.CANDIDATE) return null;
    return {
      scope: `user:${v.userId}`,
      ttlSeconds: PERSONAL_TTL,
      count: () => {
        const now = new Date();
        const soon = inDays(3);
        return prisma.savedJob.count({
          where: {
            userId: v.userId,
            job: {
              status: 'OPEN',
              OR: [
                { expiresAt: { gte: now, lte: soon } },
                { applicationDeadline: { gte: now, lte: soon } },
              ],
            },
          },
        });
      },
    };
  },

  // Employers' requests to connect with their anonymous profile, unanswered
  // (anonymous-profile.service.ts; STAGE-FEATURES EP4)
  connectRequestsPending: (v) =>
    v.role === Role.CANDIDATE
      ? {
          scope: `user:${v.userId}`,
          ttlSeconds: PERSONAL_TTL,
          count: () =>
            prisma.candidateConnectRequest.count({
              where: { candidateUserId: v.userId, status: 'PENDING' },
              take: CAP,
            }),
        }
      : null,

  // Employers: the company's
  newApplications: companyCounter('applications.view', (companyId) =>
    prisma.jobApplication.count({ where: { status: 'APPLIED', job: { companyId } }, take: CAP })
  ),
  jobsExpiringSoon: companyCounter('jobs.view', (companyId) =>
    prisma.jobPost.count({
      where: {
        companyId,
        origin: 'NATIVE',
        status: 'OPEN',
        expiresAt: { gte: new Date(), lte: inDays(3) },
      },
    })
  ),
  // Requests with delivered candidates the company hasn't reviewed yet (27 Nov
  // 2026: a request hiring for several roles stays in progress while batches
  // arrive, and counted only once fully delivered before)
  assistedHiringDelivered: companyCounter('services.manage', (companyId) =>
    prisma.assistedHiringRequest.count({
      where: {
        companyId,
        status: { in: ['IN_PROGRESS', 'DELIVERED'] },
        matchedProfiles: { some: { deliveredAt: { not: null }, employerStatus: null } },
      },
    })
  ),
  // Employers: the vendor profile's inbox, and the requests they sent
  vendorLeadsPending: (v) => {
    if (!seatAllows(v, 'vendors.manage')) return null;
    const ownerId = ownerOf(v);
    return {
      scope: `user:${ownerId}`,
      ttlSeconds: PERSONAL_TTL,
      count: () =>
        prisma.vendorLead.count({
          where: {
            vendorProfile: { userId: ownerId },
            status: 'PENDING',
            OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
          },
        }),
    };
  },
  // "Did you hire through them?" asked (vendor.service sendHireFollowUps) and not answered
  vendorHireFollowUps: (v) => {
    if (!seatAllows(v, 'vendors.manage')) return null;
    const ownerId = ownerOf(v);
    return {
      scope: `user:${ownerId}`,
      ttlSeconds: PERSONAL_TTL,
      count: () =>
        prisma.vendorLead.count({
          where: {
            employerId: ownerId,
            status: 'ACCEPTED',
            hireOutcome: null,
            followUpSentAt: { not: null },
          },
        }),
    };
  },
  // A subscription Razorpay stopped charging: the payment method needs fixing
  subscriptionsHalted: (v) => {
    if (!seatAllows(v, 'billing.view')) return null;
    const ownerId = ownerOf(v);
    return {
      scope: `user:${ownerId}`,
      ttlSeconds: PERSONAL_TTL,
      count: () => prisma.subscription.count({ where: { userId: ownerId, status: 'HALTED' } }),
    };
  },
};

// ── Answering ─────────────────────────────────────────────────────────────

/** Counts being worked out on this pod, so concurrent misses share one query. */
const inflight = new Map<string, Promise<number>>();

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error(`took over ${ms} ms`)), ms);
      timer.unref?.();
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/** A counter's value: from the cache, else counted (once per pod at a time) and cached. */
async function cachedCount(key: NavCounterKey, resolved: Resolved): Promise<number> {
  const cacheKey = `nav:count:${key}:${resolved.scope}`;
  try {
    const hit = await redis.get(cacheKey);
    if (hit !== null && /^\d+$/.test(hit)) return Number(hit);
  } catch {
    // Redis down: count it
  }
  const running = inflight.get(cacheKey);
  if (running) return running;
  const job = (async () => {
    const n = await withTimeout(resolved.count(), COUNT_TIMEOUT_MS);
    await redis.set(cacheKey, String(n), 'EX', resolved.ttlSeconds).catch(() => undefined);
    return n;
  })().finally(() => inflight.delete(cacheKey));
  inflight.set(cacheKey, job);
  return job;
}

/** A failing counter is logged once a minute at most, not on every poll. */
const lastLogged = new Map<string, number>();
function logFailure(key: NavCounterKey, err: unknown) {
  const now = Date.now();
  if ((lastLogged.get(key) ?? 0) > now - 60_000) return;
  lastLogged.set(key, now);
  logger.warn(`Sidebar counter ${key} not counted`, {
    err: err instanceof Error ? err.message : String(err),
  });
}

/** Every counter the signed-in user may see, with its count. */
export async function navCountersFor(req: Request): Promise<NavCounts> {
  const user = req.user;
  if (!user) return {};
  const role = user.role as Role;
  // An admin's permissions are loaded once here (hasPermission keeps them on
  // the request), not by every counter at once below
  if (role === Role.ADMIN) await hasPermission(req, 'platform.audit_logs.view');
  const viewer: Viewer = {
    userId: user.id,
    role,
    isStaff: role === Role.ADMIN || role === Role.SUPER_ADMIN,
    can: (key) => hasPermission(req, key),
    employer: role === Role.EMPLOYER ? await loadEmployerContext(req) : null,
  };

  const entries = await Promise.all(
    NAV_COUNTER_KEYS.map(async (key): Promise<[NavCounterKey, number] | null> => {
      try {
        const resolved = await COUNTERS[key](viewer);
        if (!resolved) return null;
        return [key, await cachedCount(key, resolved)];
      } catch (err) {
        logFailure(key, err);
        return null;
      }
    })
  );
  const counts: NavCounts = {};
  for (const entry of entries) if (entry) counts[entry[0]] = entry[1];
  return counts;
}
