/**
 * Assisted Hiring — the done-for-you engagement, priced per quote (27 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * An accepted offer promises a requirement call and, for each of its roles,
 * a number of matched candidates delivered on Hire Adda (suggested from the
 * role's level and vacancies: assisted-hiring-roles.ts), with fast sourcing
 * and WhatsApp support, for 5 days unless the offer says otherwise. Requests
 * bought on the old fixed plan carry on with one role. A request carries the
 * engagement from the purchase to its close; this file holds what both sides
 * share and the employer's side.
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
  PlanCategory,
} from '@prisma/client';
import {
  LEVEL_LABEL,
  ctcBandLabel,
  ensureRoles,
  isLegacyRequest,
  readOfferRoles,
  readRequirements,
  requestRoleTitle,
  roleBriefFilled,
  roleCapFor,
  roleChanges,
  roleProgress,
  roleRowsFromOffer,
  salaryOutsideBand,
  screeningLabels,
  totalProfiles,
  totalVacancies,
  type RoleBriefInput,
} from './assisted-hiring-roles';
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
  const roles = await prisma.assistedHiringRole.count({ where: { requestId } });
  await tellEmployerTeam(req, {
    title: 'Your Assisted Hiring request is open',
    message:
      roles > 1
        ? `Tell us about each of your ${roles} roles (${reference}) so your specialist can get started.`
        : `Tell us about the role (${reference}) so your specialist can get started.`,
    type: 'SUCCESS',
    email: (p) =>
      assistedHiringOpenedEmail({
        name: p.firstName ?? 'there',
        reference,
        expiresAt: req.expiresAt,
        requestUrl: requestUrl(req.id),
        manual: req.source === AssistedHiringSource.MANUAL,
        roles,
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
 * Called from `payment.service` when an order for an Assisted Hiring plan
 * goes PAID (the webhook and the browser's verify both call it: the unique
 * `orderId` makes the second a no-op). Since 27 Nov 2026 that is an accepted
 * offer's own plan: the request gets the offer's roles (vacancies, level,
 * band, the candidates promised), each brief started from the quote's role
 * and the salary from the band, and keeps the quote and offer it came from.
 * A guest's quote works the same: the brief comes from the quote, whoever
 * sent it, not from the account that paid. An order for the old fixed
 * plan opens a one-role request (`ensureRoles` makes the role on first
 * read). It can be listed and claimed before the employer types anything.
 */
export async function createRequestFromOrder(orderId: string): Promise<void> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      plan: {
        select: { id: true, code: true, category: true, isCustom: true, validityDays: true },
      },
      user: { select: { id: true, email: true, mobileNumber: true } },
    },
  });
  if (!order || order.plan.category !== PlanCategory.EMPLOYER_ASSISTED_HIRING) return;
  // Emptied when the buyer's account is deleted: no one to work for
  const buyer = order.user;
  if (!buyer) return;
  if (await prisma.assistedHiringRequest.findUnique({ where: { orderId } })) return;

  // The offer it was bought on, and the quote's form behind it
  const offer = order.plan.isCustom
    ? await prisma.customPlanOffer.findFirst({
        where: { planId: order.plan.id },
        select: {
          id: true,
          hiringRoles: true,
          quoteRequestId: true,
          quoteRequest: { select: { requirements: true, phone: true } },
        },
      })
    : null;
  const roles = offer ? readOfferRoles(offer.hiringRoles) : [];
  const requirements = offer ? readRequirements(offer.quoteRequest.requirements) : null;

  const company = await prisma.companyProfile.findUnique({
    where: { userId: buyer.id },
    select: { id: true },
  });
  const settings = await getAssistedHiringSettings();
  const validityDays = order.plan.validityDays ?? settings.defaults.validityDays;
  let createdId: string | null = null;
  try {
    createdId = await prisma.$transaction(async (tx) => {
      const reference = await allocateReference(tx);
      const row = await tx.assistedHiringRequest.create({
        data: {
          reference,
          employerId: buyer.id,
          companyId: company?.id ?? null,
          orderId,
          quoteRequestId: offer?.quoteRequestId ?? null,
          offerId: offer?.id ?? null,
          source: AssistedHiringSource.ORDER,
          roleTitle: roles.length ? requestRoleTitle(roles) : PLACEHOLDER_ROLE,
          requirementText: PLACEHOLDER_REQUIREMENT,
          // Whoever paid (a member can buy on the company's account)
          contactEmail: order.buyerEmail || buyer.email,
          // …or the quote's phone when neither has one (30 Nov 2026)
          contactPhone: order.buyerPhone || buyer.mobileNumber || offer?.quoteRequest.phone || null,
          startedAt: new Date(),
          expiresAt: new Date(Date.now() + validityDays * 86_400_000),
          status: S.PENDING,
        },
        select: { id: true },
      });
      if (roles.length) {
        await tx.assistedHiringRole.createMany({
          data: roleRowsFromOffer(row.id, roles, requirements),
        });
      }
      return row.id;
    });
  } catch (err) {
    // The other confirmation of the same payment got there first
    if ((err as { code?: string }).code === 'P2002') return;
    throw err;
  }
  logger.info(`AssistedHiringRequest created from order ${orderId}`, {
    roles: roles.length,
    offerId: offer?.id ?? null,
  });
  await recordEvent({
    requestId: createdId,
    action: 'REQUEST_OPENED',
    actor: AssistedHiringActor.SYSTEM,
    visible: true,
    data: {
      orderId,
      validityDays,
      ...(roles.length
        ? { roles: roles.length, vacancies: totalVacancies(roles), profiles: totalProfiles(roles) }
        : {}),
    },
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
  // Its roles in a line (27 Nov 2026)
  roles: {
    orderBy: { position: 'asc' },
    select: { title: true, vacancies: true, profilesCommitted: true },
  },
} as const;

/** A short card for lists, the dashboard and the sidebar. */
function summaryOf(
  row: Prisma.AssistedHiringRequestGetPayload<{
    include: {
      assignedAdmin: { select: { firstName: true; lastName: true; email: true } };
      _count: { select: { matchedProfiles: true } };
      roles: { select: { title: true; vacancies: true; profilesCommitted: true } };
    };
  }>
) {
  const roles = row.roles.map((r) => ({
    title: r.title === PLACEHOLDER_ROLE ? null : r.title,
    vacancies: r.vacancies,
  }));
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
    // Its roles, vacancies and the candidates promised (a request from before
    // roles reads as one role)
    roles,
    rolesCount: Math.max(1, roles.length),
    vacancies: roles.length ? totalVacancies(row.roles) : 1,
    profilesCommitted: roles.length ? totalProfiles(row.roles) : 5,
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

// =====================================================================
// Roles (27 Nov 2026: a request hires for one or more)
// =====================================================================

const ROLE_JOB_SELECT = { id: true, title: true, status: true, slug: true } as const;

/** A request's roles in order, each with its profiles counted (all, and delivered) */
export async function loadRoles(requestId: string) {
  await ensureRoles(requestId);
  const [roles, all, delivered, hired] = await Promise.all([
    prisma.assistedHiringRole.findMany({
      where: { requestId },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
      include: { jobPost: { select: ROLE_JOB_SELECT } },
    }),
    prisma.assistedHiringMatchedProfile.groupBy({
      by: ['roleId'],
      where: { requestId },
      _count: { _all: true },
    }),
    prisma.assistedHiringMatchedProfile.groupBy({
      by: ['roleId'],
      where: { requestId, deliveredAt: { not: null } },
      _count: { _all: true },
    }),
    // The employer marked them hired (27 Nov 2026: "2 of 3 vacancies filled")
    prisma.assistedHiringMatchedProfile.groupBy({
      by: ['roleId'],
      where: {
        requestId,
        deliveredAt: { not: null },
        employerStatus: AssistedHiringProfileFeedback.HIRED,
      },
      _count: { _all: true },
    }),
  ]);
  const total = new Map(all.map((g) => [g.roleId, g._count._all]));
  const sent = new Map(delivered.map((g) => [g.roleId, g._count._all]));
  const hires = new Map(hired.map((g) => [g.roleId, g._count._all]));
  // A profile without a role (added by an older release while this one
  // rolls out) counts on the first role, where the pages show it
  return roles.map((role, i) => ({
    role,
    counts: {
      total: (total.get(role.id) ?? 0) + (i === 0 ? (total.get(null) ?? 0) : 0),
      delivered: (sent.get(role.id) ?? 0) + (i === 0 ? (sent.get(null) ?? 0) : 0),
      hired: (hires.get(role.id) ?? 0) + (i === 0 ? (hires.get(null) ?? 0) : 0),
    },
  }));
}

export type LoadedRole = Awaited<ReturnType<typeof loadRoles>>[number];

/** A role as both sides read it: what was sold, its brief, how far it is */
export function roleView(
  { role, counts }: LoadedRole,
  opts: { legacy: boolean; settings: AssistedHiringSettings }
) {
  const progress = roleProgress(role, counts);
  const cap = roleCapFor(role, opts.legacy, opts.settings.delivery);
  return {
    id: role.id,
    position: role.position,
    title: role.title === PLACEHOLDER_ROLE ? '' : role.title,
    vacancies: role.vacancies,
    level: role.level,
    levelLabel: role.level ? LEVEL_LABEL[role.level] : null,
    ctcBand: role.ctcBand,
    ctcBandLabel: ctcBandLabel(role.ctcBand),
    profilesCommitted: role.profilesCommitted,
    brief: {
      requirementText: role.requirementText ?? '',
      mustHaveSkills: role.mustHaveSkills,
      niceToHaveSkills: role.niceToHaveSkills,
      education: role.education,
      experienceMin: role.experienceMin,
      experienceMax: role.experienceMax,
      locations: role.locations,
      workMode: role.workMode,
      employmentType: role.employmentType,
      noticePeriod: role.noticePeriod,
      ctcMin: role.ctcMin === null ? null : Number(role.ctcMin),
      ctcMax: role.ctcMax === null ? null : Number(role.ctcMax),
      joinBy: role.joinBy,
      notes: role.notes,
      submittedAt: role.briefSubmittedAt,
    },
    more: {
      requestedAt: role.moreRequestedAt,
      note: role.moreRequestNote,
      fulfilledAt: role.moreFulfilledAt,
    },
    progress: { ...progress, cap, hired: counts.hired },
    jobPost: role.jobPost,
  };
}

/** Every role has its promised profiles, and no ask for more is open */
export const allRolesFulfilled = (roles: LoadedRole[]) =>
  roles.length > 0 && roles.every((r) => roleProgress(r.role, r.counts).fulfilled);

/**
 * Keep the request's own brief fields in step with its roles: older pages,
 * the queue's search, emails and webhooks read them. The request's brief is
 * in once every role's is.
 */
export async function syncRequestFromRoles(
  tx: Prisma.TransactionClient,
  requestId: string
): Promise<void> {
  const roles = await tx.assistedHiringRole.findMany({
    where: { requestId },
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
  });
  if (roles.length === 0) return;
  const named = roles.filter((r) => r.title !== PLACEHOLDER_ROLE);
  const texts = roles.filter((r) => r.requirementText?.trim());
  const requirementText = texts.length
    ? roles.length === 1
      ? texts[0].requirementText!
      : texts.map((r) => `${r.title}: ${r.requirementText}`).join('\n\n')
    : PLACEHOLDER_REQUIREMENT;
  const skills = [...new Set(roles.flatMap((r) => r.mustHaveSkills))].slice(0, 30);
  const current = await tx.assistedHiringRequest.findUnique({
    where: { id: requestId },
    select: { requirementSubmittedAt: true },
  });
  const allBriefed = roles.every((r) => r.briefSubmittedAt);
  await tx.assistedHiringRequest.update({
    where: { id: requestId },
    data: {
      roleTitle: named.length ? requestRoleTitle(named) : PLACEHOLDER_ROLE,
      requirementText: requirementText.slice(0, 20_000),
      preferredSkills: skills,
      preferredLocation: roles.flatMap((r) => r.locations)[0] ?? null,
      noticePeriod: roles.length === 1 ? roles[0].noticePeriod : null,
      ...(allBriefed && !current?.requirementSubmittedAt
        ? { requirementSubmittedAt: new Date() }
        : {}),
    },
  });
}

/**
 * The employer names a role only while it is unnamed ("To be discussed on
 * call"), or on a request bought on the old fixed plan, whose title they
 * wrote in its brief (27 Nov 2026). An offer's roles, and those the team
 * opened, were sold by name: the team renames them.
 */
function employerMayRename(
  row: { source: AssistedHiringSource; offerId: string | null },
  title: string | null
): boolean {
  return (
    !title ||
    title === PLACEHOLDER_ROLE ||
    (row.source === AssistedHiringSource.ORDER && !row.offerId)
  );
}

/** What the employer may do with the request now. */
function employerCan(
  row: {
    status: AssistedHiringStatus;
    expiresAt: Date | null;
    ratedAt: Date | null;
    deliveryCount: number;
    source: AssistedHiringSource;
    offerId: string | null;
  },
  roles: ReturnType<typeof roleView>[],
  settings: AssistedHiringSettings
) {
  const live = LIVE_STATUSES.includes(row.status);
  const delivered = row.deliveryCount > 0;
  return {
    // The whole request's brief (a request from before roles); each role
    // says for itself below
    editBrief: OPEN_STATUSES.includes(row.status),
    callPreferences: row.status === S.PENDING || row.status === S.CALL_SCHEDULED,
    message: row.status !== S.CANCELLED,
    // Any role may still ask for more
    requestMore: roles.some((r) => roleCanAskMore(row, r, settings)),
    // Once anything is delivered (27 Nov 2026: only once all of it was)
    close: (row.status === S.DELIVERED || row.status === S.IN_PROGRESS) && delivered,
    rate: row.status === S.COMPLETED && !row.ratedAt,
    feedback: delivered && row.status !== S.CANCELLED,
    export: delivered,
    roles: Object.fromEntries(
      roles.map((r) => [
        r.id,
        {
          // A role's brief is fixed once its candidates are delivered
          editBrief: live && r.progress.delivered === 0,
          // …and its name was sold with it, unless it has none yet
          rename: live && r.progress.delivered === 0 && employerMayRename(row, r.title),
          requestMore: roleCanAskMore(row, r, settings),
        },
      ])
    ),
  };
}

/** The employer may ask once per role for more, once its promised profiles are in */
function roleCanAskMore(
  row: { status: AssistedHiringStatus; expiresAt: Date | null },
  r: ReturnType<typeof roleView>,
  settings: AssistedHiringSettings
): boolean {
  return (
    settings.delivery.allowMoreRequest &&
    (row.status === S.DELIVERED || row.status === S.IN_PROGRESS) &&
    !isExpired(row) &&
    !r.more.requestedAt &&
    r.progress.delivered >= r.profilesCommitted &&
    r.progress.delivered + r.progress.waiting < r.progress.cap
  );
}

/**
 * What the company told us on the quote besides its roles, which their
 * briefs start from (30 Nov 2026): when it needs people, and its note to us.
 * The note shows only to whoever on the team could open the quote itself.
 */
function saidOnQuote(
  quote: { requirements: Prisma.JsonValue | null; additionalNotes: string | null } | null,
  ctx: EmployerContext | null
) {
  if (!quote) return null;
  const seesQuote = !ctx || ctx.permissions.includes('billing.view');
  return {
    hiringTimeline: readRequirements(quote.requirements)?.hiringTimeline ?? null,
    note: seesQuote ? quote.additionalNotes : null,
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
      quoteRequest: { select: { requirements: true, additionalNotes: true } },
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

  // Its roles (27 Nov 2026), and a delivered Hire Adda candidate's own
  // contact details: delivery unlocked them for the company
  // (cv-unlock.service getContactVisibilitySet)
  const [loaded, contacts] = await Promise.all([
    loadRoles(row.id),
    hireAddaContacts(row.matchedProfiles),
  ]);
  const legacy = isLegacyRequest(row);
  const roles = loaded.map((r) => roleView(r, { legacy, settings }));
  const firstRoleId = roles[0]?.id ?? null;

  const profiles = await Promise.all(
    row.matchedProfiles.map(async (p) => {
      const source = await cvSourceOf(p).catch(() => null);
      const own = p.candidateUserId ? contacts.get(p.candidateUserId) : undefined;
      return {
        id: p.id,
        roleId: p.roleId ?? firstRoleId,
        candidateName: p.candidateName,
        candidateHeadline: p.candidateHeadline,
        candidateExperience: p.candidateExperience,
        candidateLocation: p.candidateLocation,
        candidateSkills: p.candidateSkills,
        qualification: p.qualification,
        currentCompany: p.currentCompany,
        currentCtc: p.currentCtc,
        expectedCtc: p.expectedCtc,
        noticePeriod: p.noticePeriod,
        // What Hire Adda did with them before putting them forward
        screening: screeningLabels(p.screeningSteps),
        candidateEmail: p.candidateEmail ?? own?.email ?? null,
        candidatePhone: p.candidatePhone ?? own?.phone ?? null,
        notes: p.notes,
        /** A Hire Adda candidate: their profile opens in the CV database, contacts unlocked */
        candidateUserId: p.candidateUserId,
        /** Where they came from: Hire Adda, or sourced outside it */
        origin: p.candidateUserId ? 'HIRE_ADDA' : 'EXTERNAL',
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

  // Not held back for an anonymous candidate (the owner, 28 Nov 2026): Hire
  // Adda's team delivers these profiles, and the anonymous profile is about
  // employers finding candidates themselves (anonymous-profile.service.ts)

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
    // The quote it was bought on (27 Nov 2026), for "View your offer"
    quoteRequestId: row.quoteRequestId,
    fromQuote: saidOnQuote(row.quoteRequest, ctx),
    roles,
    totals: {
      roles: roles.length,
      vacancies: roles.reduce((n, r) => n + r.vacancies, 0),
      profilesCommitted: roles.reduce((n, r) => n + r.profilesCommitted, 0),
      delivered: profiles.length,
      fulfilled: allRolesFulfilled(loaded),
    },
    profiles,
    events,
    can: employerCan(row, roles, settings),
  };
}

/** Delivered Hire Adda candidates' own email and phone, by their user id */
async function hireAddaContacts(
  profiles: Array<{ candidateUserId: string | null; deliveredAt: Date | null }>
): Promise<Map<string, { email: string; phone: string | null }>> {
  const ids = [
    ...new Set(
      profiles
        .filter((p) => p.deliveredAt && p.candidateUserId)
        .map((p) => p.candidateUserId as string)
    ),
  ];
  if (ids.length === 0) return new Map();
  const users = await prisma.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, email: true, mobileNumber: true },
  });
  return new Map(users.map((u) => [u.id, { email: u.email, phone: u.mobileNumber }]));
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

/**
 * The request's own brief, as pages before roles sent it (27 Nov 2026): the
 * contact phone and budget are the request's; the role fields go to its one
 * role (a request with several roles takes them per role, `updateRoleBrief`).
 */
export async function updateRequirement(args: {
  userId: string;
  ctx: EmployerContext | null;
  requestId: string;
  input: RequirementInput;
}) {
  const row = await findEmployerRequest(args.userId, args.ctx, args.requestId);
  assertStatus(row, OPEN_STATUSES, 'edited (the brief is fixed once profiles are delivered)');
  const { contactPhone, budgetRange, ...brief } = args.input;
  const own: Prisma.AssistedHiringRequestUpdateManyMutationInput = {};
  if (contactPhone !== undefined && (contactPhone || null) !== row.contactPhone) {
    own.contactPhone = contactPhone || null;
  }
  if (budgetRange !== undefined && (budgetRange || null) !== row.budgetRange) {
    own.budgetRange = budgetRange || null;
  }
  if (Object.keys(own).length) await transition(row.id, OPEN_STATUSES, own, 'edited');
  if (Object.values(brief).every((v) => v === undefined)) {
    return getEmployerRequest(args.userId, args.ctx, row.id);
  }
  const loaded = await loadRoles(row.id);
  if (loaded.length !== 1) {
    throw new AppError(
      "This request hires for several roles: fill in each role's brief.",
      409,
      'BRIEF_PER_ROLE'
    );
  }
  return updateRoleBrief({
    userId: args.userId,
    ctx: args.ctx,
    requestId: row.id,
    roleId: loaded[0].role.id,
    input: {
      title: brief.roleTitle,
      requirementText: brief.requirementText,
      mustHaveSkills: brief.preferredSkills,
      locations:
        brief.preferredLocation === undefined
          ? undefined
          : brief.preferredLocation
            ? [brief.preferredLocation]
            : [],
      noticePeriod: brief.noticePeriod,
    },
  });
}

/**
 * The employer fills in or changes one role's brief (27 Nov 2026): what the
 * person will do, the skills, education, experience, where and how, notice,
 * salary, when they should join. Fixed once the role's candidates are
 * delivered. What was sold (vacancies, level, band, candidates promised)
 * only the team changes.
 */
export async function updateRoleBrief(args: {
  userId: string;
  ctx: EmployerContext | null;
  requestId: string;
  roleId: string;
  input: RoleBriefInput;
}) {
  const row = await findEmployerRequest(args.userId, args.ctx, args.requestId);
  assertStatus(row, LIVE_STATUSES, 'edited');
  await ensureRoles(row.id);
  const role = await prisma.assistedHiringRole.findFirst({
    where: { id: args.roleId, requestId: row.id },
  });
  if (!role) throw new NotFoundError('Role not found');
  const delivered = await prisma.assistedHiringMatchedProfile.count({
    where: { roleId: role.id, deliveredAt: { not: null } },
  });
  if (delivered > 0) {
    throw new AppError(
      "This role's brief is fixed now its candidates are delivered. Message your specialist to change anything.",
      409,
      'BRIEF_FIXED'
    );
  }
  const { data, changed } = roleChanges(role as unknown as Record<string, unknown>, args.input, {
    terms: false,
  });
  if (changed.length === 0) return getEmployerRequest(args.userId, args.ctx, row.id);
  if (changed.includes('title') && !employerMayRename(row, role.title)) {
    throw new AppError(
      "The role's name is part of what you bought. Message your specialist to change it.",
      409,
      'TITLE_FIXED'
    );
  }
  const next = {
    title: (data.title as string | undefined) ?? role.title,
    requirementText:
      data.requirementText === undefined
        ? role.requirementText
        : (data.requirementText as string | null),
  };
  const firstTime = !role.briefSubmittedAt && roleBriefFilled(next);
  // A salary outside the range it was sold on is theirs to set, but the
  // specialist hears of it (30 Nov 2026)
  const salaryAfter = (key: 'ctcMin' | 'ctcMax') => {
    const value = data[key] === undefined ? role[key] : data[key];
    return value === null ? null : Number(value);
  };
  const outsideBand =
    (firstTime || changed.includes('ctcMin') || changed.includes('ctcMax')) &&
    salaryOutsideBand({
      ctcBand: role.ctcBand,
      ctcMin: salaryAfter('ctcMin'),
      ctcMax: salaryAfter('ctcMax'),
    });
  await prisma.$transaction(async (tx) => {
    // The request must still be live: a cancelled one takes no more briefs
    const [locked] = await tx.$queryRaw<Array<{ status: AssistedHiringStatus }>>`
      SELECT "status" FROM "AssistedHiringRequest" WHERE "id" = ${row.id} FOR UPDATE`;
    if (!locked) throw new NotFoundError('Assisted hiring request not found');
    assertStatus(locked, LIVE_STATUSES, 'edited');
    await tx.assistedHiringRole.update({
      where: { id: role.id },
      data: { ...data, ...(firstTime ? { briefSubmittedAt: new Date() } : {}) },
    });
    await syncRequestFromRoles(tx, row.id);
  });
  await recordEvent({
    requestId: row.id,
    action: firstTime ? 'BRIEF_SUBMITTED' : 'BRIEF_UPDATED',
    actor: AssistedHiringActor.EMPLOYER,
    actorUserId: args.userId,
    visible: true,
    data: { roleId: role.id, role: next.title, fields: changed },
  });
  await tellSpecialist(row, {
    headline: firstTime ? `Brief submitted: ${next.title}` : `Brief updated: ${next.title}`,
    detail: `Changed: ${changed.join(', ')}.${
      outsideBand
        ? ` The salary is outside the role's range (${ctcBandLabel(role.ctcBand)} a year).`
        : ''
    }`,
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

/**
 * The employer asks once per role, within the validity, for more candidates
 * (27 Nov 2026; once per request before): once the role's promised
 * candidates are delivered, up to twice as many in all. A delivered request
 * goes back to being sourced until a batch answers it.
 */
export async function requestMoreProfiles(args: {
  userId: string;
  ctx: EmployerContext | null;
  requestId: string;
  /** Needed when the request has more than one role */
  roleId?: string | null;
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
  assertStatus(row, [S.DELIVERED, S.IN_PROGRESS], 'asked for more profiles');
  if (isExpired(row)) {
    throw new AppError(
      "This request's validity has ended. Message your specialist if you need more time.",
      409,
      'REQUEST_EXPIRED'
    );
  }
  const loaded = await loadRoles(row.id);
  const target = args.roleId
    ? loaded.find((r) => r.role.id === args.roleId)
    : loaded.length === 1
      ? loaded[0]
      : undefined;
  if (!target) {
    throw new BadRequestError(
      args.roleId ? 'Role not found' : 'Choose the role you would like more candidates for.'
    );
  }
  const view = roleView(target, { legacy: isLegacyRequest(row), settings });
  if (view.more.requestedAt) {
    throw new AppError(
      `You already asked for more candidates for ${view.title || 'this role'}.`,
      409,
      'MORE_ALREADY_REQUESTED'
    );
  }
  if (view.progress.delivered < view.profilesCommitted) {
    throw new AppError(
      `${view.title || 'This role'} still has candidates on the way: ${view.progress.delivered} of ${view.profilesCommitted} are delivered.`,
      409,
      'MORE_NOT_YET'
    );
  }
  if (view.progress.delivered + view.progress.waiting >= view.progress.cap) {
    throw new AppError(
      `${view.title || 'This role'} already has ${view.progress.cap} candidates, the most it holds.`,
      409,
      'PROFILE_CAP_REACHED'
    );
  }
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    // Once per role, under a concurrent second click
    const marked = await tx.assistedHiringRole.updateMany({
      where: { id: target.role.id, moreRequestedAt: null },
      data: { moreRequestedAt: now, moreRequestNote: args.note, moreFulfilledAt: null },
    });
    if (marked.count === 0) {
      throw new AppError(
        `You already asked for more candidates for ${view.title || 'this role'}.`,
        409,
        'MORE_ALREADY_REQUESTED'
      );
    }
    const moved = await tx.assistedHiringRequest.updateMany({
      where: { id: row.id, status: { in: [S.DELIVERED, S.IN_PROGRESS] } },
      // Sourced again until a batch answers it; the request's own fields say
      // when the latest ask came
      data: { status: S.IN_PROGRESS, moreRequestedAt: now, moreRequestNote: args.note },
    });
    if (moved.count === 0) throw stateError(row.status, 'asked for more profiles');
  });
  await recordEvent({
    requestId: row.id,
    action: 'MORE_REQUESTED',
    actor: AssistedHiringActor.EMPLOYER,
    actorUserId: args.userId,
    visible: true,
    body: args.note,
    data: { roleId: target.role.id, role: view.title },
  });
  await tellSpecialist(row, {
    headline: `More candidates requested: ${view.title || 'the role'}`,
    detail: args.note ?? 'The employer would like another batch for this role.',
  });
  return getEmployerRequest(args.userId, args.ctx, row.id);
}

/**
 * The employer closes the request (optionally rating it): once anything is
 * delivered (27 Nov 2026; only a fully delivered one before), as they may
 * have hired already.
 */
export async function closeByEmployer(args: {
  userId: string;
  ctx: EmployerContext | null;
  requestId: string;
  rating: number | null;
  feedback: string | null;
}) {
  const row = await findEmployerRequest(args.userId, args.ctx, args.requestId);
  if (row.deliveryCount === 0 && (row.status === S.IN_PROGRESS || row.status === S.DELIVERED)) {
    throw new AppError(
      "Nothing has been delivered on this request yet. Message your specialist if you'd like to stop it.",
      409,
      'NOTHING_DELIVERED'
    );
  }
  const now = new Date();
  await transition(
    row.id,
    [S.DELIVERED, S.IN_PROGRESS],
    {
      status: S.COMPLETED,
      completedAt: now,
      completedById: args.userId,
      ...(args.rating
        ? { employerRating: args.rating, employerFeedback: args.feedback, ratedAt: now }
        : {}),
    },
    'closed (nothing has been delivered yet)',
    { deliveryCount: { gt: 0 } }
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
  // An anonymous candidate's CV too: Hire Adda's team delivered it (the
  // owner, 28 Nov 2026; anonymous-profile.service.ts)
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
