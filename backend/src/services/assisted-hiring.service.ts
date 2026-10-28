/**
 * Assisted Hiring — the done-for-you engagement (₹1,499 `ASSIST_HIRING`)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The plan promises a requirement call, one role, help setting the job post
 * up, 4–5 matched CVs by email, fast sourcing and WhatsApp support, inside
 * a 7-day validity. A request carries the engagement from the purchase to
 * its close; this file holds what both sides share and the employer's side.
 * Hire Adda's team works through `assisted-hiring-staff.service.ts`; the
 * sweep (`assisted-hiring-sla.ts`) sends reminders and closes delivered
 * requests.
 *
 * Lifecycle (every transition checked here, atomically, against the status
 * it starts from; a request that moved meanwhile answers 409):
 *
 *   PENDING ──call booked──▶ CALL_SCHEDULED ──sourcing──▶ IN_PROGRESS
 *      └────────────sourcing────────────────────────────────▲   │ deliver
 *                                         more requested ┌──┘   ▼
 *                                                        └── DELIVERED ──▶ COMPLETED
 *   anything not closed ──▶ CANCELLED (a reason; a full refund does it too)
 *
 * The request belongs to the company whose team it serves (`companyId`), so
 * the owner and every member with `services.manage` see it, and a handover
 * keeps it. The employer sees only delivered profiles and the history meant
 * for them (status changes, deliveries, messages): internal notes, the call
 * summary and undelivered candidates stay with the team. Delivered CVs are
 * streamed (and stamped) by the API; delivered Hire Adda candidates' contact
 * details unlock for the company (cv-unlock.service). Each delivered CV uses
 * one `MATCHED_PROFILE_EMAIL` credit of the plan (best effort: the order
 * already paid for the work).
 */
import type { Prisma } from '@prisma/client';
import {
  AssistedHiringActor,
  AssistedHiringProfileFeedback,
  AssistedHiringSource,
  AssistedHiringStatus,
} from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError, BadRequestError, NotFoundError } from '../exceptions';
import type { EmployerContext } from './employer-context.service';
import {
  getAssistedHiringSettings,
  type AssistedHiringSettings,
} from './assisted-hiring-settings.service';
import {
  appUrl,
  displayName,
  requestUrl,
  staffMember,
  staffUrl,
  staffWith,
  tellEmployerTeam,
  tellStaff,
} from './assisted-hiring-notify';
import { cvSourceOf, discardCv, readProfileCv } from './assisted-hiring-files';

export { AssistedHiringStatus };

const S = AssistedHiringStatus;

export const PLACEHOLDER_ROLE = 'To be discussed on call';
export const PLACEHOLDER_REQUIREMENT = 'Awaiting requirement-discussion call.';

/** Being worked: before delivery */
export const OPEN_STATUSES: AssistedHiringStatus[] = [S.PENDING, S.CALL_SCHEDULED, S.IN_PROGRESS];
/** Not closed yet */
export const LIVE_STATUSES: AssistedHiringStatus[] = [...OPEN_STATUSES, S.DELIVERED];

/** How a status reads in a sentence ("This request is being sourced"). */
export const STATUS_PHRASE: Record<AssistedHiringStatus, string> = {
  PENDING: 'waiting for its call to be booked',
  CALL_SCHEDULED: 'waiting for its call',
  IN_PROGRESS: 'being sourced',
  DELIVERED: 'delivered',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled',
};

/** Where a staff action came from, for its audit entry. */
export interface RequestMeta {
  ip?: string | null;
  userAgent?: string | null;
}

/** The role, or a neutral phrase while the brief still holds the placeholder. */
export const roleLabel = (roleTitle: string | null | undefined) =>
  roleTitle && roleTitle !== PLACEHOLDER_ROLE ? roleTitle : 'your role';

// =====================================================================
// History and audit
// =====================================================================

/**
 * A row in the request's history (and, for the team's actions, the audit
 * log under `ASSISTED_HIRING_<action>`). Never throws.
 */
export async function recordEvent(args: {
  requestId: string;
  action: string;
  actor: AssistedHiringActor;
  actorUserId?: string | null;
  /** The employer sees it */
  visible?: boolean;
  body?: string | null;
  data?: Record<string, unknown> | null;
  /** Audit a staff action (with where it came from) */
  audit?: { request?: RequestMeta | null; details?: Record<string, unknown> };
}): Promise<void> {
  try {
    await prisma.assistedHiringEvent.create({
      data: {
        requestId: args.requestId,
        action: args.action,
        actor: args.actor,
        actorUserId: args.actorUserId ?? null,
        visibleToEmployer: Boolean(args.visible),
        body: args.body ?? null,
        data: (args.data ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });
  } catch (err) {
    logger.warn(`Assisted hiring event not recorded: ${args.action}`, {
      requestId: args.requestId,
      err: err instanceof Error ? err.message : err,
    });
  }
  if (!args.audit || !args.actorUserId) return;
  try {
    const { AuditService } = await import('./audit.service');
    await AuditService.log({
      action: `ASSISTED_HIRING_${args.action}`,
      entity: 'AssistedHiringRequest',
      entityId: args.requestId,
      performedBy: args.actorUserId,
      details: { ...(args.data ?? {}), ...(args.audit.details ?? {}) },
      ipAddress: args.audit.request?.ip ?? undefined,
      userAgent: args.audit.request?.userAgent ?? undefined,
    });
  } catch (err) {
    logger.warn(`Assisted hiring audit not written: ${args.action}`, {
      err: err instanceof Error ? err.message : err,
    });
  }
}

// =====================================================================
// State and loading
// =====================================================================

function stateError(status: AssistedHiringStatus, verb: string): AppError {
  return new AppError(
    `This request is ${STATUS_PHRASE[status]}, so it can't be ${verb}.`,
    409,
    'INVALID_STATE'
  );
}

/** Refuse unless the request is in one of `allowed`. */
export function assertStatus(
  req: { status: AssistedHiringStatus },
  allowed: AssistedHiringStatus[],
  verb: string
): void {
  if (!allowed.includes(req.status)) throw stateError(req.status, verb);
}

/**
 * Move a request from one of `from` with `data`, atomically: a request that
 * changed in the meantime is refused with its current state.
 */
export async function transition(
  id: string,
  from: AssistedHiringStatus[],
  data: Prisma.AssistedHiringRequestUpdateManyMutationInput,
  verb: string,
  extraWhere: Prisma.AssistedHiringRequestWhereInput = {}
): Promise<void> {
  const res = await prisma.assistedHiringRequest.updateMany({
    where: { id, status: { in: from }, ...extraWhere },
    data,
  });
  if (res.count === 1) return;
  const current = await prisma.assistedHiringRequest.findUnique({
    where: { id },
    select: { status: true },
  });
  if (!current) throw new NotFoundError('Request not found');
  if (!from.includes(current.status)) throw stateError(current.status, verb);
  throw new AppError('This request changed a moment ago. Reload it and try again.', 409, 'CHANGED');
}

export const isExpired = (req: { expiresAt: Date | null }, now = new Date()) =>
  Boolean(req.expiresAt && req.expiresAt.getTime() < now.getTime());

/** Service-level flags for a request at `now`. */
export function slaFlags(
  req: {
    status: AssistedHiringStatus;
    assignedAdminId: string | null;
    createdAt: Date;
    expiresAt: Date | null;
    callScheduledAt: Date | null;
  },
  settings: AssistedHiringSettings,
  now = new Date()
) {
  const open = OPEN_STATUSES.includes(req.status);
  const hoursSince = (now.getTime() - req.createdAt.getTime()) / 3_600_000;
  const hoursLeft = req.expiresAt ? (req.expiresAt.getTime() - now.getTime()) / 3_600_000 : null;
  return {
    open,
    overdue: open && hoursLeft !== null && hoursLeft < 0,
    dueSoon: open && hoursLeft !== null && hoursLeft >= 0 && hoursLeft <= settings.sla.dueSoonHours,
    unclaimedTooLong:
      LIVE_STATUSES.includes(req.status) &&
      !req.assignedAdminId &&
      hoursSince > settings.sla.claimWithinHours,
    callNotBooked:
      req.status === S.PENDING && !req.callScheduledAt && hoursSince > settings.sla.callWithinHours,
    hoursLeft: hoursLeft === null ? null : Math.round(hoursLeft * 10) / 10,
  };
}

/** The account whose plan a delivery draws on: the company's current owner, else the buyer. */
export async function billingUserOf(req: {
  companyId: string | null;
  employerId: string;
}): Promise<string> {
  if (req.companyId) {
    const company = await prisma.companyProfile.findUnique({
      where: { id: req.companyId },
      select: { userId: true },
    });
    if (company?.userId) return company.userId;
  }
  return req.employerId;
}

// =====================================================================
// Opening a request
// =====================================================================

const REFERENCE_LOCK = 'assisted_hiring_reference';

/** The next reference, AH-000001 upwards (under a transaction lock). */
export async function allocateReference(tx: Prisma.TransactionClient): Promise<string> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${REFERENCE_LOCK}))`;
  const rows = await tx.$queryRaw<Array<{ max: number | null }>>`
    SELECT MAX(CAST(SUBSTRING("reference" FROM 4) AS INTEGER)) AS max
    FROM "AssistedHiringRequest" WHERE "reference" ~ '^AH-[0-9]+$'`;
  return `AH-${String(Number(rows[0]?.max ?? 0) + 1).padStart(6, '0')}`;
}

/** Tell the employer's team the request is open, and the queue that it needs someone. */
export async function announceNewRequest(requestId: string): Promise<void> {
  const req = await prisma.assistedHiringRequest.findUnique({
    where: { id: requestId },
    include: { company: { select: { companyName: true } } },
  });
  if (!req) return;
  const { assistedHiringOpenedEmail, assistedHiringStaffAlertEmail } =
    await import('../templates/email/assisted-hiring');
  const reference = req.reference ?? req.id.slice(0, 8);
  await tellEmployerTeam(req, {
    title: 'Your Assisted Hiring request is open',
    message: `Tell us about the role (${reference}) so your specialist can get started.`,
    type: 'SUCCESS',
    email: (p) =>
      assistedHiringOpenedEmail({
        name: p.firstName ?? 'there',
        reference,
        expiresAt: req.expiresAt,
        requestUrl: requestUrl(req.id),
        manual: req.source === AssistedHiringSource.MANUAL,
      }),
  });
  if (req.assignedAdminId) return;
  const companyName = req.company?.companyName ?? 'A company';
  await tellStaff(await staffWith('assisted_hiring.claim'), {
    title: `New Assisted Hiring request ${reference}`,
    message: `${companyName} ${req.source === AssistedHiringSource.MANUAL ? 'has a new request' : 'bought Assisted Hiring'}. Claim it to get started.`,
    link: `/super-admin/assisted-hiring/${req.id}`,
    requestId: req.id,
    claimable: true,
    email: (p) =>
      assistedHiringStaffAlertEmail({
        name: p.firstName ?? 'there',
        reference,
        roleTitle: req.roleTitle,
        companyName,
        headline: 'New request: needs a specialist',
        detail: req.expiresAt
          ? `The engagement runs until ${req.expiresAt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}.`
          : null,
        tone: 'info',
        link: staffUrl(req.id),
      }),
  });
}

/**
 * Called from `payment.service` when an Order for ASSIST_HIRING goes PAID
 * (the webhook and the browser's verify both call it: the unique `orderId`
 * makes the second a no-op). The request starts with a placeholder brief, so
 * it can be listed and claimed before the employer types anything.
 */
export async function createRequestFromOrder(orderId: string): Promise<void> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      plan: { select: { code: true, validityDays: true } },
      user: { select: { id: true, email: true, mobileNumber: true } },
    },
  });
  if (!order || order.plan.code !== 'ASSIST_HIRING') return;
  if (await prisma.assistedHiringRequest.findUnique({ where: { orderId } })) return;

  const company = await prisma.companyProfile.findUnique({
    where: { userId: order.userId },
    select: { id: true },
  });
  const validityDays = order.plan.validityDays ?? 7;
  let createdId: string | null = null;
  try {
    createdId = await prisma.$transaction(async (tx) => {
      const reference = await allocateReference(tx);
      const row = await tx.assistedHiringRequest.create({
        data: {
          reference,
          employerId: order.userId,
          companyId: company?.id ?? null,
          orderId,
          source: AssistedHiringSource.ORDER,
          roleTitle: PLACEHOLDER_ROLE,
          requirementText: PLACEHOLDER_REQUIREMENT,
          // Whoever paid (a member can buy on the company's account)
          contactEmail: order.buyerEmail || order.user.email,
          contactPhone: order.buyerPhone || order.user.mobileNumber || null,
          startedAt: new Date(),
          expiresAt: new Date(Date.now() + validityDays * 86_400_000),
          status: S.PENDING,
        },
        select: { id: true },
      });
      return row.id;
    });
  } catch (err) {
    // The other confirmation of the same payment got there first
    if ((err as { code?: string }).code === 'P2002') return;
    throw err;
  }
  logger.info(`AssistedHiringRequest created from order ${orderId}`);
  await recordEvent({
    requestId: createdId,
    action: 'REQUEST_OPENED',
    actor: AssistedHiringActor.SYSTEM,
    visible: true,
    data: { orderId, validityDays },
  });
  await announceNewRequest(createdId);
}

// =====================================================================
// The employer's side
// =====================================================================

/** The requests an employer may see: their company's, and older ones bought before a company. */
export function employerAccessWhere(
  userId: string,
  ctx: EmployerContext | null
): Prisma.AssistedHiringRequestWhereInput {
  if (ctx) {
    return {
      OR: [{ companyId: ctx.companyId }, { companyId: null, employerId: ctx.ownerUserId }],
    };
  }
  return { employerId: userId };
}

const DELIVERED_COUNT = {
  _count: { select: { matchedProfiles: { where: { deliveredAt: { not: null } } } } },
} as const;

/** A short card for lists, the dashboard and the sidebar. */
function summaryOf(
  row: Prisma.AssistedHiringRequestGetPayload<{
    include: {
      assignedAdmin: { select: { firstName: true; lastName: true; email: true } };
      _count: { select: { matchedProfiles: true } };
    };
  }>
) {
  return {
    id: row.id,
    reference: row.reference,
    status: row.status,
    roleTitle: row.roleTitle === PLACEHOLDER_ROLE ? null : row.roleTitle,
    source: row.source,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    expired: isExpired(row),
    callScheduledAt: row.callScheduledAt,
    deliveredAt: row.deliveredAt,
    completedAt: row.completedAt,
    cancelledAt: row.cancelledAt,
    deliveredCount: row._count.matchedProfiles,
    briefSubmitted: Boolean(row.requirementSubmittedAt),
    specialist: row.assignedAdmin ? { name: displayName(row.assignedAdmin) } : null,
  };
}

export async function listEmployerRequests(userId: string, ctx: EmployerContext | null) {
  const rows = await prisma.assistedHiringRequest.findMany({
    where: employerAccessWhere(userId, ctx),
    orderBy: { createdAt: 'desc' },
    take: 100,
    include: {
      assignedAdmin: { select: { firstName: true, lastName: true, email: true } },
      ...DELIVERED_COUNT,
    },
  });
  return rows.map(summaryOf);
}

/** For the sidebar and dashboard: is there any request, and the one in progress. */
export async function employerSummary(userId: string, ctx: EmployerContext | null) {
  const where = employerAccessWhere(userId, ctx);
  const [total, active] = await Promise.all([
    prisma.assistedHiringRequest.count({ where }),
    prisma.assistedHiringRequest.findFirst({
      where: { AND: [where, { status: { in: LIVE_STATUSES } }] },
      orderBy: { createdAt: 'desc' },
      include: {
        assignedAdmin: { select: { firstName: true, lastName: true, email: true } },
        ...DELIVERED_COUNT,
      },
    }),
  ]);
  return { hasAny: total > 0, total, active: active ? summaryOf(active) : null };
}

async function findEmployerRequest(userId: string, ctx: EmployerContext | null, id: string) {
  const row = await prisma.assistedHiringRequest.findFirst({
    where: { AND: [{ id }, employerAccessWhere(userId, ctx)] },
  });
  // Someone else's request reads as not found, not as forbidden
  if (!row) throw new NotFoundError('Assisted hiring request not found');
  return row;
}

/** What the employer may do with the request now. */
function employerCan(
  row: {
    status: AssistedHiringStatus;
    expiresAt: Date | null;
    moreRequestedAt: Date | null;
    ratedAt: Date | null;
    deliveryCount: number;
  },
  totalProfiles: number,
  settings: AssistedHiringSettings
) {
  return {
    editBrief: OPEN_STATUSES.includes(row.status),
    callPreferences: row.status === S.PENDING || row.status === S.CALL_SCHEDULED,
    message: row.status !== S.CANCELLED,
    requestMore:
      settings.delivery.allowMoreRequest &&
      row.status === S.DELIVERED &&
      !row.moreRequestedAt &&
      !isExpired(row) &&
      totalProfiles < settings.delivery.maxProfiles,
    close: row.status === S.DELIVERED,
    rate: row.status === S.COMPLETED && !row.ratedAt,
    feedback: row.deliveryCount > 0 && row.status !== S.CANCELLED,
  };
}

/** The request as the employer sees it. */
export async function getEmployerRequest(userId: string, ctx: EmployerContext | null, id: string) {
  const base = await findEmployerRequest(userId, ctx, id);
  const settings = await getAssistedHiringSettings();
  const row = await prisma.assistedHiringRequest.findUniqueOrThrow({
    where: { id: base.id },
    include: {
      company: { select: { id: true, companyName: true } },
      assignedAdmin: { select: { firstName: true, lastName: true, email: true } },
      order: { select: { id: true, receiptNumber: true, paidAt: true } },
      jobPost: { select: { id: true, title: true, status: true, slug: true } },
      matchedProfiles: {
        where: { deliveredAt: { not: null } },
        orderBy: [{ deliveryBatch: 'asc' }, { position: 'asc' }, { createdAt: 'asc' }],
      },
      events: {
        where: { visibleToEmployer: true },
        orderBy: { createdAt: 'asc' },
        take: 500,
        include: { actorUser: { select: { firstName: true, lastName: true, email: true } } },
      },
      _count: { select: { matchedProfiles: true } },
    },
  });

  const profiles = await Promise.all(
    row.matchedProfiles.map(async (p) => {
      const source = await cvSourceOf(p).catch(() => null);
      return {
        id: p.id,
        candidateName: p.candidateName,
        candidateHeadline: p.candidateHeadline,
        candidateExperience: p.candidateExperience,
        candidateLocation: p.candidateLocation,
        candidateSkills: p.candidateSkills,
        currentCompany: p.currentCompany,
        expectedCtc: p.expectedCtc,
        noticePeriod: p.noticePeriod,
        candidateEmail: p.candidateEmail,
        candidatePhone: p.candidatePhone,
        notes: p.notes,
        /** A Hire Adda candidate: their profile opens in the CV database, contacts unlocked */
        candidateUserId: p.candidateUserId,
        cvAvailable: source === 'UPLOAD' || source === 'LIBRARY' || source === 'CANDIDATE',
        cvLink: source === 'LINK' ? p.resumeUrl : null,
        deliveredAt: p.deliveredAt,
        deliveryBatch: p.deliveryBatch,
        employerStatus: p.employerStatus,
        employerNote: p.employerNote,
        employerStatusAt: p.employerStatusAt,
      };
    })
  );

  const events = row.events.map((e) => ({
    id: e.id,
    action: e.action,
    actor: e.actor,
    actorName:
      e.actor === AssistedHiringActor.SYSTEM
        ? 'Hire Adda'
        : e.actor === AssistedHiringActor.STAFF
          ? `${e.actorUser?.firstName ?? 'Your specialist'} (Hire Adda)`
          : displayName(e.actorUser),
    mine: e.actorUserId === userId,
    body: e.body,
    data: e.data,
    createdAt: e.createdAt,
  }));

  return {
    id: row.id,
    reference: row.reference,
    status: row.status,
    source: row.source,
    company: row.company ? { id: row.company.id, name: row.company.companyName } : null,
    roleTitle: row.roleTitle === PLACEHOLDER_ROLE ? '' : row.roleTitle,
    requirementText: row.requirementText === PLACEHOLDER_REQUIREMENT ? '' : row.requirementText,
    preferredSkills: row.preferredSkills,
    preferredLocation: row.preferredLocation,
    budgetRange: row.budgetRange,
    noticePeriod: row.noticePeriod,
    contactEmail: row.contactEmail,
    contactPhone: row.contactPhone,
    requirementSubmittedAt: row.requirementSubmittedAt,
    preferredCallTimes: row.preferredCallTimes,
    callPreferenceNote: row.callPreferenceNote,
    call: row.callScheduledAt
      ? {
          at: row.callScheduledAt,
          durationMinutes: row.callDurationMinutes,
          meetingLink: row.callMeetingLink,
          outcome: row.callOutcome,
          heldAt: row.callHeldAt,
        }
      : null,
    createdAt: row.createdAt,
    startedAt: row.startedAt,
    expiresAt: row.expiresAt,
    expired: isExpired(row),
    claimedAt: row.claimedAt,
    sourcingStartedAt: row.sourcingStartedAt,
    deliveredAt: row.deliveredAt,
    deliveryCount: row.deliveryCount,
    moreRequestedAt: row.moreRequestedAt,
    moreRequestNote: row.moreRequestNote,
    completedAt: row.completedAt,
    cancelledAt: row.cancelledAt,
    cancelReason: row.cancelReason,
    hireConfirmedAt: row.hireConfirmedAt,
    employerRating: row.employerRating,
    employerFeedback: row.employerFeedback,
    ratedAt: row.ratedAt,
    specialist: row.assignedAdmin
      ? { name: displayName(row.assignedAdmin), email: row.assignedAdmin.email }
      : null,
    order: row.order
      ? { id: row.order.id, receiptNumber: row.order.receiptNumber, paidAt: row.order.paidAt }
      : null,
    jobPost: row.jobPost,
    profiles,
    events,
    can: employerCan(row, row._count.matchedProfiles, settings),
  };
}

/** Older clients: the company's latest request, as the employer sees it (or null). */
export async function getMyRequest(userId: string, ctx: EmployerContext | null) {
  const latest = await prisma.assistedHiringRequest.findFirst({
    where: employerAccessWhere(userId, ctx),
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
  return latest ? getEmployerRequest(userId, ctx, latest.id) : null;
}

export interface RequirementInput {
  roleTitle?: string | null;
  requirementText?: string | null;
  preferredSkills?: string[];
  preferredLocation?: string | null;
  budgetRange?: string | null;
  noticePeriod?: string | null;
  contactPhone?: string | null;
}

/** The fields of a brief update that changed, as stored values. */
export function briefChanges(
  row: {
    roleTitle: string;
    requirementText: string;
    preferredSkills: string[];
    preferredLocation: string | null;
    budgetRange: string | null;
    noticePeriod: string | null;
    contactPhone: string | null;
  },
  input: RequirementInput
): { data: Prisma.AssistedHiringRequestUpdateManyMutationInput; changed: string[] } {
  const data: Prisma.AssistedHiringRequestUpdateManyMutationInput = {};
  const changed: string[] = [];
  const set = <K extends keyof RequirementInput>(
    key: K,
    next: string | string[] | null,
    current: string | string[] | null
  ) => {
    if (JSON.stringify(next) === JSON.stringify(current)) return;
    (data as Record<string, unknown>)[key] = next;
    changed.push(key);
  };
  if (input.roleTitle !== undefined) {
    set('roleTitle', input.roleTitle || PLACEHOLDER_ROLE, row.roleTitle);
  }
  if (input.requirementText !== undefined) {
    set('requirementText', input.requirementText || PLACEHOLDER_REQUIREMENT, row.requirementText);
  }
  if (input.preferredSkills !== undefined) {
    set('preferredSkills', input.preferredSkills, row.preferredSkills);
  }
  if (input.preferredLocation !== undefined) {
    set('preferredLocation', input.preferredLocation || null, row.preferredLocation);
  }
  if (input.budgetRange !== undefined) {
    set('budgetRange', input.budgetRange || null, row.budgetRange);
  }
  if (input.noticePeriod !== undefined) {
    set('noticePeriod', input.noticePeriod || null, row.noticePeriod);
  }
  if (input.contactPhone !== undefined) {
    set('contactPhone', input.contactPhone || null, row.contactPhone);
  }
  return { data, changed };
}

/** True once a brief holds a real role and description. */
export const briefFilled = (roleTitle: string, requirementText: string) =>
  roleTitle !== PLACEHOLDER_ROLE &&
  requirementText !== PLACEHOLDER_REQUIREMENT &&
  roleTitle.trim().length > 0 &&
  requirementText.trim().length > 0;

/** Tell whoever works the request about something the employer did. */
export async function tellSpecialist(
  req: {
    id: string;
    reference: string | null;
    roleTitle: string;
    assignedAdminId: string | null;
    companyId: string | null;
  },
  args: { headline: string; detail?: string | null; email?: boolean }
): Promise<void> {
  const company = req.companyId
    ? await prisma.companyProfile.findUnique({
        where: { id: req.companyId },
        select: { companyName: true },
      })
    : null;
  const owner = await staffMember(req.assignedAdminId);
  const people = owner ? [owner] : await staffWith('assisted_hiring.claim');
  const reference = req.reference ?? req.id.slice(0, 8);
  const companyName = company?.companyName ?? 'The employer';
  const { assistedHiringStaffAlertEmail } = await import('../templates/email/assisted-hiring');
  await tellStaff(people, {
    title: `${reference}: ${args.headline}`,
    message: args.detail ? `${companyName}: ${args.detail}` : companyName,
    link: `/super-admin/assisted-hiring/${req.id}`,
    requestId: req.id,
    claimable: !owner,
    email:
      args.email === false
        ? undefined
        : (p) =>
            assistedHiringStaffAlertEmail({
              name: p.firstName ?? 'there',
              reference,
              roleTitle: req.roleTitle,
              companyName,
              headline: args.headline,
              detail: args.detail ?? null,
              tone: 'info',
              link: staffUrl(req.id),
            }),
  });
}

/** The employer fills in or changes the brief (until delivery). */
export async function updateRequirement(args: {
  userId: string;
  ctx: EmployerContext | null;
  requestId: string;
  input: RequirementInput;
}) {
  const row = await findEmployerRequest(args.userId, args.ctx, args.requestId);
  assertStatus(row, OPEN_STATUSES, 'edited (the brief is fixed once profiles are delivered)');
  const { data, changed } = briefChanges(row, args.input);
  if (changed.length === 0) return getEmployerRequest(args.userId, args.ctx, row.id);
  const nextRole = (data.roleTitle as string | undefined) ?? row.roleTitle;
  const nextText = (data.requirementText as string | undefined) ?? row.requirementText;
  const firstTime = !row.requirementSubmittedAt && briefFilled(nextRole, nextText);
  await transition(
    row.id,
    OPEN_STATUSES,
    { ...data, ...(firstTime ? { requirementSubmittedAt: new Date() } : {}) },
    'edited'
  );
  await recordEvent({
    requestId: row.id,
    action: firstTime ? 'BRIEF_SUBMITTED' : 'BRIEF_UPDATED',
    actor: AssistedHiringActor.EMPLOYER,
    actorUserId: args.userId,
    visible: true,
    data: { fields: changed },
  });
  await tellSpecialist(row, {
    headline: firstTime ? 'Brief submitted' : 'Brief updated',
    detail: `Changed: ${changed.join(', ')}.`,
    email: firstTime,
  });
  return getEmployerRequest(args.userId, args.ctx, row.id);
}

/** Up to three times the employer suggests for the call, and a note. */
export async function setCallPreferences(args: {
  userId: string;
  ctx: EmployerContext | null;
  requestId: string;
  times: Date[];
  note: string | null;
}) {
  const row = await findEmployerRequest(args.userId, args.ctx, args.requestId);
  assertStatus(row, [S.PENDING, S.CALL_SCHEDULED], 'given call times');
  const now = Date.now();
  const times = [...new Set(args.times.map((t) => t.getTime()))]
    .filter((t) => t > now)
    .sort((a, b) => a - b)
    .slice(0, 3)
    .map((t) => new Date(t));
  await transition(
    row.id,
    [S.PENDING, S.CALL_SCHEDULED],
    { preferredCallTimes: times, callPreferenceNote: args.note },
    'given call times'
  );
  await recordEvent({
    requestId: row.id,
    action: 'CALL_PREFERENCES',
    actor: AssistedHiringActor.EMPLOYER,
    actorUserId: args.userId,
    visible: true,
    body: args.note,
    data: { times: times.map((t) => t.toISOString()) },
  });
  await tellSpecialist(row, {
    headline: 'Call times suggested',
    detail: times.length
      ? `Suggested: ${times
          .map((t) =>
            t.toLocaleString('en-IN', {
              weekday: 'short',
              day: 'numeric',
              month: 'short',
              hour: 'numeric',
              minute: '2-digit',
              timeZone: 'Asia/Kolkata',
            })
          )
          .join('; ')} IST.${args.note ? ` ${args.note}` : ''}`
      : (args.note ?? 'Times cleared.'),
  });
  return getEmployerRequest(args.userId, args.ctx, row.id);
}

/** A message from the employer to the team (shown on both sides). */
export async function postEmployerMessage(args: {
  userId: string;
  ctx: EmployerContext | null;
  requestId: string;
  body: string;
}) {
  const row = await findEmployerRequest(args.userId, args.ctx, args.requestId);
  if (row.status === S.CANCELLED) throw stateError(row.status, 'messaged');
  await recordEvent({
    requestId: row.id,
    action: 'MESSAGE',
    actor: AssistedHiringActor.EMPLOYER,
    actorUserId: args.userId,
    visible: true,
    body: args.body,
  });
  await tellSpecialist(row, {
    headline: 'Message from the employer',
    detail: args.body.length > 400 ? `${args.body.slice(0, 399)}…` : args.body,
  });
  return getEmployerRequest(args.userId, args.ctx, row.id);
}

/** The employer's verdict on a delivered profile. */
export async function setProfileFeedback(args: {
  userId: string;
  ctx: EmployerContext | null;
  requestId: string;
  profileId: string;
  status: AssistedHiringProfileFeedback | null;
  note: string | null;
}) {
  const row = await findEmployerRequest(args.userId, args.ctx, args.requestId);
  if (row.status === S.CANCELLED) throw stateError(row.status, 'given feedback');
  const profile = await prisma.assistedHiringMatchedProfile.findFirst({
    where: { id: args.profileId, requestId: row.id, deliveredAt: { not: null } },
  });
  if (!profile) throw new NotFoundError('Profile not found');
  await prisma.assistedHiringMatchedProfile.update({
    where: { id: profile.id },
    data: {
      employerStatus: args.status,
      employerNote: args.note,
      employerStatusAt: new Date(),
      employerStatusById: args.userId,
    },
  });
  if (args.status === AssistedHiringProfileFeedback.HIRED && !row.hireConfirmedAt) {
    await prisma.assistedHiringRequest.update({
      where: { id: row.id },
      data: { hireConfirmedAt: new Date() },
    });
  }
  const label =
    args.status === AssistedHiringProfileFeedback.HIRED
      ? 'hired'
      : args.status === AssistedHiringProfileFeedback.INTERESTED
        ? 'interested'
        : args.status === AssistedHiringProfileFeedback.NOT_A_FIT
          ? 'not a fit'
          : 'no verdict';
  await recordEvent({
    requestId: row.id,
    action: 'FEEDBACK',
    actor: AssistedHiringActor.EMPLOYER,
    actorUserId: args.userId,
    visible: true,
    body: args.note,
    data: { profileId: profile.id, candidateName: profile.candidateName, status: args.status },
  });
  await tellSpecialist(row, {
    headline:
      args.status === AssistedHiringProfileFeedback.HIRED
        ? `Hired: ${profile.candidateName}`
        : `Feedback on ${profile.candidateName}`,
    detail: `Marked ${label}.${args.note ? ` "${args.note}"` : ''}`,
    email: args.status === AssistedHiringProfileFeedback.HIRED,
  });
  return getEmployerRequest(args.userId, args.ctx, row.id);
}

/** The employer asks once, within the validity, for another batch. */
export async function requestMoreProfiles(args: {
  userId: string;
  ctx: EmployerContext | null;
  requestId: string;
  note: string | null;
}) {
  const row = await findEmployerRequest(args.userId, args.ctx, args.requestId);
  const settings = await getAssistedHiringSettings();
  if (!settings.delivery.allowMoreRequest) {
    throw new AppError(
      'More profiles can be arranged with your specialist: send them a message.',
      409,
      'MORE_NOT_OFFERED'
    );
  }
  assertStatus(row, [S.DELIVERED], 'asked for more profiles');
  if (row.moreRequestedAt) {
    throw new AppError(
      'You already asked for more profiles on this request.',
      409,
      'MORE_ALREADY_REQUESTED'
    );
  }
  if (isExpired(row)) {
    throw new AppError(
      "This request's validity has ended. Message your specialist if you need more time.",
      409,
      'REQUEST_EXPIRED'
    );
  }
  const total = await prisma.assistedHiringMatchedProfile.count({ where: { requestId: row.id } });
  if (total >= settings.delivery.maxProfiles) {
    throw new AppError(
      `This request already has ${total} profiles, the most one request holds.`,
      409,
      'PROFILE_CAP_REACHED'
    );
  }
  await transition(
    row.id,
    [S.DELIVERED],
    { status: S.IN_PROGRESS, moreRequestedAt: new Date(), moreRequestNote: args.note },
    'asked for more profiles',
    { moreRequestedAt: null }
  );
  await recordEvent({
    requestId: row.id,
    action: 'MORE_REQUESTED',
    actor: AssistedHiringActor.EMPLOYER,
    actorUserId: args.userId,
    visible: true,
    body: args.note,
  });
  await tellSpecialist(row, {
    headline: 'More profiles requested',
    detail: args.note ?? 'The employer would like another batch.',
  });
  return getEmployerRequest(args.userId, args.ctx, row.id);
}

/** The employer closes a delivered request (optionally rating it). */
export async function closeByEmployer(args: {
  userId: string;
  ctx: EmployerContext | null;
  requestId: string;
  rating: number | null;
  feedback: string | null;
}) {
  const row = await findEmployerRequest(args.userId, args.ctx, args.requestId);
  const now = new Date();
  await transition(
    row.id,
    [S.DELIVERED],
    {
      status: S.COMPLETED,
      completedAt: now,
      completedById: args.userId,
      ...(args.rating
        ? { employerRating: args.rating, employerFeedback: args.feedback, ratedAt: now }
        : {}),
    },
    'closed'
  );
  await recordEvent({
    requestId: row.id,
    action: 'COMPLETED',
    actor: AssistedHiringActor.EMPLOYER,
    actorUserId: args.userId,
    visible: true,
    data: args.rating ? { rating: args.rating } : null,
    body: args.feedback,
  });
  await tellSpecialist(row, {
    headline: 'Closed by the employer',
    detail: args.rating
      ? `Rated ${args.rating}/5.${args.feedback ? ` "${args.feedback}"` : ''}`
      : null,
    email: false,
  });
  return getEmployerRequest(args.userId, args.ctx, row.id);
}

/** A rating after the request closed (once). */
export async function rateRequest(args: {
  userId: string;
  ctx: EmployerContext | null;
  requestId: string;
  rating: number;
  feedback: string | null;
}) {
  const row = await findEmployerRequest(args.userId, args.ctx, args.requestId);
  assertStatus(row, [S.COMPLETED], 'rated');
  const res = await prisma.assistedHiringRequest.updateMany({
    where: { id: row.id, status: S.COMPLETED, ratedAt: null },
    data: { employerRating: args.rating, employerFeedback: args.feedback, ratedAt: new Date() },
  });
  if (res.count === 0) {
    throw new AppError('This request was already rated. Thank you!', 409, 'ALREADY_RATED');
  }
  await recordEvent({
    requestId: row.id,
    action: 'RATED',
    actor: AssistedHiringActor.EMPLOYER,
    actorUserId: args.userId,
    visible: true,
    data: { rating: args.rating },
    body: args.feedback,
  });
  await tellSpecialist(row, {
    headline: `Rated ${args.rating}/5`,
    detail: args.feedback,
    email: args.rating <= 2,
  });
  return getEmployerRequest(args.userId, args.ctx, row.id);
}

/** A delivered profile's CV for the employer (stamped with their company's name). */
export async function getEmployerProfileCv(args: {
  userId: string;
  ctx: EmployerContext | null;
  requestId: string;
  profileId: string;
}) {
  const row = await findEmployerRequest(args.userId, args.ctx, args.requestId);
  const profile = await prisma.assistedHiringMatchedProfile.findFirst({
    where: { id: args.profileId, requestId: row.id, deliveredAt: { not: null } },
  });
  if (!profile) throw new NotFoundError('Profile not found');
  const [settings, company] = await Promise.all([
    getAssistedHiringSettings(),
    row.companyId
      ? prisma.companyProfile.findUnique({
          where: { id: row.companyId },
          select: { companyName: true },
        })
      : null,
  ]);
  return readProfileCv(profile, {
    watermark: settings.delivery.watermarkCvs,
    sharedWith: company?.companyName ?? null,
    reference: row.reference,
  });
}

/** The booked call as an iCalendar file. */
export async function getCallCalendar(args: {
  userId: string;
  ctx: EmployerContext | null;
  requestId: string;
}): Promise<{ fileName: string; body: string }> {
  const row = await findEmployerRequest(args.userId, args.ctx, args.requestId);
  if (!row.callScheduledAt || !LIVE_STATUSES.includes(row.status)) {
    throw new AppError('No call is booked for this request', 404, 'NO_CALL');
  }
  const { icsEvent } = await import('./assisted-hiring-notify');
  const reference = row.reference ?? row.id.slice(0, 8);
  return {
    fileName: `requirement-call-${reference}.ics`,
    body: icsEvent({
      uid: `${row.id}-call`,
      title: `Hire Adda requirement call: ${roleLabel(row.roleTitle)}`,
      start: row.callScheduledAt,
      minutes: row.callDurationMinutes ?? 30,
      description: `Assisted Hiring ${reference}. ${row.callMeetingLink ? `Join: ${row.callMeetingLink}` : "We'll call you on the number in your brief."}\n${requestUrl(row.id)}`,
      location: row.callMeetingLink,
      url: requestUrl(row.id),
    }),
  };
}

// =====================================================================
// Billing hooks
// =====================================================================

/**
 * One `MATCHED_PROFILE_EMAIL` credit per delivered CV, from the plan the
 * request's own order granted (even after the plan's window, when the
 * request was extended). Best effort: the order paid for the service, so a
 * used-up or refunded allowance is logged and the delivery stands. Manual
 * requests have no order and use no credits.
 */
export async function consumeForDelivery(
  req: {
    id: string;
    companyId: string | null;
    employerId: string;
    orderId: string | null;
    source: AssistedHiringSource;
  },
  profiles: Array<{ id: string; candidateName: string }>
): Promise<number> {
  if (req.source !== AssistedHiringSource.ORDER || !req.orderId || profiles.length === 0) {
    return 0;
  }
  const userId = await billingUserOf(req);
  const { consumeFromOrderEntitlement } = await import('./entitlement.service');
  let used = 0;
  for (const p of profiles) {
    try {
      const drawn = await consumeFromOrderEntitlement({
        orderId: req.orderId,
        userId,
        unit: 'MATCHED_PROFILE_EMAIL',
        amount: 1,
        refType: 'ASSISTED_HIRING',
        refId: req.id,
        notes: `Assisted hiring: ${p.candidateName} delivered`,
      });
      if (drawn === 0) {
        logger.info('Assisted hiring: the order has no matched-profile credits left', {
          requestId: req.id,
          delivered: profiles.length,
          drawn: used,
        });
        break;
      }
      used += drawn;
    } catch (err) {
      logger.warn('Assisted hiring credit not drawn (the delivery stands)', {
        requestId: req.id,
        profileId: p.id,
        err: err instanceof Error ? err.message : err,
      });
      break;
    }
  }
  return used;
}

/**
 * Before an employer's account is deleted (admin.service `deleteUser`): the
 * company's requests they bought move to the company's current owner, so
 * deleting a member or a former owner never takes the company's request,
 * its history and its shortlist with it. Requests outside any company go
 * with the account; the returned cleanup removes their uploaded CVs from
 * storage once it is gone.
 */
export async function prepareAccountDeletion(userId: string): Promise<() => Promise<void>> {
  const companyRequests = await prisma.assistedHiringRequest.findMany({
    where: { employerId: userId, companyId: { not: null } },
    select: { id: true, company: { select: { userId: true } } },
  });
  for (const r of companyRequests) {
    const owner = r.company?.userId;
    if (owner && owner !== userId) {
      await prisma.assistedHiringRequest.update({
        where: { id: r.id },
        data: { employerId: owner },
      });
    }
  }
  const leaving = await prisma.assistedHiringMatchedProfile.findMany({
    where: { resumeKey: { not: null }, request: { employerId: userId } },
    select: { resumeKey: true },
  });
  const keys = leaving.map((p) => p.resumeKey).filter((k): k is string => Boolean(k));
  return async () => {
    for (const key of keys) await discardCv(key);
  };
}

/**
 * A fully refunded order closes its request (refund.service). The employer's
 * team and the specialist are told. Never throws.
 */
export async function cancelForRefund(orderId: string): Promise<void> {
  try {
    const req = await prisma.assistedHiringRequest.findUnique({ where: { orderId } });
    if (!req || !LIVE_STATUSES.includes(req.status)) return;
    const reason = 'The order was refunded.';
    const res = await prisma.assistedHiringRequest.updateMany({
      where: { id: req.id, status: { in: LIVE_STATUSES } },
      data: { status: S.CANCELLED, cancelledAt: new Date(), cancelReason: reason },
    });
    if (res.count === 0) return;
    await recordEvent({
      requestId: req.id,
      action: 'CANCELLED',
      actor: AssistedHiringActor.SYSTEM,
      visible: true,
      body: reason,
      data: { refunded: true },
    });
    const reference = req.reference ?? req.id.slice(0, 8);
    const { assistedHiringCancelledEmail } = await import('../templates/email/assisted-hiring');
    await tellEmployerTeam(req, {
      title: 'Assisted Hiring request closed',
      message: `${reference} was closed because the order was refunded.`,
      type: 'WARNING',
      email: (p) =>
        assistedHiringCancelledEmail({
          name: p.firstName ?? 'there',
          reference,
          roleTitle: req.roleTitle,
          reason,
          refunded: true,
          requestUrl: requestUrl(req.id),
        }),
    });
    await tellSpecialist(req, {
      headline: 'Cancelled: order refunded',
      detail: 'Stop work on this request.',
    });
  } catch (err) {
    logger.error('Assisted hiring request not cancelled after a refund', {
      orderId,
      err: err instanceof Error ? err.message : err,
    });
  }
}

/** Shared by staff screens: the employer's page for a request. */
export const employerRequestUrl = requestUrl;
export const employerAppUrl = appUrl;

/** A quick input check for ids in service calls. */
export function assertUuid(id: string, what = 'Request'): void {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new BadRequestError(`${what} id is not valid`);
}
