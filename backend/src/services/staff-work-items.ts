import {
  AssistedHiringStatus,
  AtsConnectRequestStatus,
  CompanyClaimRequestStatus,
  CompanyIdentityCaseStatus,
  CompanyMatchStatus,
  DisputeStatus,
  GstInvoiceRequestStatus,
  HiringEnquiryStatus,
  JobReportStatus,
  JobReviewDecision,
  OptOutRequestStatus,
  OrderStatus,
  QuoteRequestStatus,
  RefundRequestStatus,
  RefundStatus,
  ReviewStatus,
  Role,
  TicketStatus,
  VerificationStatus,
} from '@prisma/client';
import type { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';

/**
 * Staff notifications about work someone has already done
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A verification request, a ticket, a claim… is announced to every admin who
 * can act on it, each with a notification of their own. When one of them
 * dealt with it, the others' copies stayed unread and kept asking for work
 * that was done.
 *
 * A notification about work names it in its metadata (`workItem()`), and
 * `settleWorkItems()` marks every unread copy whose work no longer waits on
 * its reader as read, with what happened and who did it (`metadata.handled`,
 * shown in the bell). It runs every minute (staff-work-items.queue.ts), and
 * straight after a ticket, verification or refund-request action
 * (`settleWorkItem()`).
 * Notifications from before `workItem` are matched by their ticket link or
 * verification request id.
 */

const KINDS = [
  'verification',
  'ticket',
  'company-claim',
  'integrity-case',
  'company-match',
  'flagged-review',
  'hiring-enquiry',
  'assisted-hiring',
  'refund-request',
  'failed-refund',
  'quote',
  'dispute',
  'fraud',
  'job-report',
  'optout-request',
  'suspect-run',
  'ats-connect',
  // A job from an unverified company waiting for review (job-review.service.ts),
  // keyed by its JobReview
  'job-review',
  // A past invoice to re-issue with the customer's GSTIN (gst-invoice.service.ts)
  'gst-invoice-request',
  // The community feed: a visitor's report, and a scheduled post that failed
  // or was missed, keyed by the post (src/community, 30 Nov 2026)
  'community-report',
  'community-schedule',
] as const;

export type WorkKind = (typeof KINDS)[number];

/**
 * The metadata that names a notification's work. `event` tells apart the
 * notices one item gets where they settle differently (a ticket's new, reply,
 * assigned, sla, escalation or review; an enquiry's new, assigned,
 * first_contact or follow_up).
 */
export function workItem(kind: WorkKind, id: string, event?: string): Record<string, string> {
  return event ? { workItem: `${kind}:${id}`, workEvent: event } : { workItem: `${kind}:${id}` };
}

/** `metadata.handled` on a settled notification */
export type HandledNote = {
  at: string;
  /** What happened: "Approved", "Replied", "Taken"… */
  outcome: string;
  /** Who did it, when known */
  by: string | null;
};

interface Notice {
  id: string;
  /** The notification's reader */
  userId: string;
  createdAt: Date;
  itemId: string;
  event: string | null;
}

interface Verdict {
  id: string;
  outcome: string;
  /** The staff member who did it (a user id), named in the note */
  byId?: string | null;
  /** Their name, when it is already at hand */
  by?: string | null;
}

/** The notices whose work no longer waits on their reader */
type Judge = (notices: Notice[]) => Promise<Verdict[]>;

const GONE = 'No longer open';

const itemIds = (notices: Notice[]) => [...new Set(notices.map((n) => n.itemId))];

/** Judge each notice against its item, loaded once for all of them */
async function byItem<T extends { id: string }>(
  notices: Notice[],
  load: (ids: string[]) => Promise<T[]>,
  judge: (n: Notice, item: T) => Omit<Verdict, 'id'> | null
): Promise<Verdict[]> {
  const items = new Map((await load(itemIds(notices))).map((item) => [item.id, item]));
  return notices.flatMap((n) => {
    const item = items.get(n.itemId);
    const verdict = item ? judge(n, item) : { outcome: GONE };
    return verdict ? [{ id: n.id, ...verdict }] : [];
  });
}

/** Settled once the item leaves `open`, reading its status as `labels` says */
function closedUnless<T extends { id: string; status: string }>(
  load: (ids: string[]) => Promise<T[]>,
  open: string[],
  labels: Record<string, string>,
  byOf: (item: T) => string | null = () => null
): Judge {
  return (notices) =>
    byItem(notices, load, (_n, item) =>
      open.includes(item.status)
        ? null
        : { outcome: labels[item.status] ?? 'Handled', byId: byOf(item) }
    );
}

const TICKET_DONE: Partial<Record<TicketStatus, string>> = {
  [TicketStatus.RESOLVED]: 'Resolved',
  [TicketStatus.CLOSED]: 'Closed',
};

/**
 * A ticket's notices, by event:
 *  - any: settled once the ticket is resolved, closed, spam, merged or turned
 *    into an enquiry, and once an agent has replied since it was sent
 *  - new, reply, assigned, sla: also once someone else has the ticket, or it
 *    waits on the requester; a new ticket also once anyone picks it up
 *  - escalation: only by a reply or the ticket closing (it asks the super-admins
 *    to look, whoever has the ticket)
 *  - review: never (a satisfied or neutral rating, for reading)
 */
const judgeTickets: Judge = async (notices) => {
  const tickets = await prisma.supportTicket.findMany({
    where: { id: { in: itemIds(notices) } },
    select: {
      id: true,
      status: true,
      isSpam: true,
      spamMarkedById: true,
      mergedIntoId: true,
      convertedEnquiryId: true,
      assignedToId: true,
      lastAgentReplyAt: true,
    },
  });
  const byId = new Map(tickets.map((t) => [t.id, t]));
  const repliedSince = (n: Notice) => {
    const at = byId.get(n.itemId)?.lastAgentReplyAt;
    return !!at && at > n.createdAt;
  };
  // Who replied last, for the tickets answered since one of their notices
  const answered = [...new Set(notices.filter(repliedSince).map((n) => n.itemId))];
  const lastReplies = answered.length
    ? await prisma.ticketMessage.findMany({
        where: {
          ticketId: { in: answered },
          senderType: 'ADMIN',
          isInternal: false,
          isAutoReply: false,
        },
        orderBy: { createdAt: 'desc' },
        distinct: ['ticketId'],
        select: { ticketId: true, senderId: true, senderName: true },
      })
    : [];
  const replier = new Map(lastReplies.map((m) => [m.ticketId, m]));

  return notices.flatMap((n): Verdict[] => {
    const t = byId.get(n.itemId);
    const event = n.event ?? 'review';
    if (!t) return [{ id: n.id, outcome: GONE }];
    if (event === 'review') return [];
    const done = TICKET_DONE[t.status];
    if (t.isSpam) return [{ id: n.id, outcome: 'Marked as spam', byId: t.spamMarkedById }];
    if (t.mergedIntoId) return [{ id: n.id, outcome: 'Merged' }];
    if (t.convertedEnquiryId) return [{ id: n.id, outcome: 'Turned into a hiring enquiry' }];
    // Who resolved or closed it isn't kept (the assignee may not have)
    if (done) return [{ id: n.id, outcome: done }];
    if (repliedSince(n)) {
      const m = replier.get(t.id);
      return [{ id: n.id, outcome: 'Replied', byId: m?.senderId ?? null, by: m?.senderName }];
    }
    if (event === 'escalation') return [];
    if (t.assignedToId && t.assignedToId !== n.userId) {
      return [{ id: n.id, outcome: 'Taken', byId: t.assignedToId }];
    }
    if (t.status === TicketStatus.AWAITING_REPLY) {
      return [{ id: n.id, outcome: 'Waiting on the requester' }];
    }
    if (event === 'new' && (t.assignedToId || t.status !== TicketStatus.OPEN)) {
      return [{ id: n.id, outcome: 'Picked up', byId: t.assignedToId }];
    }
    return [];
  });
};

const ENQUIRY_CLOSED: Partial<Record<HiringEnquiryStatus, string>> = {
  [HiringEnquiryStatus.WON]: 'Won',
  [HiringEnquiryStatus.LOST]: 'Lost',
  [HiringEnquiryStatus.SPAM]: 'Marked as spam',
};

/**
 * An enquiry's notices: settled once it is won, lost or spam, or someone else
 * has it; a new one once anyone contacts or takes it, a first-contact alert
 * once it is contacted, an assignment or follow-up once it is contacted since.
 */
const judgeEnquiries: Judge = (notices) =>
  byItem(
    notices,
    (ids) =>
      prisma.hiringEnquiry.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          status: true,
          assignedToId: true,
          firstContactedAt: true,
          lastContactedAt: true,
        },
      }),
    // Who contacted or closed it isn't kept on the enquiry: those name nobody
    (n, e) => {
      const closed = ENQUIRY_CLOSED[e.status];
      if (closed) return { outcome: closed };
      if (e.assignedToId && e.assignedToId !== n.userId) {
        return { outcome: 'Taken', byId: e.assignedToId };
      }
      const contactedSince = !!e.lastContactedAt && e.lastContactedAt > n.createdAt;
      switch (n.event ?? 'new') {
        case 'new':
          if (e.status !== HiringEnquiryStatus.NEW || e.firstContactedAt) {
            return { outcome: 'Contacted' };
          }
          return e.assignedToId ? { outcome: 'Picked up', byId: e.assignedToId } : null;
        case 'first_contact':
          return e.firstContactedAt ? { outcome: 'Contacted' } : null;
        default:
          return contactedSince ? { outcome: 'Contacted' } : null;
      }
    }
  );

const QUOTE_LABELS: Partial<Record<QuoteRequestStatus, string>> = {
  [QuoteRequestStatus.IN_REVIEW]: 'In review',
  [QuoteRequestStatus.CONTACTED]: 'Contacted',
  [QuoteRequestStatus.NEGOTIATING]: 'Negotiating',
  [QuoteRequestStatus.ACCEPTED]: 'Accepted',
  [QuoteRequestStatus.REJECTED]: 'Rejected',
  [QuoteRequestStatus.CONVERTED]: 'Converted',
  [QuoteRequestStatus.WITHDRAWN]: 'Withdrawn',
};

const DISPUTE_LABELS: Partial<Record<DisputeStatus, string>> = {
  [DisputeStatus.UNDER_REVIEW]: 'Evidence sent',
  [DisputeStatus.WON]: 'Won',
  [DisputeStatus.LOST]: 'Lost',
  [DisputeStatus.ACCEPTED]: 'Accepted',
};

const JUDGES: Record<WorkKind, Judge> = {
  verification: closedUnless(
    (ids) =>
      prisma.verificationRequest.findMany({
        where: { id: { in: ids } },
        select: { id: true, status: true, reviewedBy: true },
      }),
    [VerificationStatus.PENDING],
    {
      [VerificationStatus.APPROVED]: 'Approved',
      [VerificationStatus.REJECTED]: 'Rejected',
      [VerificationStatus.REQUESTED_CHANGES]: 'Changes requested',
    },
    (r) => r.reviewedBy
  ),
  ticket: judgeTickets,
  'company-claim': closedUnless(
    (ids) =>
      prisma.companyClaim.findMany({
        where: { id: { in: ids } },
        select: { id: true, status: true, reviewedBy: true },
      }),
    [CompanyClaimRequestStatus.SUBMITTED, CompanyClaimRequestStatus.RESUBMITTED],
    {
      [CompanyClaimRequestStatus.INFO_REQUESTED]: 'More information requested',
      [CompanyClaimRequestStatus.APPROVED]: 'Approved',
      [CompanyClaimRequestStatus.COMPLETED]: 'Approved',
      [CompanyClaimRequestStatus.REJECTED]: 'Rejected',
      [CompanyClaimRequestStatus.EXPIRED]: 'Expired',
      [CompanyClaimRequestStatus.CANCELLED]: 'Withdrawn',
    },
    (c) => c.reviewedBy
  ),
  'integrity-case': closedUnless(
    (ids) =>
      prisma.companyIdentityCase.findMany({
        where: { id: { in: ids } },
        select: { id: true, status: true, decidedBy: true },
      }),
    [CompanyIdentityCaseStatus.OPEN],
    {
      [CompanyIdentityCaseStatus.RESOLVED]: 'Resolved',
      [CompanyIdentityCaseStatus.DISMISSED]: 'Dismissed',
    },
    (c) => c.decidedBy
  ),
  'company-match': closedUnless(
    (ids) =>
      prisma.companyRegistrationMatch.findMany({
        where: { id: { in: ids } },
        select: { id: true, status: true, decidedBy: true },
      }),
    [CompanyMatchStatus.OPEN],
    { [CompanyMatchStatus.MERGED]: 'Merged', [CompanyMatchStatus.DISMISSED]: 'Dismissed' },
    (m) => m.decidedBy
  ),
  'flagged-review': closedUnless(
    (ids) =>
      prisma.companyReview.findMany({
        where: { id: { in: ids } },
        select: { id: true, status: true, moderatedBy: true },
      }),
    [ReviewStatus.FLAGGED],
    {
      [ReviewStatus.APPROVED]: 'Approved',
      [ReviewStatus.PENDING]: 'Moved to pending',
      [ReviewStatus.REJECTED]: 'Rejected',
      [ReviewStatus.DELETED]: 'Deleted',
    },
    (r) => r.moderatedBy
  ),
  'hiring-enquiry': judgeEnquiries,
  // Tagged only on the "claim it" notices to everyone who can claim: settled
  // once anyone has it (the owner's and managers' alerts aren't work items)
  'assisted-hiring': (notices) =>
    byItem(
      notices,
      (ids) =>
        prisma.assistedHiringRequest.findMany({
          where: { id: { in: ids } },
          select: { id: true, status: true, assignedAdminId: true, completedById: true },
        }),
      (_n, r) => {
        if (r.status === AssistedHiringStatus.COMPLETED) {
          return { outcome: 'Completed', byId: r.completedById };
        }
        if (r.status === AssistedHiringStatus.CANCELLED) return { outcome: 'Cancelled' };
        return r.assignedAdminId ? { outcome: 'Claimed', byId: r.assignedAdminId } : null;
      }
    ),
  'refund-request': closedUnless(
    (ids) =>
      prisma.refundRequest.findMany({
        where: { id: { in: ids } },
        select: { id: true, status: true, reviewedById: true },
      }),
    [RefundRequestStatus.PENDING],
    {
      [RefundRequestStatus.APPROVED]: 'Approved',
      [RefundRequestStatus.REJECTED]: 'Rejected',
      [RefundRequestStatus.CANCELLED]: 'Withdrawn by the customer',
    },
    (r) => r.reviewedById
  ),
  'gst-invoice-request': closedUnless(
    (ids) =>
      prisma.gstInvoiceRequest.findMany({
        where: { id: { in: ids } },
        select: { id: true, status: true, resolvedById: true },
      }),
    [GstInvoiceRequestStatus.PENDING],
    {
      [GstInvoiceRequestStatus.DONE]: 'Re-issued',
      [GstInvoiceRequestStatus.DECLINED]: 'Declined',
    },
    (r) => r.resolvedById
  ),
  'community-report': closedUnless(
    (ids) =>
      prisma.communityReport.findMany({
        where: { id: { in: ids } },
        select: { id: true, status: true, handledById: true },
      }),
    ['OPEN'],
    { RESOLVED: 'Resolved', DISMISSED: 'Dismissed' },
    (r) => r.handledById
  ),
  // Settled once it's published, given a new time, taken off the schedule or deleted
  'community-schedule': (notices) =>
    byItem(
      notices,
      (ids) =>
        prisma.communityPost.findMany({
          where: { id: { in: ids } },
          select: { id: true, status: true, scheduleProblem: true, updatedById: true },
        }),
      (_n, p) => {
        if (p.status === 'SCHEDULED') {
          return p.scheduleProblem ? null : { outcome: 'Given a new time', byId: p.updatedById };
        }
        return p.status === 'PUBLISHED'
          ? { outcome: 'Published' }
          : { outcome: 'Taken off the schedule', byId: p.updatedById };
      }
    ),
  // A refund Razorpay couldn't complete: settled once another refund on the
  // same payment is under way or done, or the order ended up fully refunded
  'failed-refund': async (notices) => {
    const failed = await prisma.refund.findMany({
      where: { id: { in: itemIds(notices) } },
      select: { id: true, paymentId: true, createdAt: true, order: { select: { status: true } } },
    });
    const retries = failed.length
      ? await prisma.refund.findMany({
          where: {
            paymentId: { in: [...new Set(failed.map((f) => f.paymentId))] },
            status: { in: [RefundStatus.PENDING, RefundStatus.PROCESSED] },
          },
          select: { paymentId: true, createdAt: true, initiatedById: true },
        })
      : [];
    const byId = new Map(failed.map((f) => [f.id, f]));
    return notices.flatMap((n): Verdict[] => {
      const f = byId.get(n.itemId);
      if (!f) return [{ id: n.id, outcome: GONE }];
      const retry = retries.find((r) => r.paymentId === f.paymentId && r.createdAt > f.createdAt);
      if (retry) return [{ id: n.id, outcome: 'Retried', byId: retry.initiatedById }];
      if (f.order.status === OrderStatus.REFUNDED) return [{ id: n.id, outcome: 'Refunded' }];
      return [];
    });
  },
  quote: (notices) =>
    byItem(
      notices,
      (ids) =>
        prisma.quoteRequest.findMany({
          where: { id: { in: ids } },
          select: { id: true, status: true, assignedToId: true },
        }),
      (_n, q) => {
        if (q.status !== QuoteRequestStatus.NEW) {
          return { outcome: QUOTE_LABELS[q.status] ?? 'Handled' };
        }
        return q.assignedToId ? { outcome: 'Taken', byId: q.assignedToId } : null;
      }
    ),
  // Keyed by Razorpay's dispute id, which the notification links to
  dispute: (notices) =>
    byItem(
      notices,
      async (ids) =>
        (
          await prisma.dispute.findMany({
            where: { razorpayDisputeId: { in: ids } },
            select: { razorpayDisputeId: true, status: true },
          })
        ).map((d) => ({ id: d.razorpayDisputeId, status: d.status })),
      (_n, d) =>
        d.status === DisputeStatus.OPEN ? null : { outcome: DISPUTE_LABELS[d.status] ?? 'Handled' }
    ),
  // Keyed by the payment: settled once every signal on it is reviewed
  fraud: async (notices) => {
    const signals = await prisma.fraudSignalEvent.findMany({
      where: { paymentId: { in: itemIds(notices) } },
      select: { paymentId: true, reviewedAt: true, reviewedById: true },
      orderBy: { reviewedAt: 'desc' },
    });
    return notices.flatMap((n): Verdict[] => {
      const mine = signals.filter((s) => s.paymentId === n.itemId);
      if (mine.some((s) => !s.reviewedAt)) return [];
      return [
        mine.length
          ? { id: n.id, outcome: 'Reviewed', byId: mine[0].reviewedById }
          : { id: n.id, outcome: GONE },
      ];
    });
  },
  'job-report': closedUnless(
    (ids) =>
      prisma.jobReport.findMany({
        where: { id: { in: ids } },
        select: { id: true, status: true, handledBy: true },
      }),
    [JobReportStatus.OPEN],
    { [JobReportStatus.ACTIONED]: 'Actioned', [JobReportStatus.DISMISSED]: 'Dismissed' },
    (r) => r.handledBy
  ),
  'optout-request': closedUnless(
    (ids) =>
      prisma.employerOptOutRequest.findMany({
        where: { id: { in: ids } },
        select: { id: true, status: true, handledBy: true },
      }),
    [OptOutRequestStatus.OPEN, OptOutRequestStatus.PENDING_CONFIRMATION],
    { [OptOutRequestStatus.ACTIONED]: 'Actioned', [OptOutRequestStatus.DISMISSED]: 'Dismissed' },
    (r) => r.handledBy
  ),
  'suspect-run': (notices) =>
    byItem(
      notices,
      (ids) =>
        prisma.jobIngestRun.findMany({
          where: { id: { in: ids } },
          select: { id: true, suspectDecision: true, decidedBy: true },
        }),
      (_n, r) =>
        r.suspectDecision
          ? {
              outcome:
                r.suspectDecision === 'CONFIRMED'
                  ? 'Confirmed'
                  : r.suspectDecision === 'APPLIED'
                    ? 'Changes applied'
                    : 'Ignored',
              byId: r.decidedBy,
            }
          : null
    ),
  // Connect your ATS requests: settled once approved (by a reviewer, or by the
  // website check as 'system'), declined, or withdrawn by the employer.
  'ats-connect': closedUnless(
    (ids) =>
      prisma.atsConnectRequest.findMany({
        where: { id: { in: ids } },
        select: { id: true, status: true, decidedBy: true },
      }),
    [AtsConnectRequestStatus.PENDING],
    {
      [AtsConnectRequestStatus.APPROVED]: 'Connected',
      [AtsConnectRequestStatus.DECLINED]: 'Declined',
      [AtsConnectRequestStatus.WITHDRAWN]: 'Withdrawn by the employer',
      [AtsConnectRequestStatus.REVOKED]: 'Disconnected by Hire Adda',
    },
    (r) => (r.decidedBy && r.decidedBy !== 'system' ? r.decidedBy : null)
  ),
  // A job sent for review: settled once it is decided (by a reviewer, or by
  // the company getting verified) or the employer takes it back
  'job-review': (notices) =>
    byItem(
      notices,
      (ids) =>
        prisma.jobReview.findMany({
          where: { id: { in: ids } },
          select: { id: true, decision: true, decidedById: true, autoApproved: true },
        }),
      (_n, r) =>
        r.decision === JobReviewDecision.APPROVED
          ? r.autoApproved
            ? { outcome: 'Went live: the company was verified' }
            : { outcome: 'Approved', byId: r.decidedById }
          : r.decision === JobReviewDecision.REJECTED
            ? { outcome: 'Not approved', byId: r.decidedById }
            : r.decision === JobReviewDecision.WITHDRAWN
              ? { outcome: 'Taken back by the employer' }
              : null
    ),
};

// ── Finding the notices ─────────────────────────────────────────────────

/** Ticket notices sent before `workItem`, told apart by their titles */
const LEGACY_TICKET_EVENTS: Array<[RegExp, string]> = [
  [/^new ticket/i, 'new'],
  [/^reply on/i, 'reply'],
  [/^assigned to you/i, 'assigned'],
  [/^sla missed/i, 'sla'],
  [/^escalation/i, 'escalation'],
];

const TICKET_LINK = /^\/admin\/tickets\/([A-Za-z0-9_-]+)$/;

const isKind = (kind: string): kind is WorkKind => (KINDS as readonly string[]).includes(kind);

const metaOf = (value: Prisma.JsonValue): Prisma.JsonObject =>
  value && typeof value === 'object' && !Array.isArray(value) ? value : {};

interface Row {
  id: string;
  userId: string;
  createdAt: Date;
  title: string;
  link: string | null;
  category: string | null;
  metadata: Prisma.JsonValue;
}

function noticeOf(row: Row): (Notice & { kind: WorkKind }) | null {
  const meta = metaOf(row.metadata);
  const base = { id: row.id, userId: row.userId, createdAt: row.createdAt };
  if (typeof meta.workItem === 'string') {
    const at = meta.workItem.indexOf(':');
    const kind = meta.workItem.slice(0, at);
    const itemId = meta.workItem.slice(at + 1);
    if (at < 1 || !itemId || !isKind(kind)) return null;
    const event = typeof meta.workEvent === 'string' ? meta.workEvent : null;
    return { ...base, kind, itemId, event };
  }
  const ticket = row.link?.match(TICKET_LINK);
  if (ticket) {
    const event = LEGACY_TICKET_EVENTS.find(([pattern]) => pattern.test(row.title))?.[1] ?? null;
    return { ...base, kind: 'ticket', itemId: ticket[1], event };
  }
  if (row.category === 'admin' && typeof meta.requestId === 'string') {
    return { ...base, kind: 'verification', itemId: meta.requestId, event: null };
  }
  return null;
}

/** The notifications that may be about work (the legacy ones included) */
function workFilter(scope?: { kind: WorkKind; id: string }): Prisma.NotificationWhereInput[] {
  if (!scope) {
    return [
      { metadata: { path: ['workItem'], string_contains: ':' } },
      { link: { startsWith: '/admin/tickets/' } },
      { category: 'admin', metadata: { path: ['requestId'], string_contains: '-' } },
    ];
  }
  const filters: Prisma.NotificationWhereInput[] = [
    { metadata: { path: ['workItem'], equals: `${scope.kind}:${scope.id}` } },
  ];
  if (scope.kind === 'ticket') filters.push({ link: `/admin/tickets/${scope.id}` });
  if (scope.kind === 'verification') {
    filters.push({ category: 'admin', metadata: { path: ['requestId'], equals: scope.id } });
  }
  return filters;
}

const MAX_NOTICES = 5_000;

// ── Settling ────────────────────────────────────────────────────────────

/**
 * Mark staff notifications about work that no longer waits on their reader
 * as read, noting what happened. All of them, or one item's. Returns how
 * many it settled.
 */
export async function settleWorkItems(scope?: { kind: WorkKind; id: string }): Promise<number> {
  const staff = await prisma.user.findMany({
    where: { role: { in: [Role.ADMIN, Role.SUPER_ADMIN] } },
    select: { id: true },
  });
  if (staff.length === 0) return 0;
  const rows: Row[] = await prisma.notification.findMany({
    where: { userId: { in: staff.map((s) => s.id) }, isRead: false, OR: workFilter(scope) },
    select: {
      id: true,
      userId: true,
      createdAt: true,
      title: true,
      link: true,
      category: true,
      metadata: true,
    },
    orderBy: { createdAt: 'desc' },
    take: MAX_NOTICES,
  });

  const byKind = new Map<WorkKind, Notice[]>();
  for (const row of rows) {
    const notice = noticeOf(row);
    if (!notice) continue;
    const list = byKind.get(notice.kind);
    if (list) list.push(notice);
    else byKind.set(notice.kind, [notice]);
  }
  const verdicts: Verdict[] = [];
  for (const [kind, notices] of byKind) {
    try {
      verdicts.push(...(await JUDGES[kind](notices)));
    } catch (err) {
      logger.warn('Staff notifications not checked', {
        kind,
        err: err instanceof Error ? err.message : err,
      });
    }
  }
  if (verdicts.length === 0) return 0;

  const names = await staffNames(verdicts.flatMap((v) => (v.byId && !v.by ? [v.byId] : [])));
  const rowById = new Map(rows.map((r) => [r.id, r]));
  const at = new Date();
  const readers = new Set<string>();
  let settled = 0;
  for (const v of verdicts) {
    const row = rowById.get(v.id);
    if (!row) continue;
    const handled: HandledNote = {
      at: at.toISOString(),
      outcome: v.outcome,
      by: v.by ?? (v.byId ? (names.get(v.byId) ?? null) : null),
    };
    const { count } = await prisma.notification.updateMany({
      where: { id: v.id, isRead: false },
      data: {
        isRead: true,
        readAt: at,
        metadata: { ...metaOf(row.metadata), handled },
      },
    });
    if (count) {
      settled += count;
      readers.add(row.userId);
    }
  }
  await refreshBells(readers);
  return settled;
}

/**
 * Settle one item's staff notifications now, after an action that may have
 * handled it. Never throws; the minute sweep catches anything missed.
 */
export function settleWorkItem(kind: WorkKind, id: string): void {
  settleWorkItems({ kind, id }).catch((err) =>
    logger.warn('Staff notifications not settled', {
      kind,
      id,
      err: err instanceof Error ? err.message : err,
    })
  );
}

/** Staff members' names; ids that aren't people ("system") are left out */
async function staffNames(ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(ids)] } },
    select: { id: true, firstName: true, lastName: true },
  });
  return new Map(
    users.flatMap((u) => {
      const name = [u.firstName, u.lastName].filter(Boolean).join(' ').trim();
      return name ? [[u.id, name] as [string, string]] : [];
    })
  );
}

/** Tell open bells to reload; without Socket.IO here, their 30 s poll does it */
async function refreshBells(userIds: Set<string>): Promise<void> {
  if (userIds.size === 0) return;
  try {
    const { getIO } = await import('../socket');
    const io = getIO();
    for (const userId of userIds) io.to(`user:${userId}`).emit('notifications:changed');
  } catch {
    // Socket.IO isn't running in this process
  }
}
