/**
 * The Assisted Hiring sweep (every 15 minutes: jobs/assisted-hiring.queue.ts)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * First, always: a paid `ASSIST_HIRING` order with no request (the payment
 * hook failed) gets its request opened.
 *
 * Then, against the targets in Assisted Hiring settings:
 *  · nobody has claimed a paid request → the specialists;
 *  · the requirement call isn't booked → the specialist (or the queue);
 *  · the validity ends soon, or has ended, with nothing delivered → the
 *    specialist and the managers (`assisted_hiring.assign`); an overdue
 *    request is never cancelled on its own, staff extend or close it;
 *  · the call is coming up → the employer's team and the specialist;
 *  · the brief is still empty → the employer's team;
 *  · a delivered request reached the later of its validity end and the
 *    configured days after the latest delivery → closed, and the employer
 *    is asked to rate it.
 *
 * Each alert goes once per request (its marker column is set first, with a
 * conditional update, so two runs can't both send it). Extending a request
 * clears its due-soon and overdue markers; moving the call clears the
 * reminder.
 */
import {
  AssistedHiringActor,
  AssistedHiringStatus,
  OrderStatus,
  PlanCategory,
} from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { getAssistedHiringSettings } from './assisted-hiring-settings.service';
import {
  LIVE_STATUSES,
  OPEN_STATUSES,
  createRequestFromOrder,
  recordEvent,
  roleLabel,
} from './assisted-hiring.service';
import {
  googleCalendarUrl,
  requestUrl,
  staffMember,
  staffUrl,
  staffWith,
  tellEmployerTeam,
  tellStaff,
  type Person,
} from './assisted-hiring-notify';

const S = AssistedHiringStatus;
const BATCH = 100;

type MarkerField =
  | 'unclaimedAlertAt'
  | 'callDueAlertAt'
  | 'dueSoonAlertAt'
  | 'overdueAlertAt'
  | 'callReminderSentAt'
  | 'briefNudgeSentAt';

/** Claim the right to send one alert for a request (true: this run sends it). */
async function mark(id: string, field: MarkerField): Promise<boolean> {
  const res = await prisma.assistedHiringRequest.updateMany({
    where: { id, [field]: null },
    data: { [field]: new Date() },
  });
  return res.count === 1;
}

const INCLUDE = { company: { select: { companyName: true } } } as const;

async function alertStaff(
  people: Person[],
  req: {
    id: string;
    reference: string | null;
    roleTitle: string;
    company: { companyName: string } | null;
  },
  headline: string,
  detail: string,
  tone: 'info' | 'warning' | 'danger',
  /** `people` are everyone who can claim it (tellStaff) */
  claimable = false
): Promise<void> {
  const reference = req.reference ?? req.id.slice(0, 8);
  const companyName = req.company?.companyName ?? 'A company';
  const { assistedHiringStaffAlertEmail } = await import('../templates/email/assisted-hiring');
  await tellStaff(people, {
    title: `${reference}: ${headline}`,
    message: `${companyName}. ${detail}`,
    link: `/super-admin/assisted-hiring/${req.id}`,
    type: tone === 'info' ? 'INFO' : 'WARNING',
    requestId: req.id,
    claimable,
    email: (p) =>
      assistedHiringStaffAlertEmail({
        name: p.firstName ?? 'there',
        reference,
        roleTitle: req.roleTitle,
        companyName,
        headline,
        detail,
        tone,
        link: staffUrl(req.id),
      }),
  });
}

/** The specialist and the managers (deduplicated by tellStaff). */
async function ownerAndManagers(assignedAdminId: string | null): Promise<Person[]> {
  const owner = await staffMember(assignedAdminId);
  const managers = await staffWith('assisted_hiring.assign');
  return owner ? [owner, ...managers] : managers;
}

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000);
const hoursAhead = (h: number) => new Date(Date.now() + h * 3_600_000);
const shortDate = (d: Date) =>
  d.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });

export async function runAssistedHiringSweep(): Promise<Record<string, number>> {
  const settings = await getAssistedHiringSettings({ fresh: true });
  const counts: Record<string, number> = {
    opened: 0,
    unclaimed: 0,
    callDue: 0,
    dueSoon: 0,
    overdue: 0,
    callReminders: 0,
    briefNudges: 0,
    autoCompleted: 0,
  };

  // ── A paid order whose request never opened (the payment hook failed) ──
  // Not part of the switchable automation: the order paid for the request.
  const orphans = await prisma.order.findMany({
    where: {
      status: { in: [OrderStatus.PAID, OrderStatus.PARTIALLY_REFUNDED] },
      // Any Assisted Hiring plan (27 Nov 2026): the fixed one, and each
      // accepted offer's own plan
      plan: { category: PlanCategory.EMPLOYER_ASSISTED_HIRING },
      assistedHiringRequest: { is: null },
      // Emptied when the buyer's account is deleted, and its request with it
      userId: { not: null },
      // Older than the payment hook's own attempt, within a month of payment
      paidAt: { gte: hoursAgo(30 * 24), lte: new Date(Date.now() - 5 * 60_000) },
    },
    select: { id: true },
    take: BATCH,
  });
  for (const order of orphans) {
    try {
      await createRequestFromOrder(order.id);
      counts.opened++;
      logger.warn(`Assisted hiring: opened the missing request for order ${order.id}`);
    } catch (err) {
      logger.error('Assisted hiring: the missing request could not be opened', {
        orderId: order.id,
        err: err instanceof Error ? err.message : err,
      });
    }
  }

  if (!settings.automation.enabled) return { ...counts, skipped: 1 };
  const now = new Date();

  // ── Nobody has claimed it ──
  const unclaimed = await prisma.assistedHiringRequest.findMany({
    where: {
      status: { in: LIVE_STATUSES },
      assignedAdminId: null,
      unclaimedAlertAt: null,
      createdAt: { lt: hoursAgo(settings.sla.claimWithinHours) },
    },
    include: INCLUDE,
    take: BATCH,
  });
  if (unclaimed.length) {
    const claimers = await staffWith('assisted_hiring.claim');
    for (const req of unclaimed) {
      if (!(await mark(req.id, 'unclaimedAlertAt'))) continue;
      await alertStaff(
        claimers,
        req,
        'Still unclaimed',
        `Nobody has claimed it in ${settings.sla.claimWithinHours} hours.`,
        'warning',
        true
      );
      counts.unclaimed++;
    }
  }

  // ── The call isn't booked ──
  const callDue = await prisma.assistedHiringRequest.findMany({
    where: {
      status: S.PENDING,
      callScheduledAt: null,
      callDueAlertAt: null,
      createdAt: { lt: hoursAgo(settings.sla.callWithinHours) },
    },
    include: INCLUDE,
    take: BATCH,
  });
  for (const req of callDue) {
    if (!(await mark(req.id, 'callDueAlertAt'))) continue;
    const owner = await staffMember(req.assignedAdminId);
    await alertStaff(
      owner ? [owner] : await staffWith('assisted_hiring.claim'),
      req,
      'Call not booked',
      `The requirement call should have been booked within ${settings.sla.callWithinHours} hours of the purchase.`,
      'warning',
      !owner
    );
    counts.callDue++;
  }

  // ── Nearly due, nothing delivered ──
  const dueSoon = await prisma.assistedHiringRequest.findMany({
    where: {
      status: { in: OPEN_STATUSES },
      dueSoonAlertAt: null,
      expiresAt: { gte: now, lte: hoursAhead(settings.sla.dueSoonHours) },
    },
    include: INCLUDE,
    take: BATCH,
  });
  for (const req of dueSoon) {
    if (!(await mark(req.id, 'dueSoonAlertAt'))) continue;
    await alertStaff(
      await ownerAndManagers(req.assignedAdminId),
      req,
      'Due soon',
      req.deliveryCount > 0
        ? `The engagement ends ${shortDate(req.expiresAt!)} IST and not every role has its candidates yet (or the extra ones asked for).`
        : `The engagement ends ${shortDate(req.expiresAt!)} IST and nothing has been delivered yet.`,
      'warning'
    );
    counts.dueSoon++;
  }

  // ── Overdue ──
  const overdue = await prisma.assistedHiringRequest.findMany({
    where: { status: { in: OPEN_STATUSES }, overdueAlertAt: null, expiresAt: { lt: now } },
    include: INCLUDE,
    take: BATCH,
  });
  for (const req of overdue) {
    if (!(await mark(req.id, 'overdueAlertAt'))) continue;
    await alertStaff(
      await ownerAndManagers(req.assignedAdminId),
      req,
      'Overdue',
      req.deliveryCount > 0
        ? `The engagement ended ${shortDate(req.expiresAt!)} IST before every role had its candidates (or the extra ones asked for). Deliver the rest, extend it with a reason, or mark it completed.`
        : `The engagement ended ${shortDate(req.expiresAt!)} IST without a delivery. Deliver, extend it with a reason, or cancel it.`,
      'danger'
    );
    await recordEvent({
      requestId: req.id,
      action: 'SLA_OVERDUE',
      actor: AssistedHiringActor.SYSTEM,
      data: { expiresAt: req.expiresAt?.toISOString() },
    });
    counts.overdue++;
  }

  // ── The call is coming up ──
  const calls = await prisma.assistedHiringRequest.findMany({
    where: {
      status: { in: OPEN_STATUSES },
      callReminderSentAt: null,
      callHeldAt: null,
      callScheduledAt: { gte: now, lte: hoursAhead(settings.automation.callReminderHours) },
    },
    include: INCLUDE,
    take: BATCH,
  });
  if (calls.length) {
    const { assistedHiringCallReminderEmail, callTime } =
      await import('../templates/email/assisted-hiring');
    for (const req of calls) {
      if (!(await mark(req.id, 'callReminderSentAt'))) continue;
      const at = req.callScheduledAt!;
      const when = callTime(at);
      const reference = req.reference ?? req.id.slice(0, 8);
      const calendarUrl = googleCalendarUrl({
        title: `Hire Adda requirement call: ${roleLabel(req.roleTitle)}`,
        start: at,
        minutes: req.callDurationMinutes ?? 30,
        details: `Assisted Hiring ${reference}. ${requestUrl(req.id)}`,
        location: req.callMeetingLink,
      });
      await tellEmployerTeam(req, {
        title: 'Your requirement call is coming up',
        message: `${when}${req.callMeetingLink ? '. The meeting link is on the request page.' : '.'}`,
        email: (p) =>
          assistedHiringCallReminderEmail({
            name: p.firstName ?? 'there',
            reference,
            roleTitle: req.roleTitle,
            callAt: at,
            meetingLink: req.callMeetingLink,
            requestUrl: requestUrl(req.id),
            calendarUrl,
          }),
        whatsapp: async () => {
          const { assistedHiringCallReminderWhatsapp } = await import('../templates/whatsapp');
          return assistedHiringCallReminderWhatsapp(
            roleLabel(req.roleTitle),
            when,
            requestUrl(req.id)
          );
        },
        method: 'assistedHiringCallReminder',
        push: true,
      });
      const owner = await staffMember(req.assignedAdminId);
      if (owner) {
        await tellStaff([owner], {
          title: `${reference}: call at ${when}`,
          message: `${req.company?.companyName ?? 'The employer'}, ${roleLabel(req.roleTitle)}.`,
          link: `/super-admin/assisted-hiring/${req.id}`,
          requestId: req.id,
        });
      }
      counts.callReminders++;
    }
  }

  // ── The brief is still empty ──
  const briefs = await prisma.assistedHiringRequest.findMany({
    where: {
      status: { in: [S.PENDING, S.CALL_SCHEDULED] },
      requirementSubmittedAt: null,
      briefNudgeSentAt: null,
      createdAt: { lt: hoursAgo(settings.automation.briefNudgeHours) },
    },
    // Roles still without a brief, for the wording (27 Nov 2026)
    include: { _count: { select: { roles: { where: { briefSubmittedAt: null } } } } },
    take: BATCH,
  });
  if (briefs.length) {
    const { assistedHiringBriefNudgeEmail } = await import('../templates/email/assisted-hiring');
    for (const req of briefs) {
      if (!(await mark(req.id, 'briefNudgeSentAt'))) continue;
      const reference = req.reference ?? req.id.slice(0, 8);
      const rolesMissing = req._count.roles;
      await tellEmployerTeam(req, {
        title:
          rolesMissing > 1 ? `Tell us about your ${rolesMissing} roles` : 'Tell us about the role',
        message:
          rolesMissing > 1
            ? `${reference}: a few lines on each role gets your specialist going.`
            : `${reference}: a few lines on the role gets your specialist going.`,
        email: (p) =>
          assistedHiringBriefNudgeEmail({
            name: p.firstName ?? 'there',
            reference,
            expiresAt: req.expiresAt,
            requestUrl: requestUrl(req.id),
            rolesMissing,
          }),
        // The paid service waits on this: WhatsApp too (11 Nov 2026)
        whatsapp: async () => {
          const { assistedHiringBriefReminderWhatsapp } = await import('../templates/whatsapp');
          return assistedHiringBriefReminderWhatsapp(reference, requestUrl(req.id));
        },
        method: 'assistedHiringBriefReminder',
        push: true,
      });
      counts.briefNudges++;
    }
  }

  // ── Delivered requests whose engagement is over ──
  const doneBy = new Date(now.getTime() - settings.automation.autoCompleteAfterDays * 86_400_000);
  const finished = await prisma.assistedHiringRequest.findMany({
    where: {
      status: S.DELIVERED,
      deliveredAt: { lte: doneBy },
      OR: [{ expiresAt: null }, { expiresAt: { lt: now } }],
    },
    take: BATCH,
  });
  if (finished.length) {
    const { assistedHiringCompletedEmail } = await import('../templates/email/assisted-hiring');
    for (const req of finished) {
      const res = await prisma.assistedHiringRequest.updateMany({
        where: { id: req.id, status: S.DELIVERED },
        data: { status: S.COMPLETED, completedAt: new Date(), completedById: null },
      });
      if (res.count === 0) continue;
      await recordEvent({
        requestId: req.id,
        action: 'COMPLETED',
        actor: AssistedHiringActor.SYSTEM,
        visible: true,
        data: { automatic: true },
      });
      const reference = req.reference ?? req.id.slice(0, 8);
      await tellEmployerTeam(req, {
        title: 'Your Assisted Hiring request is complete',
        message: `${reference}: how did we do? Rate the service on the request page.`,
        type: 'SUCCESS',
        email: (p) =>
          assistedHiringCompletedEmail({
            name: p.firstName ?? 'there',
            reference,
            roleTitle: req.roleTitle,
            automatic: true,
            requestUrl: requestUrl(req.id),
          }),
        push: true,
      });
      counts.autoCompleted++;
    }
  }

  if (Object.values(counts).some((n) => n > 0)) {
    logger.info('Assisted hiring sweep', counts);
  }
  return counts;
}
