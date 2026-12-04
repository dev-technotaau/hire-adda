import prisma from '../config/prisma';
import { ResumeParseStatus } from '@prisma/client';
import { getResumeParseQuota, monthWindow } from './resume-parse-quota.service';

/**
 * Data for the insight cards on the super-admin dashboard and analytics page:
 * "Needs attention", "Searches that found nothing" and "AI resume-parse usage
 * this month". (The fourth, "Revenue snapshot", reads the billing financial
 * dashboard, GET /super-admin/billing/dashboard.)
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** A queued parse older than this never finished; the quota stops counting it too. */
const PARSE_STALE_MS = 15 * 60 * 1000;

// ── Needs attention ─────────────────────────────────────────────────────

export type NeedsAttentionKey =
  | 'supportTickets'
  | 'refundRequests'
  | 'quoteRequests'
  | 'assistedHiring'
  | 'reviews'
  | 'reviewReports'
  | 'communityReports'
  | 'communitySchedule'
  | 'disputes'
  | 'fraudFlags'
  | 'failedWebhooks';

export interface NeedsAttentionItem {
  key: NeedsAttentionKey;
  label: string;
  count: number;
}

/**
 * The queues waiting on an admin, each with the permission its page needs,
 * so a caller only sees counts for queues they can open.
 */
export const NEEDS_ATTENTION_QUEUES: Array<{
  key: NeedsAttentionKey;
  label: string;
  permission: string;
  count: () => Promise<number>;
}> = [
  {
    key: 'supportTickets',
    label: 'Support tickets to answer',
    permission: 'support.tickets.view',
    // AWAITING_REPLY means support replied and the customer owes the answer.
    count: () =>
      prisma.supportTicket.count({
        where: { status: { in: ['OPEN', 'IN_PROGRESS'] }, isSpam: false },
      }),
  },
  {
    key: 'refundRequests',
    label: 'Refund requests to review',
    permission: 'billing.refunds.view',
    count: () => prisma.refundRequest.count({ where: { status: 'PENDING' } }),
  },
  {
    key: 'quoteRequests',
    label: 'New quote requests',
    permission: 'billing.quotes.view',
    count: () => prisma.quoteRequest.count({ where: { status: 'NEW' } }),
  },
  {
    key: 'assistedHiring',
    label: 'Assisted-hiring requests unclaimed or overdue',
    permission: 'assisted_hiring.view',
    // Nobody has it yet, or its validity ended without a delivery
    count: () =>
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
      }),
  },
  {
    key: 'reviews',
    label: 'Company reviews to moderate',
    permission: 'reviews.view',
    count: () => prisma.companyReview.count({ where: { status: { in: ['PENDING', 'FLAGGED'] } } }),
  },
  {
    key: 'reviewReports',
    label: 'Reported reviews',
    permission: 'reviews.reports.view',
    count: () => prisma.companyReviewReport.count({ where: { resolved: false } }),
  },
  {
    key: 'communityReports',
    // Some ask for a number or email to be taken down
    label: 'Community post reports',
    permission: 'community.reports.view',
    count: () => prisma.communityReport.count({ where: { status: 'OPEN' } }),
  },
  {
    key: 'communitySchedule',
    label: 'Community posts that didn’t go out',
    permission: 'community.posts.view',
    count: () =>
      prisma.communityPost.count({
        where: { status: 'SCHEDULED', scheduleProblem: { not: null } },
      }),
  },
  {
    key: 'disputes',
    label: 'Payment disputes open',
    permission: 'billing.disputes.view',
    count: () => prisma.dispute.count({ where: { status: { in: ['OPEN', 'UNDER_REVIEW'] } } }),
  },
  {
    key: 'fraudFlags',
    label: 'High-risk fraud flags to review',
    permission: 'billing.fraud.view',
    count: () =>
      prisma.fraudSignalEvent.count({
        where: { reviewedAt: null, severity: { in: ['HIGH', 'CRITICAL'] } },
      }),
  },
  {
    key: 'failedWebhooks',
    label: 'Failed payment webhooks',
    permission: 'billing.webhooks.view',
    count: () => prisma.razorpayWebhookEvent.count({ where: { status: 'FAILED' } }),
  },
];

/** Counts for the given queues (the caller filters them by permission). */
export async function getNeedsAttention(
  queues: typeof NEEDS_ATTENTION_QUEUES
): Promise<NeedsAttentionItem[]> {
  const counts = await Promise.all(queues.map((q) => q.count()));
  return queues.map((q, i) => ({ key: q.key, label: q.label, count: counts[i] }));
}

// ── Searches that found nothing ─────────────────────────────────────────

export interface UnmatchedSearch {
  query: string;
  location: string | null;
  /** Different people (signed-in users or guest sessions) who searched it. */
  people: number;
}

/**
 * Keyword job searches people made in the last `days` days that matched no
 * open jobs, most-searched first. Read from SearchHistory, which records only
 * searches people make, with the match count taken when recorded
 * (`matchCount`; null rows were never counted and are left out).
 */
export async function getUnmatchedSearches(
  days = 7,
  limit = 10,
  now = new Date()
): Promise<UnmatchedSearch[]> {
  const since = new Date(now.getTime() - days * DAY_MS);
  const rows = await prisma.$queryRaw<
    Array<{ query: string; location: string | null; people: bigint }>
  >`
    SELECT lower(trim(query)) AS query,
           initcap(nullif(lower(trim(coalesce(location, ''))), '')) AS location,
           count(DISTINCT coalesce("userId", "sessionId")) AS people
    FROM "SearchHistory"
    WHERE "searchType" = 'JOB'
      AND "matchCount" = 0
      AND query IS NOT NULL
      AND length(trim(query)) >= 2
      AND "lastSeenAt" >= ${since}
    GROUP BY 1, 2
    ORDER BY people DESC, query ASC
    LIMIT ${limit}
  `;
  return rows.map((r) => ({ query: r.query, location: r.location, people: Number(r.people) }));
}

// ── AI resume-parse usage this month ────────────────────────────────────

export interface ResumeParseUsageSummary {
  monthStart: string;
  resetsAt: string;
  /** Parses that completed. */
  succeeded: number;
  /** Parses that failed, or were queued but never finished. */
  failed: number;
  /** Parses queued in the last 15 minutes and still going. */
  running: number;
  /** Candidates who ran at least one parse this month. */
  candidates: number;
  /** Candidates with none of this month's allowance left. */
  atLimit: { free: number; premium: number };
}

export async function getResumeParseUsage(now = new Date()): Promise<ResumeParseUsageSummary> {
  const { start, next } = monthWindow(now);
  const staleBefore = new Date(now.getTime() - PARSE_STALE_MS);
  const thisMonth = { createdAt: { gte: start } };

  const [succeeded, failed, running, stalled, users] = await Promise.all([
    prisma.resumeParseUsage.count({ where: { ...thisMonth, status: ResumeParseStatus.SUCCEEDED } }),
    prisma.resumeParseUsage.count({ where: { ...thisMonth, status: ResumeParseStatus.FAILED } }),
    prisma.resumeParseUsage.count({
      where: { status: ResumeParseStatus.QUEUED, createdAt: { gte: start, gt: staleBefore } },
    }),
    prisma.resumeParseUsage.count({
      where: { status: ResumeParseStatus.QUEUED, createdAt: { gte: start, lte: staleBefore } },
    }),
    prisma.resumeParseUsage.findMany({
      where: thisMonth,
      distinct: ['userId'],
      select: { userId: true },
    }),
  ]);

  // "At their limit" uses the quota's own check, so this card can't disagree
  // with what candidates see. Batched to keep the entitlement lookups light.
  const atLimit = { free: 0, premium: 0 };
  for (let i = 0; i < users.length; i += 20) {
    const quotas = await Promise.all(
      users.slice(i, i + 20).map((u) => getResumeParseQuota(u.userId, now))
    );
    for (const q of quotas) {
      if (q.remaining === 0) atLimit[q.premium ? 'premium' : 'free'] += 1;
    }
  }

  return {
    monthStart: start.toISOString(),
    resetsAt: next.toISOString(),
    succeeded,
    failed: failed + stalled,
    running,
    candidates: users.length,
    atLimit,
  };
}
