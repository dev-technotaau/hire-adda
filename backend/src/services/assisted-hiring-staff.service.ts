/**
 * Assisted Hiring — Hire Adda's team (the super-admin queue and workspace)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The queue (views, search, service-level flags, stats), the specialists,
 * one request in full, and every action on it: claim and assign, the brief,
 * the call and its outcome, sourcing, the shortlist (from Hire Adda's
 * candidates, the off-platform CV library, or by hand with a CV upload),
 * delivery in batches, completion, cancellation, more time, internal notes,
 * messages to the employer, the job post, and the settings.
 *
 * Every action checks the request's status here (the screens only hide
 * buttons), records the history (`recordEvent`, which also audits it as
 * ASSISTED_HIRING_* with the admin's IP and browser) and tells the people
 * it concerns. The routes hold the permissions (assisted_hiring.*).
 */
import { Prisma } from '@prisma/client';
import {
  AssistedHiringActor,
  AssistedHiringCallOutcome,
  AssistedHiringSource,
  AssistedHiringStatus,
  Role,
} from '@prisma/client';
import { prisma } from '../config/prisma';
import { AppError, BadRequestError, NotFoundError } from '../exceptions';
import { listOrderBy, type ListSort } from '../utils/list-sort';
import { blocksCompany } from '../utils/blocked-companies';
import { isDiscoverable } from './candidate-visibility';
import {
  getAssistedHiringSettings,
  updateAssistedHiringSettings,
} from './assisted-hiring-settings.service';
import {
  LIVE_STATUSES,
  OPEN_STATUSES,
  PLACEHOLDER_REQUIREMENT,
  PLACEHOLDER_ROLE,
  allocateReference,
  announceNewRequest,
  assertStatus,
  briefChanges,
  briefFilled,
  consumeForDelivery,
  isExpired,
  recordEvent,
  roleLabel,
  slaFlags,
  transition,
  type RequestMeta,
  type RequirementInput,
} from './assisted-hiring.service';
import {
  appUrl,
  displayName,
  googleCalendarUrl,
  requestUrl,
  staffMember,
  staffUrl,
  staffWith,
  tellEmployerTeam,
  tellStaff,
} from './assisted-hiring-notify';
import {
  cvSourceOf,
  discardCv,
  readProfileCv,
  storeCv,
  type UploadedCv,
} from './assisted-hiring-files';

const S = AssistedHiringStatus;
const STAFF = AssistedHiringActor.STAFF;

interface Actor {
  adminUserId: string;
  request?: RequestMeta | null;
}

async function loadRequest(id: string) {
  const row = await prisma.assistedHiringRequest.findUnique({
    where: { id },
    include: { company: { select: { id: true, companyName: true, userId: true } } },
  });
  if (!row) throw new NotFoundError('Request not found');
  return row;
}

const refOf = (row: { reference: string | null; id: string }) =>
  row.reference ?? row.id.slice(0, 8);

/** The admin's display name (for the employer's history and emails). */
async function adminName(adminUserId: string): Promise<{ name: string; email: string | null }> {
  const admin = await prisma.user.findUnique({
    where: { id: adminUserId },
    select: { firstName: true, lastName: true, email: true },
  });
  return { name: displayName(admin), email: admin?.email ?? null };
}

// =====================================================================
// The queue
// =====================================================================

export type QueueView = 'open' | 'mine' | 'unclaimed' | 'overdue' | 'due_soon' | 'closed' | 'all';
export type QueueSort = 'priority' | 'newest' | 'oldest' | 'expiry';

export interface ListQueueArgs {
  viewerId: string;
  status?: AssistedHiringStatus;
  view?: QueueView;
  assigneeId?: string;
  q?: string;
  sort?: QueueSort;
  /** A column picked in the table header; it wins over `sort` */
  columnSort?: ListSort;
  page?: number;
  limit?: number;
}

export async function listQueue(args: ListQueueArgs) {
  const page = Math.max(1, Math.floor(args.page ?? 1));
  const limit = Math.min(100, Math.max(1, Math.floor(args.limit ?? 25)));
  const settings = await getAssistedHiringSettings();
  const now = new Date();
  const and: Prisma.AssistedHiringRequestWhereInput[] = [];
  const view = args.view ?? 'open';
  if (view === 'open') and.push({ status: { in: LIVE_STATUSES } });
  if (view === 'mine') and.push({ status: { in: LIVE_STATUSES }, assignedAdminId: args.viewerId });
  if (view === 'unclaimed') and.push({ status: { in: LIVE_STATUSES }, assignedAdminId: null });
  if (view === 'overdue') and.push({ status: { in: OPEN_STATUSES }, expiresAt: { lt: now } });
  if (view === 'due_soon') {
    and.push({
      status: { in: OPEN_STATUSES },
      expiresAt: { gte: now, lte: new Date(now.getTime() + settings.sla.dueSoonHours * 3_600_000) },
    });
  }
  if (view === 'closed') and.push({ status: { in: [S.COMPLETED, S.CANCELLED] } });
  if (args.status) and.push({ status: args.status });
  if (args.assigneeId) and.push({ assignedAdminId: args.assigneeId });
  const q = args.q?.trim();
  if (q) {
    and.push({
      OR: [
        { reference: { contains: q, mode: 'insensitive' } },
        { roleTitle: { contains: q, mode: 'insensitive' } },
        { contactEmail: { contains: q, mode: 'insensitive' } },
        { company: { companyName: { contains: q, mode: 'insensitive' } } },
        { employer: { email: { contains: q, mode: 'insensitive' } } },
      ],
    });
  }
  const where: Prisma.AssistedHiringRequestWhereInput = and.length ? { AND: and } : {};
  const queueOrder: Prisma.AssistedHiringRequestOrderByWithRelationInput[] =
    args.sort === 'newest'
      ? [{ createdAt: 'desc' }]
      : args.sort === 'oldest'
        ? [{ createdAt: 'asc' }]
        : args.sort === 'expiry'
          ? [{ expiresAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }]
          : [
              { status: 'asc' },
              { expiresAt: { sort: 'asc', nulls: 'last' } },
              { createdAt: 'asc' },
            ];
  const orderBy = listOrderBy<Prisma.AssistedHiringRequestOrderByWithRelationInput>(
    args.columnSort,
    {
      reference: (o) => ({ reference: { sort: o, nulls: 'last' } }),
      company: (o) => ({ company: { companyName: o } }),
      status: (o) => ({ status: o }),
      specialist: (o) => [{ assignedAdmin: { firstName: o } }, { assignedAdmin: { lastName: o } }],
      call: (o) => ({ callScheduledAt: { sort: o, nulls: 'last' } }),
      validity: (o) => ({ expiresAt: { sort: o, nulls: 'last' } }),
      createdAt: (o) => ({ createdAt: o }),
    },
    queueOrder,
    (o) => ({ id: o })
  );

  const [rows, total] = await prisma.$transaction([
    prisma.assistedHiringRequest.findMany({
      where,
      orderBy,
      skip: (page - 1) * limit,
      take: limit,
      include: {
        company: { select: { id: true, companyName: true, logo: true, isVerified: true } },
        employer: { select: { id: true, email: true, firstName: true, lastName: true } },
        assignedAdmin: { select: { id: true, firstName: true, lastName: true, email: true } },
        matchedProfiles: { select: { deliveredAt: true } },
      },
    }),
    prisma.assistedHiringRequest.count({ where }),
  ]);

  return {
    items: rows.map((r) => ({
      id: r.id,
      reference: r.reference,
      status: r.status,
      source: r.source,
      roleTitle: r.roleTitle === PLACEHOLDER_ROLE ? null : r.roleTitle,
      requirementSnippet:
        r.requirementText === PLACEHOLDER_REQUIREMENT ? null : r.requirementText.slice(0, 220),
      briefSubmitted: Boolean(r.requirementSubmittedAt),
      preferredLocation: r.preferredLocation,
      budgetRange: r.budgetRange,
      company: r.company
        ? {
            id: r.company.id,
            name: r.company.companyName,
            logo: r.company.logo,
            verified: r.company.isVerified,
          }
        : null,
      employer: { id: r.employer.id, name: displayName(r.employer), email: r.employer.email },
      assignee: r.assignedAdmin
        ? { id: r.assignedAdmin.id, name: displayName(r.assignedAdmin) }
        : null,
      createdAt: r.createdAt,
      expiresAt: r.expiresAt,
      callScheduledAt: r.callScheduledAt,
      deliveredAt: r.deliveredAt,
      moreRequestedAt: r.moreRequestedAt,
      matchedCount: r.matchedProfiles.length,
      deliveredCount: r.matchedProfiles.filter((p) => p.deliveredAt).length,
      sla: slaFlags(r, settings, now),
    })),
    pagination: { total, page, limit, pages: Math.ceil(total / limit) || 1 },
  };
}

/** Numbers for the queue's header. */
export async function getQueueStats(viewerId: string) {
  const settings = await getAssistedHiringSettings();
  const now = new Date();
  const dayStart = new Date(now);
  // India's day (UTC+5:30), for "calls today"
  const ist = new Date(now.getTime() + 330 * 60_000);
  dayStart.setTime(
    Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - 330 * 60_000
  );
  const dayEnd = new Date(dayStart.getTime() + 86_400_000);
  const since = new Date(now.getTime() - 30 * 86_400_000);
  const [
    open,
    unclaimed,
    mine,
    overdue,
    dueSoon,
    callsToday,
    awaitingBrief,
    delivered30,
    completed30,
    cancelled30,
    averages,
  ] = await Promise.all([
    prisma.assistedHiringRequest.count({ where: { status: { in: LIVE_STATUSES } } }),
    prisma.assistedHiringRequest.count({
      where: { status: { in: LIVE_STATUSES }, assignedAdminId: null },
    }),
    prisma.assistedHiringRequest.count({
      where: { status: { in: LIVE_STATUSES }, assignedAdminId: viewerId },
    }),
    prisma.assistedHiringRequest.count({
      where: { status: { in: OPEN_STATUSES }, expiresAt: { lt: now } },
    }),
    prisma.assistedHiringRequest.count({
      where: {
        status: { in: OPEN_STATUSES },
        expiresAt: {
          gte: now,
          lte: new Date(now.getTime() + settings.sla.dueSoonHours * 3_600_000),
        },
      },
    }),
    prisma.assistedHiringRequest.count({
      where: {
        status: { in: LIVE_STATUSES },
        callScheduledAt: { gte: dayStart, lt: dayEnd },
      },
    }),
    prisma.assistedHiringRequest.count({
      where: { status: { in: OPEN_STATUSES }, requirementSubmittedAt: null },
    }),
    prisma.assistedHiringRequest.count({ where: { deliveredAt: { gte: since } } }),
    prisma.assistedHiringRequest.count({ where: { completedAt: { gte: since } } }),
    prisma.assistedHiringRequest.count({ where: { cancelledAt: { gte: since } } }),
    prisma.$queryRaw<
      Array<{
        claim: number | null;
        deliver: number | null;
        rating: number | null;
        ratings: bigint | number;
      }>
    >`
        SELECT
          AVG(EXTRACT(EPOCH FROM ("claimedAt" - "createdAt")) / 3600)
            FILTER (WHERE "claimedAt" IS NOT NULL) AS claim,
          AVG(EXTRACT(EPOCH FROM ("deliveredAt" - "createdAt")) / 3600)
            FILTER (WHERE "deliveredAt" IS NOT NULL AND "deliveryCount" = 1) AS deliver,
          AVG("employerRating") FILTER (WHERE "employerRating" IS NOT NULL) AS rating,
          COUNT(*) FILTER (WHERE "employerRating" IS NOT NULL) AS ratings
        FROM "AssistedHiringRequest"
        WHERE "createdAt" >= ${since}`,
  ]);
  const avg = averages[0];
  const round = (v: number | null | undefined) =>
    v === null || v === undefined ? null : Math.round(Number(v) * 10) / 10;
  return {
    open,
    unclaimed,
    mine,
    overdue,
    dueSoon,
    callsToday,
    awaitingBrief,
    last30Days: {
      delivered: delivered30,
      completed: completed30,
      cancelled: cancelled30,
      avgHoursToClaim: round(avg?.claim),
      avgHoursToFirstDelivery: round(avg?.deliver),
      avgRating: round(avg?.rating),
      ratings: Number(avg?.ratings ?? 0),
    },
    sla: settings.sla,
  };
}

/** The people a request can be assigned to, with what they hold now. */
export async function listSpecialists() {
  const people = await staffWith('assisted_hiring.claim');
  const counts = await prisma.assistedHiringRequest.groupBy({
    by: ['assignedAdminId'],
    where: { status: { in: LIVE_STATUSES }, assignedAdminId: { in: people.map((p) => p.id) } },
    _count: { _all: true },
  });
  const open = new Map(counts.map((c) => [c.assignedAdminId, c._count._all]));
  return people
    .map((p) => ({
      id: p.id,
      name: displayName(p),
      email: p.email,
      openRequests: open.get(p.id) ?? 0,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// =====================================================================
// One request in full
// =====================================================================

// Shared with a job's matched candidates (utils/blocked-companies.ts)
export { blocksCompany };

export async function getRequestDetail(id: string) {
  const settings = await getAssistedHiringSettings();
  const row = await prisma.assistedHiringRequest.findUnique({
    where: { id },
    include: {
      company: {
        select: {
          id: true,
          companyName: true,
          slug: true,
          logo: true,
          isVerified: true,
          userId: true,
          user: {
            select: { id: true, email: true, firstName: true, lastName: true, mobileNumber: true },
          },
        },
      },
      employer: {
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          mobileNumber: true,
          whatsappNumber: true,
          isWhatsappVerified: true,
        },
      },
      assignedAdmin: { select: { id: true, firstName: true, lastName: true, email: true } },
      jobPost: {
        select: {
          id: true,
          title: true,
          status: true,
          slug: true,
          _count: { select: { applications: true } },
        },
      },
      order: {
        select: {
          id: true,
          receiptNumber: true,
          status: true,
          totalPaise: true,
          currency: true,
          paidAt: true,
          refundedAt: true,
          plan: { select: { code: true, name: true } },
        },
      },
      matchedProfiles: {
        orderBy: [
          { deliveryBatch: { sort: 'asc', nulls: 'last' } },
          { position: 'asc' },
          { createdAt: 'asc' },
        ],
        include: {
          candidate: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
              avatar: true,
              candidateProfile: {
                select: { blockedCompanies: true, profileVisibility: true, resumeSearchable: true },
              },
            },
          },
        },
      },
      events: {
        orderBy: { createdAt: 'asc' },
        take: 1000,
        include: {
          actorUser: { select: { id: true, firstName: true, lastName: true, email: true } },
        },
      },
    },
  });
  if (!row) throw new NotFoundError('Request not found');

  const pendingRefunds = row.orderId
    ? await prisma.refundRequest.count({ where: { orderId: row.orderId, status: 'PENDING' } })
    : 0;
  const people = new Map<string, string>();
  const ids = [row.createdById, row.completedById, row.cancelledById].filter((x): x is string =>
    Boolean(x)
  );
  if (ids.length) {
    const users = await prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, firstName: true, lastName: true, email: true },
    });
    for (const u of users) people.set(u.id, displayName(u));
  }

  const profiles = await Promise.all(
    row.matchedProfiles.map(async (p) => ({
      id: p.id,
      position: p.position,
      candidateUserId: p.candidateUserId,
      candidate: p.candidate
        ? {
            id: p.candidate.id,
            name: displayName(p.candidate),
            email: p.candidate.email,
            avatar: p.candidate.avatar,
          }
        : null,
      blocksCompany: p.candidate?.candidateProfile
        ? blocksCompany(p.candidate.candidateProfile.blockedCompanies, row.company?.companyName)
        : false,
      // Made their profile private or turned off the resume search since
      // (Settings → Privacy): no employer may be sent it
      hiddenFromEmployers: p.candidate?.candidateProfile
        ? !isDiscoverable(p.candidate.candidateProfile)
        : false,
      offPlatformCandidateId: p.offPlatformCandidateId,
      offPlatformResumeId: p.offPlatformResumeId,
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
      resumeUrl: p.resumeUrl,
      resumeFileName: p.resumeFileName,
      cvSource: await cvSourceOf(p).catch(() => null),
      deliveredAt: p.deliveredAt,
      deliveryBatch: p.deliveryBatch,
      employerStatus: p.employerStatus,
      employerNote: p.employerNote,
      employerStatusAt: p.employerStatusAt,
      createdAt: p.createdAt,
    }))
  );

  const delivered = profiles.filter((p) => p.deliveredAt).length;
  return {
    id: row.id,
    reference: row.reference,
    status: row.status,
    source: row.source,
    sourceNote: row.sourceNote,
    createdBy: row.createdById ? (people.get(row.createdById) ?? null) : null,
    company: row.company
      ? {
          id: row.company.id,
          name: row.company.companyName,
          slug: row.company.slug,
          logo: row.company.logo,
          verified: row.company.isVerified,
          owner: row.company.user
            ? {
                id: row.company.user.id,
                name: displayName(row.company.user),
                email: row.company.user.email,
                phone: row.company.user.mobileNumber,
              }
            : null,
        }
      : null,
    employer: {
      id: row.employer.id,
      name: displayName(row.employer),
      email: row.employer.email,
      phone: row.employer.mobileNumber,
      whatsapp: row.employer.isWhatsappVerified
        ? (row.employer.whatsappNumber ?? row.employer.mobileNumber)
        : null,
    },
    brief: {
      roleTitle: row.roleTitle === PLACEHOLDER_ROLE ? '' : row.roleTitle,
      requirementText: row.requirementText === PLACEHOLDER_REQUIREMENT ? '' : row.requirementText,
      preferredSkills: row.preferredSkills,
      preferredLocation: row.preferredLocation,
      budgetRange: row.budgetRange,
      noticePeriod: row.noticePeriod,
      contactEmail: row.contactEmail,
      contactPhone: row.contactPhone,
      submittedAt: row.requirementSubmittedAt,
    },
    preferredCallTimes: row.preferredCallTimes,
    callPreferenceNote: row.callPreferenceNote,
    call: row.callScheduledAt
      ? {
          at: row.callScheduledAt,
          durationMinutes: row.callDurationMinutes,
          meetingLink: row.callMeetingLink,
          outcome: row.callOutcome,
          heldAt: row.callHeldAt,
          summary: row.callSummary,
          reminderSentAt: row.callReminderSentAt,
        }
      : null,
    legacyNotes: row.internalNotes,
    assignee: row.assignedAdmin
      ? {
          id: row.assignedAdmin.id,
          name: displayName(row.assignedAdmin),
          email: row.assignedAdmin.email,
        }
      : null,
    jobPost: row.jobPost
      ? {
          id: row.jobPost.id,
          title: row.jobPost.title,
          status: row.jobPost.status,
          slug: row.jobPost.slug,
          applications: row.jobPost._count.applications,
        }
      : null,
    order: row.order
      ? {
          id: row.order.id,
          receiptNumber: row.order.receiptNumber,
          status: row.order.status,
          totalPaise: row.order.totalPaise,
          currency: row.order.currency,
          paidAt: row.order.paidAt,
          refundedAt: row.order.refundedAt,
          planName: row.order.plan.name,
          pendingRefundRequests: pendingRefunds,
        }
      : null,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    expired: isExpired(row),
    claimedAt: row.claimedAt,
    sourcingStartedAt: row.sourcingStartedAt,
    deliveredAt: row.deliveredAt,
    deliveryCount: row.deliveryCount,
    moreRequestedAt: row.moreRequestedAt,
    moreRequestNote: row.moreRequestNote,
    completedAt: row.completedAt,
    completedBy: row.completedById ? (people.get(row.completedById) ?? 'The employer') : null,
    cancelledAt: row.cancelledAt,
    cancelledBy: row.cancelledById ? (people.get(row.cancelledById) ?? null) : null,
    cancelReason: row.cancelReason,
    hireConfirmedAt: row.hireConfirmedAt,
    rating: row.employerRating
      ? { value: row.employerRating, feedback: row.employerFeedback, at: row.ratedAt }
      : null,
    profiles,
    counts: { total: profiles.length, delivered, undelivered: profiles.length - delivered },
    events: row.events.map((e) => ({
      id: e.id,
      action: e.action,
      actor: e.actor,
      actorName: e.actor === AssistedHiringActor.SYSTEM ? 'System' : displayName(e.actorUser),
      visibleToEmployer: e.visibleToEmployer,
      body: e.body,
      data: e.data,
      createdAt: e.createdAt,
    })),
    sla: slaFlags(row, settings, new Date()),
    limits: {
      maxProfiles: settings.delivery.maxProfiles,
      maxExtensionDays: settings.extension.maxDays,
    },
    state: {
      canClaim: LIVE_STATUSES.includes(row.status) && !row.assignedAdminId,
      canSchedule: OPEN_STATUSES.includes(row.status),
      canRecordOutcome: OPEN_STATUSES.includes(row.status) && Boolean(row.callScheduledAt),
      canStart: row.status === S.PENDING || row.status === S.CALL_SCHEDULED,
      canAddProfiles:
        LIVE_STATUSES.includes(row.status) && profiles.length < settings.delivery.maxProfiles,
      canDeliver:
        (row.status === S.IN_PROGRESS || row.status === S.DELIVERED) &&
        profiles.length - delivered > 0,
      canComplete:
        row.status === S.DELIVERED || (row.status === S.IN_PROGRESS && row.deliveryCount > 0),
      canCancel: LIVE_STATUSES.includes(row.status),
      canExtend: LIVE_STATUSES.includes(row.status),
      canEditBrief: LIVE_STATUSES.includes(row.status),
      canMessage: row.status !== S.CANCELLED,
    },
  };
}

// =====================================================================
// Opening a request by hand
// =====================================================================

/** The team opens a request for a company (complimentary, enterprise, a replacement). */
export async function createManualRequest(
  actor: Actor & {
    companyId: string;
    reason: string;
    roleTitle?: string | null;
    requirementText?: string | null;
    validityDays: number;
    assignToMe: boolean;
  }
) {
  const company = await prisma.companyProfile.findUnique({
    where: { id: actor.companyId },
    select: {
      id: true,
      companyName: true,
      userId: true,
      mergedIntoId: true,
      user: { select: { id: true, email: true, mobileNumber: true, role: true, isActive: true } },
    },
  });
  if (!company || company.mergedIntoId) throw new NotFoundError('Company not found');
  if (!company.user || company.user.role !== Role.EMPLOYER || !company.user.isActive) {
    throw new AppError(
      "This company has no active owner on Hire Adda, so there's nobody to work with.",
      409,
      'NO_OWNER'
    );
  }
  const owner = company.user;
  const now = new Date();
  const created = await prisma.$transaction(async (tx) => {
    const reference = await allocateReference(tx);
    const role = actor.roleTitle?.trim() || PLACEHOLDER_ROLE;
    const text = actor.requirementText?.trim() || PLACEHOLDER_REQUIREMENT;
    return tx.assistedHiringRequest.create({
      data: {
        reference,
        employerId: owner.id,
        companyId: company.id,
        source: AssistedHiringSource.MANUAL,
        sourceNote: actor.reason,
        createdById: actor.adminUserId,
        roleTitle: role,
        requirementText: text,
        requirementSubmittedAt: briefFilled(role, text) ? now : null,
        contactEmail: owner.email,
        contactPhone: owner.mobileNumber ?? null,
        startedAt: now,
        expiresAt: new Date(now.getTime() + actor.validityDays * 86_400_000),
        status: S.PENDING,
        ...(actor.assignToMe ? { assignedAdminId: actor.adminUserId, claimedAt: now } : {}),
      },
      select: { id: true, reference: true },
    });
  });
  await recordEvent({
    requestId: created.id,
    action: 'CREATED',
    actor: STAFF,
    actorUserId: actor.adminUserId,
    visible: true,
    body: null,
    data: { validityDays: actor.validityDays, companyId: company.id },
    audit: { request: actor.request, details: { reason: actor.reason } },
  });
  if (actor.assignToMe) {
    await recordEvent({
      requestId: created.id,
      action: 'CLAIMED',
      actor: STAFF,
      actorUserId: actor.adminUserId,
      visible: true,
      audit: { request: actor.request, details: { onCreate: true } },
    });
  }
  await announceNewRequest(created.id);
  // Taken by the opener: the company meets its specialist, as with a claim
  if (actor.assignToMe) await tellEmployerAboutSpecialist(created.id, actor.adminUserId);
  return { id: created.id, reference: created.reference };
}

// =====================================================================
// Ownership
// =====================================================================

async function tellEmployerAboutSpecialist(
  requestId: string,
  specialistId: string,
  opts: { reassigned?: boolean } = {}
) {
  const req = await loadRequest(requestId);
  const specialist = await prisma.user.findUnique({
    where: { id: specialistId },
    select: { firstName: true, lastName: true, email: true },
  });
  if (!specialist) return;
  const { assistedHiringSpecialistEmail } = await import('../templates/email/assisted-hiring');
  const name = displayName(specialist);
  const callToBook = req.status === S.PENDING && !req.callScheduledAt;
  await tellEmployerTeam(req, {
    title: `${name} is ${opts.reassigned ? 'now ' : ''}your Hire Adda specialist`,
    message: callToBook
      ? `${name} is looking after ${refOf(req)} and will book the requirement call.`
      : `${name} is ${opts.reassigned ? 'now ' : ''}looking after ${refOf(req)}.`,
    email: (p) =>
      assistedHiringSpecialistEmail({
        name: p.firstName ?? 'there',
        reference: refOf(req),
        roleTitle: req.roleTitle,
        specialistName: name,
        specialistEmail: specialist.email,
        requestUrl: requestUrl(req.id),
        reassigned: opts.reassigned,
        callToBook,
      }),
    replyTo: specialist.email,
  });
}

/** Take the request (only if nobody has it). */
export async function claimRequest(actor: Actor & { requestId: string }) {
  const req = await loadRequest(actor.requestId);
  assertStatus(req, LIVE_STATUSES, 'claimed');
  if (req.assignedAdminId === actor.adminUserId) return getRequestDetail(req.id);
  if (req.assignedAdminId) {
    const holder = await adminName(req.assignedAdminId);
    throw new AppError(
      `${holder.name} already looks after this request. Ask a manager to reassign it.`,
      409,
      'ALREADY_CLAIMED'
    );
  }
  const res = await prisma.assistedHiringRequest.updateMany({
    where: { id: req.id, assignedAdminId: null, status: { in: LIVE_STATUSES } },
    data: { assignedAdminId: actor.adminUserId, claimedAt: req.claimedAt ?? new Date() },
  });
  if (res.count === 0) {
    throw new AppError('Someone claimed it a moment ago. Reload the request.', 409, 'CHANGED');
  }
  await recordEvent({
    requestId: req.id,
    action: 'CLAIMED',
    actor: STAFF,
    actorUserId: actor.adminUserId,
    visible: true,
    audit: { request: actor.request },
  });
  await tellEmployerAboutSpecialist(req.id, actor.adminUserId);
  return getRequestDetail(req.id);
}

/** Make the acting admin the specialist when nobody is (scheduling, sourcing, delivering). */
async function ensureAssigned(requestId: string, actor: Actor): Promise<void> {
  const res = await prisma.assistedHiringRequest.updateMany({
    where: { id: requestId, assignedAdminId: null },
    data: { assignedAdminId: actor.adminUserId, claimedAt: new Date() },
  });
  if (res.count === 0) return;
  await recordEvent({
    requestId,
    action: 'CLAIMED',
    actor: STAFF,
    actorUserId: actor.adminUserId,
    visible: true,
    audit: { request: actor.request },
  });
  await tellEmployerAboutSpecialist(requestId, actor.adminUserId);
}

/** A manager gives the request to a specialist (or takes it off them). */
export async function assignRequest(
  actor: Actor & { requestId: string; assigneeId: string | null; note?: string | null }
) {
  const req = await loadRequest(actor.requestId);
  assertStatus(req, LIVE_STATUSES, 'reassigned');
  if (req.assignedAdminId === actor.assigneeId) return getRequestDetail(req.id);
  if (actor.assigneeId) {
    const eligible = await staffWith('assisted_hiring.claim');
    if (!eligible.some((p) => p.id === actor.assigneeId)) {
      throw new BadRequestError("That person can't work Assisted Hiring requests.");
    }
  }
  await prisma.assistedHiringRequest.update({
    where: { id: req.id },
    data: {
      assignedAdminId: actor.assigneeId,
      ...(actor.assigneeId && !req.claimedAt ? { claimedAt: new Date() } : {}),
    },
  });
  const previous = req.assignedAdminId ? await adminName(req.assignedAdminId) : null;
  const next = actor.assigneeId ? await adminName(actor.assigneeId) : null;
  await recordEvent({
    requestId: req.id,
    action: actor.assigneeId ? 'ASSIGNED' : 'UNASSIGNED',
    actor: STAFF,
    actorUserId: actor.adminUserId,
    visible: Boolean(actor.assigneeId),
    // Names only: the employer sees this row
    data: { from: previous?.name ?? null, to: next?.name ?? null },
    audit: {
      request: actor.request,
      details: { assigneeId: actor.assigneeId, note: actor.note ?? null },
    },
  });
  if (actor.note) {
    // The hand-over note stays with the team
    await recordEvent({
      requestId: req.id,
      action: 'NOTE',
      actor: STAFF,
      actorUserId: actor.adminUserId,
      body: actor.note,
      // The trail notes it; the text stays in the request's history
      audit: { request: actor.request, details: { with: 'ASSIGNED' } },
    });
  }
  if (actor.assigneeId) {
    const assignee = await staffMember(actor.assigneeId);
    if (assignee && actor.assigneeId !== actor.adminUserId) {
      const { assistedHiringStaffAlertEmail } = await import('../templates/email/assisted-hiring');
      await tellStaff([assignee], {
        title: `${refOf(req)} is yours`,
        message: `${req.company?.companyName ?? 'A company'}'s Assisted Hiring request was assigned to you.`,
        link: `/super-admin/assisted-hiring/${req.id}`,
        requestId: req.id,
        email: (p) =>
          assistedHiringStaffAlertEmail({
            name: p.firstName ?? 'there',
            reference: refOf(req),
            roleTitle: req.roleTitle,
            companyName: req.company?.companyName ?? 'A company',
            headline: 'Assigned to you',
            detail: actor.note ?? null,
            link: staffUrl(req.id),
          }),
      });
    }
    await tellEmployerAboutSpecialist(req.id, actor.assigneeId, {
      reassigned: Boolean(req.assignedAdminId),
    });
  }
  return getRequestDetail(req.id);
}

// =====================================================================
// The brief and the call
// =====================================================================

/** The team writes the brief (from the call) or corrects it. */
export async function updateBriefAsStaff(
  actor: Actor & { requestId: string; input: RequirementInput }
) {
  const req = await loadRequest(actor.requestId);
  assertStatus(req, LIVE_STATUSES, 'edited');
  const { data, changed } = briefChanges(req, actor.input);
  if (changed.length === 0) return getRequestDetail(req.id);
  const nextRole = (data.roleTitle as string | undefined) ?? req.roleTitle;
  const nextText = (data.requirementText as string | undefined) ?? req.requirementText;
  const firstTime = !req.requirementSubmittedAt && briefFilled(nextRole, nextText);
  await transition(
    req.id,
    LIVE_STATUSES,
    { ...data, ...(firstTime ? { requirementSubmittedAt: new Date() } : {}) },
    'edited'
  );
  await recordEvent({
    requestId: req.id,
    action: 'BRIEF_UPDATED',
    actor: STAFF,
    actorUserId: actor.adminUserId,
    visible: true,
    data: { fields: changed },
    audit: { request: actor.request },
  });
  return getRequestDetail(req.id);
}

/** Book (or move) the requirement call; the employer's team is told. */
export async function scheduleCall(
  actor: Actor & {
    requestId: string;
    callAt: Date;
    durationMinutes: number;
    meetingLink: string | null;
    note?: string | null;
  }
) {
  const req = await loadRequest(actor.requestId);
  assertStatus(req, OPEN_STATUSES, 'given a call');
  if (actor.callAt.getTime() < Date.now() - 5 * 60_000) {
    throw new BadRequestError('Choose a time that is still to come.');
  }
  if (actor.callAt.getTime() > Date.now() + 60 * 86_400_000) {
    throw new BadRequestError('Book the call within the next 60 days.');
  }
  const rescheduled = Boolean(req.callScheduledAt);
  await transition(
    req.id,
    OPEN_STATUSES,
    {
      callScheduledAt: actor.callAt,
      callDurationMinutes: actor.durationMinutes,
      callMeetingLink: actor.meetingLink,
      callOutcome: null,
      callHeldAt: null,
      callReminderSentAt: null,
      ...(req.status === S.PENDING ? { status: S.CALL_SCHEDULED } : {}),
    },
    'given a call'
  );
  await ensureAssigned(req.id, actor);
  await recordEvent({
    requestId: req.id,
    action: rescheduled ? 'CALL_RESCHEDULED' : 'CALL_SCHEDULED',
    actor: STAFF,
    actorUserId: actor.adminUserId,
    visible: true,
    data: {
      callAt: actor.callAt.toISOString(),
      durationMinutes: actor.durationMinutes,
      meetingLink: actor.meetingLink,
    },
    audit: { request: actor.request },
  });
  if (actor.note) {
    await recordEvent({
      requestId: req.id,
      action: 'NOTE',
      actor: STAFF,
      actorUserId: actor.adminUserId,
      body: actor.note,
      audit: { request: actor.request, details: { with: 'CALL_SCHEDULED' } },
    });
  }
  const fresh = await loadRequest(req.id);
  const specialist = fresh.assignedAdminId ? await adminName(fresh.assignedAdminId) : null;
  const reference = refOf(fresh);
  const calendarUrl = googleCalendarUrl({
    title: `Hire Adda requirement call: ${roleLabel(fresh.roleTitle)}`,
    start: actor.callAt,
    minutes: actor.durationMinutes,
    details: `Assisted Hiring ${reference}. ${requestUrl(fresh.id)}`,
    location: actor.meetingLink,
  });
  const { assistedHiringCallScheduledEmail, callTime } =
    await import('../templates/email/assisted-hiring');
  const when = callTime(actor.callAt);
  await tellEmployerTeam(fresh, {
    title: rescheduled ? 'Your requirement call has moved' : 'Your requirement call is booked',
    message: `${when}${specialist ? ` with ${specialist.name}` : ''}.`,
    email: (p) =>
      assistedHiringCallScheduledEmail({
        name: p.firstName ?? 'there',
        reference,
        roleTitle: fresh.roleTitle,
        callAt: actor.callAt,
        durationMinutes: actor.durationMinutes,
        meetingLink: actor.meetingLink,
        specialistName: specialist?.name ?? null,
        rescheduled,
        requestUrl: requestUrl(fresh.id),
        calendarUrl,
      }),
    replyTo: specialist?.email ?? null,
    whatsapp: async () => {
      const { assistedHiringCallScheduledWhatsapp } = await import('../templates/whatsapp');
      return assistedHiringCallScheduledWhatsapp(
        roleLabel(fresh.roleTitle),
        when,
        requestUrl(fresh.id)
      );
    },
    method: 'assistedHiringCallScheduled',
    push: true,
  });
  return getRequestDetail(req.id);
}

/** How the call went: held (with a summary for the team) or a no-show. */
export async function recordCallOutcome(
  actor: Actor & { requestId: string; outcome: AssistedHiringCallOutcome; summary?: string | null }
) {
  const req = await loadRequest(actor.requestId);
  assertStatus(req, OPEN_STATUSES, 'given a call outcome');
  if (!req.callScheduledAt) throw new BadRequestError('Book the call first.');
  const held = actor.outcome === AssistedHiringCallOutcome.HELD;
  await transition(
    req.id,
    OPEN_STATUSES,
    {
      callOutcome: actor.outcome,
      callHeldAt: held ? new Date() : null,
      ...(actor.summary !== undefined ? { callSummary: actor.summary } : {}),
    },
    'given a call outcome'
  );
  await recordEvent({
    requestId: req.id,
    action: held ? 'CALL_HELD' : 'CALL_NO_SHOW',
    actor: STAFF,
    actorUserId: actor.adminUserId,
    visible: true,
    audit: { request: actor.request },
  });
  if (actor.summary) {
    await recordEvent({
      requestId: req.id,
      action: 'NOTE',
      actor: STAFF,
      actorUserId: actor.adminUserId,
      body: `Call summary: ${actor.summary}`,
      audit: { request: actor.request, details: { with: 'CALL_OUTCOME' } },
    });
  }
  if (!held) {
    await tellEmployerTeam(req, {
      title: 'We missed you for the requirement call',
      message: `${refOf(req)}: message your specialist to book another time.`,
      type: 'WARNING',
      push: true,
    });
  }
  return getRequestDetail(req.id);
}

/** Start sourcing (after the call, or straight away when the brief is clear). */
export async function startSourcing(actor: Actor & { requestId: string }) {
  const req = await loadRequest(actor.requestId);
  await transition(
    req.id,
    [S.PENDING, S.CALL_SCHEDULED],
    { status: S.IN_PROGRESS, sourcingStartedAt: new Date() },
    'moved to sourcing'
  );
  await ensureAssigned(req.id, actor);
  await recordEvent({
    requestId: req.id,
    action: 'SOURCING_STARTED',
    actor: STAFF,
    actorUserId: actor.adminUserId,
    visible: true,
    audit: { request: actor.request },
  });
  await tellEmployerTeam(req, {
    title: "We're sourcing candidates for you",
    message: `${refOf(req)}: your specialist is finding matching profiles for ${roleLabel(req.roleTitle)}.`,
  });
  return getRequestDetail(req.id);
}

// =====================================================================
// Finding candidates
// =====================================================================

const NOTICE_LABEL: Record<string, string> = {
  IMMEDIATE: 'Immediate',
  FIFTEEN_DAYS: '15 days',
  THIRTY_DAYS: '30 days',
  SIXTY_DAYS: '60 days',
  NINETY_DAYS: '90 days',
  MORE_THAN_NINETY_DAYS: 'More than 90 days',
};

const expYears = (y: number | null | undefined) =>
  y === null || y === undefined
    ? null
    : y < 1
      ? 'Under 1 year'
      : `${Math.round(y * 10) / 10} years`;

function ctcText(min: Prisma.Decimal | null, max: Prisma.Decimal | null, currency: string) {
  const fmt = (d: Prisma.Decimal) => Number(d).toLocaleString('en-IN');
  if (min && max) return `${currency} ${fmt(min)}–${fmt(max)}`;
  if (min) return `${currency} ${fmt(min)}+`;
  if (max) return `Up to ${currency} ${fmt(max)}`;
  return null;
}

/**
 * Hire Adda candidates for the request: by name, email, headline, role,
 * company or skill, or (with `suggest`) whose skills match the brief.
 */
export async function searchCandidates(args: { requestId: string; q?: string; suggest?: boolean }) {
  const req = await loadRequest(args.requestId);
  const q = args.q?.trim();
  const and: Prisma.CandidateProfileWhereInput[] = [
    { user: { role: Role.CANDIDATE, isActive: true, isSuspended: false } },
  ];
  if (q) {
    and.push({
      OR: [
        { user: { firstName: { contains: q, mode: 'insensitive' } } },
        { user: { lastName: { contains: q, mode: 'insensitive' } } },
        { user: { email: { contains: q, mode: 'insensitive' } } },
        { headline: { contains: q, mode: 'insensitive' } },
        { currentRole: { contains: q, mode: 'insensitive' } },
        { currentCompany: { contains: q, mode: 'insensitive' } },
        { skills: { has: q } },
      ],
    });
  }
  if (args.suggest || !q) {
    const skills = req.preferredSkills.flatMap((s) => [
      s,
      s.toLowerCase(),
      s.replace(/\b\w/g, (c) => c.toUpperCase()),
    ]);
    if (skills.length) and.push({ skills: { hasSome: [...new Set(skills)] } });
    else if (!q && req.roleTitle !== PLACEHOLDER_ROLE) {
      and.push({
        OR: [
          { currentRole: { contains: req.roleTitle, mode: 'insensitive' } },
          { headline: { contains: req.roleTitle, mode: 'insensitive' } },
        ],
      });
    }
  }
  const rows = await prisma.candidateProfile.findMany({
    where: { AND: and },
    orderBy: { updatedAt: 'desc' },
    take: 25,
    select: {
      userId: true,
      headline: true,
      currentRole: true,
      currentCompany: true,
      currentLocation: true,
      experienceYears: true,
      skills: true,
      noticePeriod: true,
      resume: true,
      generatedResumeUrl: true,
      blockedCompanies: true,
      profileVisibility: true,
      resumeSearchable: true,
      user: { select: { firstName: true, lastName: true, email: true, avatar: true } },
    },
  });
  const added = new Set(
    (
      await prisma.assistedHiringMatchedProfile.findMany({
        where: { requestId: req.id, candidateUserId: { not: null } },
        select: { candidateUserId: true },
      })
    ).map((p) => p.candidateUserId)
  );
  const wanted = new Set(req.preferredSkills.map((s) => s.toLowerCase()));
  return rows.map((r) => ({
    userId: r.userId,
    name: displayName(r.user),
    email: r.user.email,
    avatar: r.user.avatar,
    headline: r.headline ?? r.currentRole,
    currentCompany: r.currentCompany,
    location: r.currentLocation,
    experience: expYears(r.experienceYears),
    skills: r.skills.slice(0, 12),
    matchingSkills: r.skills.filter((s) => wanted.has(s.toLowerCase())).length,
    noticePeriod: r.noticePeriod ? NOTICE_LABEL[r.noticePeriod] : null,
    hasCv: Boolean(r.resume || r.generatedResumeUrl),
    blocksCompany: blocksCompany(r.blockedCompanies, req.company?.companyName),
    // Private, or resume search off (Settings → Privacy): not to be sent
    hiddenFromEmployers: !isDiscoverable(r),
    alreadyAdded: added.has(r.userId),
  }));
}

/** The off-platform CV library (resume watermark toolkit). */
export async function searchLibrary(args: { q?: string }) {
  const q = args.q?.trim();
  const rows = await prisma.offPlatformCandidate.findMany({
    where: q
      ? {
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { email: { contains: q, mode: 'insensitive' } },
            { headline: { contains: q, mode: 'insensitive' } },
            { tags: { has: q } },
          ],
        }
      : {},
    orderBy: { updatedAt: 'desc' },
    take: 25,
    include: {
      resumes: {
        orderBy: [{ isPrimary: 'desc' }, { createdAt: 'desc' }],
        select: { id: true, originalName: true, isPrimary: true, mimeType: true, createdAt: true },
      },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    email: r.email,
    phone: r.phone,
    headline: r.headline,
    tags: r.tags,
    source: r.source,
    resumes: r.resumes,
  }));
}

// =====================================================================
// The shortlist
// =====================================================================

export interface ProfileInput {
  candidateUserId?: string | null;
  offPlatformCandidateId?: string | null;
  offPlatformResumeId?: string | null;
  candidateName?: string | null;
  candidateHeadline?: string | null;
  candidateExperience?: string | null;
  candidateLocation?: string | null;
  candidateSkills?: string[];
  currentCompany?: string | null;
  expectedCtc?: string | null;
  noticePeriod?: string | null;
  candidateEmail?: string | null;
  candidatePhone?: string | null;
  resumeUrl?: string | null;
  notes?: string | null;
}

const pick = (typed: string | null | undefined, fallback: string | null | undefined) =>
  typed?.trim() ? typed.trim() : (fallback ?? null);

const capReached = (max: number) =>
  new AppError(
    `Already at the curation cap (${max}): remove one before adding more.`,
    409,
    'PROFILE_CAP_REACHED'
  );

/** Add a profile to the shortlist (not shown to the employer until delivered). */
export async function addMatchedProfile(actor: Actor & { requestId: string; input: ProfileInput }) {
  const req = await loadRequest(actor.requestId);
  assertStatus(req, LIVE_STATUSES, 'given more profiles');
  const settings = await getAssistedHiringSettings();
  // Early answer; the transaction below is what holds
  const count = await prisma.assistedHiringMatchedProfile.count({ where: { requestId: req.id } });
  if (count >= settings.delivery.maxProfiles) throw capReached(settings.delivery.maxProfiles);
  const input = actor.input;
  let data: Prisma.AssistedHiringMatchedProfileUncheckedCreateInput;

  if (input.candidateUserId) {
    const cand = await prisma.candidateProfile.findUnique({
      where: { userId: input.candidateUserId },
      include: {
        user: {
          select: {
            firstName: true,
            lastName: true,
            email: true,
            role: true,
            isActive: true,
            isSuspended: true,
          },
        },
      },
    });
    if (
      !cand ||
      cand.user.role !== Role.CANDIDATE ||
      !cand.user.isActive ||
      cand.user.isSuspended
    ) {
      throw new NotFoundError('That candidate is not available');
    }
    if (blocksCompany(cand.blockedCompanies, req.company?.companyName)) {
      throw new AppError(
        `${displayName(cand.user)} has asked not to be shown to ${req.company?.companyName ?? 'this company'}.`,
        409,
        'CANDIDATE_BLOCKED_COMPANY'
      );
    }
    if (!isDiscoverable(cand)) {
      throw new AppError(
        `${displayName(cand.user)} doesn't let employers find their profile (it is private, or their resume search is off), so it can't be sent to one.`,
        409,
        'CANDIDATE_HIDDEN_FROM_EMPLOYERS'
      );
    }
    const dup = await prisma.assistedHiringMatchedProfile.count({
      where: { requestId: req.id, candidateUserId: input.candidateUserId },
    });
    if (dup) {
      throw new AppError('This candidate is already on the shortlist.', 409, 'ALREADY_ADDED');
    }
    data = {
      requestId: req.id,
      candidateUserId: input.candidateUserId,
      candidateName: pick(input.candidateName, displayName(cand.user)) as string,
      candidateHeadline: pick(input.candidateHeadline, cand.headline ?? cand.currentRole),
      candidateExperience: pick(input.candidateExperience, expYears(cand.experienceYears)),
      candidateLocation: pick(input.candidateLocation, cand.currentLocation),
      candidateSkills: input.candidateSkills?.length
        ? input.candidateSkills
        : cand.skills.slice(0, 15),
      currentCompany: pick(input.currentCompany, cand.currentCompany),
      expectedCtc: pick(
        input.expectedCtc,
        ctcText(cand.expectedSalaryMin, cand.expectedSalaryMax, cand.salaryCurrency)
      ),
      noticePeriod: pick(
        input.noticePeriod,
        cand.noticePeriod ? NOTICE_LABEL[cand.noticePeriod] : null
      ),
      notes: input.notes ?? null,
    };
  } else if (input.offPlatformCandidateId) {
    const lib = await prisma.offPlatformCandidate.findUnique({
      where: { id: input.offPlatformCandidateId },
      include: {
        resumes: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'desc' }], select: { id: true } },
      },
    });
    if (!lib) throw new NotFoundError('That library candidate was not found');
    const dup = await prisma.assistedHiringMatchedProfile.count({
      where: { requestId: req.id, offPlatformCandidateId: lib.id },
    });
    if (dup) {
      throw new AppError('This candidate is already on the shortlist.', 409, 'ALREADY_ADDED');
    }
    const resumeId =
      input.offPlatformResumeId && lib.resumes.some((r) => r.id === input.offPlatformResumeId)
        ? input.offPlatformResumeId
        : (lib.resumes[0]?.id ?? null);
    data = {
      requestId: req.id,
      offPlatformCandidateId: lib.id,
      offPlatformResumeId: resumeId,
      candidateName: pick(input.candidateName, lib.name) as string,
      candidateHeadline: pick(input.candidateHeadline, lib.headline),
      candidateExperience: input.candidateExperience ?? null,
      candidateLocation: input.candidateLocation ?? null,
      candidateSkills: input.candidateSkills ?? [],
      currentCompany: input.currentCompany ?? null,
      expectedCtc: input.expectedCtc ?? null,
      noticePeriod: input.noticePeriod ?? null,
      candidateEmail: pick(input.candidateEmail, lib.email),
      candidatePhone: pick(input.candidatePhone, lib.phone),
      notes: input.notes ?? null,
    };
  } else {
    if (!input.candidateName?.trim()) throw new BadRequestError("Enter the candidate's name");
    data = {
      requestId: req.id,
      candidateName: input.candidateName.trim(),
      candidateHeadline: input.candidateHeadline ?? null,
      candidateExperience: input.candidateExperience ?? null,
      candidateLocation: input.candidateLocation ?? null,
      candidateSkills: input.candidateSkills ?? [],
      currentCompany: input.currentCompany ?? null,
      expectedCtc: input.expectedCtc ?? null,
      noticePeriod: input.noticePeriod ?? null,
      candidateEmail: input.candidateEmail ?? null,
      candidatePhone: input.candidatePhone ?? null,
      resumeUrl: input.resumeUrl ?? null,
      notes: input.notes ?? null,
    };
  }
  const created = await prisma.$transaction(async (tx) => {
    // One shortlist addition at a time per request (the row lock also waits
    // for a delivery in flight): the cap and the duplicate check hold under
    // concurrent adds, and a request closed meanwhile takes no more profiles
    const [locked] = await tx.$queryRaw<Array<{ status: AssistedHiringStatus }>>`
      SELECT "status" FROM "AssistedHiringRequest" WHERE "id" = ${req.id} FOR UPDATE`;
    if (!locked) throw new NotFoundError('Request not found');
    assertStatus(locked, LIVE_STATUSES, 'given more profiles');
    const count = await tx.assistedHiringMatchedProfile.count({ where: { requestId: req.id } });
    if (count >= settings.delivery.maxProfiles) throw capReached(settings.delivery.maxProfiles);
    const same = data.candidateUserId
      ? { candidateUserId: data.candidateUserId }
      : data.offPlatformCandidateId
        ? { offPlatformCandidateId: data.offPlatformCandidateId }
        : null;
    if (
      same &&
      (await tx.assistedHiringMatchedProfile.count({ where: { requestId: req.id, ...same } }))
    ) {
      throw new AppError('This candidate is already on the shortlist.', 409, 'ALREADY_ADDED');
    }
    const last = await tx.assistedHiringMatchedProfile.aggregate({
      where: { requestId: req.id },
      _max: { position: true },
    });
    return tx.assistedHiringMatchedProfile.create({
      data: { ...data, addedById: actor.adminUserId, position: (last._max.position ?? -1) + 1 },
    });
  });
  await recordEvent({
    requestId: req.id,
    action: 'PROFILE_ADDED',
    actor: STAFF,
    actorUserId: actor.adminUserId,
    data: {
      matchedProfileId: created.id,
      candidateName: created.candidateName,
      from: input.candidateUserId
        ? 'HIRE_ADDA'
        : input.offPlatformCandidateId
          ? 'LIBRARY'
          : 'MANUAL',
    },
    audit: { request: actor.request },
  });
  return created;
}

async function loadUndelivered(profileId: string) {
  const profile = await prisma.assistedHiringMatchedProfile.findUnique({
    where: { id: profileId },
    include: { request: { select: { id: true, status: true } } },
  });
  if (!profile) throw new NotFoundError('Matched profile not found');
  if (profile.deliveredAt) {
    throw new AppError(
      'This profile was already delivered to the employer, so it stays as sent.',
      409,
      'PROFILE_DELIVERED'
    );
  }
  assertStatus(profile.request, LIVE_STATUSES, 'changed');
  return profile;
}

/**
 * A profile that may still change: not delivered, on a request not closed.
 * Writes are conditional on it, so a delivery or a cancellation landing
 * between the check and the write can't be overtaken.
 */
const stillOpen = (profileId: string) => ({
  id: profileId,
  deliveredAt: null,
  request: { status: { in: LIVE_STATUSES } },
});

/** Why a conditional profile write didn't apply. */
async function refuseProfileChange(profileId: string): Promise<never> {
  await loadUndelivered(profileId); // throws the specific reason
  throw new AppError('This profile changed a moment ago. Reload and try again.', 409, 'CHANGED');
}

/** Edit a profile before it is delivered. */
export async function updateMatchedProfile(
  actor: Actor & { profileId: string; input: ProfileInput }
) {
  const profile = await loadUndelivered(actor.profileId);
  const i = actor.input;
  const data: Prisma.AssistedHiringMatchedProfileUpdateManyMutationInput = {};
  const fields = [
    'candidateName',
    'candidateHeadline',
    'candidateExperience',
    'candidateLocation',
    'currentCompany',
    'expectedCtc',
    'noticePeriod',
    'candidateEmail',
    'candidatePhone',
    'resumeUrl',
    'notes',
  ] as const;
  for (const f of fields) {
    if (i[f] === undefined) continue;
    if (f === 'candidateName' && !i[f]?.trim()) {
      throw new BadRequestError("Enter the candidate's name");
    }
    (data as Record<string, unknown>)[f] = i[f] === '' ? null : i[f];
  }
  if (i.candidateSkills !== undefined) data.candidateSkills = i.candidateSkills;
  const res = await prisma.assistedHiringMatchedProfile.updateMany({
    where: stillOpen(profile.id),
    data,
  });
  if (res.count === 0) await refuseProfileChange(profile.id);
  const updated = await prisma.assistedHiringMatchedProfile.findUniqueOrThrow({
    where: { id: profile.id },
  });
  await recordEvent({
    requestId: profile.requestId,
    action: 'PROFILE_UPDATED',
    actor: STAFF,
    actorUserId: actor.adminUserId,
    data: { matchedProfileId: profile.id, candidateName: updated.candidateName },
    audit: { request: actor.request },
  });
  return updated;
}

/** Put the undelivered profiles in this order. */
export async function reorderProfiles(actor: Actor & { requestId: string; ids: string[] }) {
  const req = await loadRequest(actor.requestId);
  assertStatus(req, LIVE_STATUSES, 'reordered');
  const undelivered = await prisma.assistedHiringMatchedProfile.findMany({
    where: { requestId: req.id, deliveredAt: null },
    select: { id: true },
  });
  const known = new Set(undelivered.map((p) => p.id));
  const ids = actor.ids.filter((id) => known.has(id));
  await prisma.$transaction(
    ids.map((id, index) =>
      prisma.assistedHiringMatchedProfile.updateMany({
        where: stillOpen(id),
        data: { position: index },
      })
    )
  );
  await recordEvent({
    requestId: req.id,
    action: 'PROFILES_REORDERED',
    actor: STAFF,
    actorUserId: actor.adminUserId,
    data: { order: ids },
    audit: { request: actor.request },
  });
  return getRequestDetail(req.id);
}

/** Upload (or replace) the CV of an undelivered profile. */
export async function uploadProfileCv(
  actor: Actor & { profileId: string; file: UploadedCv | undefined }
) {
  const profile = await loadUndelivered(actor.profileId);
  const stored = await storeCv(actor.file);
  let applied = false;
  try {
    const res = await prisma.assistedHiringMatchedProfile.updateMany({
      where: stillOpen(profile.id),
      data: {
        resumeKey: stored.key,
        resumeFileName: stored.fileName,
        resumeMimeType: stored.mimeType,
      },
    });
    applied = res.count === 1;
  } catch (err) {
    await discardCv(stored.key);
    throw err;
  }
  if (!applied) {
    await discardCv(stored.key);
    await refuseProfileChange(profile.id);
  }
  await discardCv(profile.resumeKey);
  await recordEvent({
    requestId: profile.requestId,
    action: 'CV_UPLOADED',
    actor: STAFF,
    actorUserId: actor.adminUserId,
    data: { matchedProfileId: profile.id, fileName: stored.fileName, size: stored.size },
    audit: { request: actor.request },
  });
  return { fileName: stored.fileName, size: stored.size };
}

/** Take a profile off the shortlist (only before it is delivered). */
export async function removeMatchedProfile(actor: Actor & { profileId: string }) {
  const profile = await loadUndelivered(actor.profileId);
  const res = await prisma.assistedHiringMatchedProfile.deleteMany({
    where: stillOpen(profile.id),
  });
  if (res.count === 0) await refuseProfileChange(profile.id);
  await discardCv(profile.resumeKey);
  await recordEvent({
    requestId: profile.requestId,
    action: 'PROFILE_REMOVED',
    actor: STAFF,
    actorUserId: actor.adminUserId,
    data: { matchedProfileId: profile.id, candidateName: profile.candidateName },
    audit: { request: actor.request },
  });
}

/** A profile's CV for the team (as uploaded, no stamp). */
export async function getStaffProfileCv(profileId: string) {
  const profile = await prisma.assistedHiringMatchedProfile.findUnique({
    where: { id: profileId },
  });
  if (!profile) throw new NotFoundError('Matched profile not found');
  return readProfileCv(profile, { watermark: false });
}

// =====================================================================
// Delivery
// =====================================================================

async function chooseForDelivery(requestId: string, profileIds?: string[]) {
  const undelivered = await prisma.assistedHiringMatchedProfile.findMany({
    where: { requestId, deliveredAt: null },
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
  });
  const chosen = profileIds?.length
    ? undelivered.filter((p) => profileIds.includes(p.id))
    : undelivered;
  if (chosen.length === 0) {
    throw new BadRequestError(
      undelivered.length === 0
        ? 'Add at least one matched profile before delivering.'
        : "Choose at least one profile that hasn't been delivered."
    );
  }
  return chosen;
}

/**
 * Refuse Hire Adda candidates who, since they were shortlisted, asked not to
 * be shown to the company, stopped letting employers find their profile
 * (private, or resume search off), or whose account stopped being active.
 */
async function assertStillDeliverable(
  profiles: Array<{ candidateUserId: string | null; candidateName: string }>,
  companyName: string | null | undefined
): Promise<void> {
  const userIds = profiles.map((p) => p.candidateUserId).filter((x): x is string => Boolean(x));
  if (userIds.length === 0) return;
  const rows = await prisma.candidateProfile.findMany({
    where: { userId: { in: userIds } },
    select: {
      userId: true,
      blockedCompanies: true,
      profileVisibility: true,
      resumeSearchable: true,
      user: { select: { isActive: true, isSuspended: true } },
    },
  });
  const byUser = new Map(rows.map((r) => [r.userId, r]));
  const blocked: string[] = [];
  const hidden: string[] = [];
  const inactive: string[] = [];
  for (const p of profiles) {
    if (!p.candidateUserId) continue;
    const row = byUser.get(p.candidateUserId);
    if (!row || !row.user.isActive || row.user.isSuspended) inactive.push(p.candidateName);
    else if (blocksCompany(row.blockedCompanies, companyName)) blocked.push(p.candidateName);
    else if (!isDiscoverable(row)) hidden.push(p.candidateName);
  }
  if (blocked.length) {
    throw new AppError(
      `${blocked.join(', ')} ${blocked.length === 1 ? 'has' : 'have'} since asked not to be shown to ${companyName ?? 'this company'}. Remove ${blocked.length === 1 ? 'that profile' : 'those profiles'} from the shortlist first.`,
      409,
      'CANDIDATE_BLOCKED_COMPANY'
    );
  }
  if (hidden.length) {
    throw new AppError(
      `${hidden.join(', ')} ${hidden.length === 1 ? 'has' : 'have'} since stopped letting employers find ${hidden.length === 1 ? 'their profile' : 'their profiles'} (private, or resume search off). Remove ${hidden.length === 1 ? 'that profile' : 'those profiles'} from the shortlist first.`,
      409,
      'CANDIDATE_HIDDEN_FROM_EMPLOYERS'
    );
  }
  if (inactive.length) {
    throw new AppError(
      `${inactive.join(', ')}'s account is no longer active. Remove ${inactive.length === 1 ? 'that profile' : 'those profiles'} from the shortlist first.`,
      409,
      'CANDIDATE_UNAVAILABLE'
    );
  }
}

/** What the employer will receive, for the delivery dialog. */
export async function previewDelivery(args: {
  requestId: string;
  profileIds?: string[];
  message?: string | null;
}) {
  const req = await loadRequest(args.requestId);
  const chosen = await chooseForDelivery(req.id, args.profileIds);
  await assertStillDeliverable(chosen, req.company?.companyName);
  const { assistedHiringDeliveryEmail } = await import('../templates/email/assisted-hiring');
  const tmpl = assistedHiringDeliveryEmail({
    recipientName: 'there',
    roleTitle: req.roleTitle,
    profiles: chosen,
    customMessage: args.message ?? undefined,
    reference: refOf(req),
    batch: req.deliveryCount + 1,
    requestUrl: requestUrl(req.id),
  });
  return { subject: tmpl.subject, html: tmpl.html, count: chosen.length };
}

/**
 * Send profiles to the employer: the chosen undelivered ones (all, when none
 * are named). Marked delivered in one transaction, so a second click or a
 * second admin can't send them twice; then one credit per CV, the email,
 * WhatsApp and the in-app note.
 */
export async function deliverMatches(
  actor: Actor & { requestId: string; profileIds?: string[]; customMessage?: string | null }
) {
  const req = await loadRequest(actor.requestId);
  assertStatus(req, [S.IN_PROGRESS, S.DELIVERED], 'delivered (start sourcing first)');
  const chosen = await chooseForDelivery(req.id, actor.profileIds);
  await assertStillDeliverable(chosen, req.company?.companyName);
  const ids = chosen.map((p) => p.id);
  const batch = req.deliveryCount + 1;
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const res = await tx.assistedHiringRequest.updateMany({
      where: {
        id: req.id,
        status: { in: [S.IN_PROGRESS, S.DELIVERED] },
        deliveryCount: req.deliveryCount,
      },
      data: { status: S.DELIVERED, deliveredAt: now, deliveryCount: batch },
    });
    if (res.count === 0) {
      throw new AppError(
        'This request changed a moment ago. Reload it and try again.',
        409,
        'CHANGED'
      );
    }
    const marked = await tx.assistedHiringMatchedProfile.updateMany({
      where: { id: { in: ids }, requestId: req.id, deliveredAt: null },
      data: { deliveredAt: now, deliveryBatch: batch },
    });
    if (marked.count !== ids.length) {
      throw new AppError(
        'Some of these profiles changed a moment ago. Reload and try again.',
        409,
        'CHANGED'
      );
    }
  });
  await ensureAssigned(req.id, actor);
  const credits = await consumeForDelivery(req, chosen);
  await recordEvent({
    requestId: req.id,
    action: 'DELIVERED',
    actor: STAFF,
    actorUserId: actor.adminUserId,
    visible: true,
    body: actor.customMessage ?? null,
    data: {
      batch,
      count: chosen.length,
      profileIds: ids,
      candidates: chosen.map((p) => p.candidateName),
    },
    audit: { request: actor.request, details: { creditsUsed: credits } },
  });
  const fresh = await loadRequest(req.id);
  const specialist = fresh.assignedAdminId ? await adminName(fresh.assignedAdminId) : null;
  const { assistedHiringDeliveryEmail } = await import('../templates/email/assisted-hiring');
  const reference = refOf(fresh);
  await tellEmployerTeam(fresh, {
    title:
      batch > 1
        ? `${chosen.length} more matched candidate${chosen.length === 1 ? '' : 's'}`
        : `${chosen.length} matched candidate${chosen.length === 1 ? '' : 's'} for you`,
    message: `${reference}: review the shortlist for ${roleLabel(fresh.roleTitle)} and download the CVs.`,
    type: 'SUCCESS',
    email: (p) =>
      assistedHiringDeliveryEmail({
        recipientName: p.firstName ?? 'there',
        roleTitle: fresh.roleTitle,
        profiles: chosen,
        customMessage: actor.customMessage ?? undefined,
        reference,
        batch,
        requestUrl: requestUrl(fresh.id),
      }),
    replyTo: specialist?.email ?? null,
    whatsapp: async () => {
      const { assistedHiringDeliveredWhatsapp } = await import('../templates/whatsapp');
      return assistedHiringDeliveredWhatsapp(
        String(chosen.length),
        roleLabel(fresh.roleTitle).replace(/[\r\n\t]+/g, ' '),
        requestUrl(fresh.id)
      );
    },
    method: 'deliverAssistedHiring',
    push: true,
  });
  // The company's webhooks (services/webhooks): the profiles delivered
  void import('./webhooks/emit')
    .then(({ emitAssistedHiringDelivered }) =>
      emitAssistedHiringDelivered({
        companyId: fresh.companyId ?? null,
        employerUserId: fresh.employerId,
        request: { id: fresh.id, reference, roleTitle: fresh.roleTitle ?? null, batch },
        requestUrl: requestUrl(fresh.id),
        profiles: chosen,
      })
    )
    .catch(() => {});
  return getRequestDetail(req.id);
}

// =====================================================================
// Closing, cancelling, more time
// =====================================================================

/** Close a delivered request as fulfilled; the employer is asked to rate it. */
export async function markCompleted(actor: Actor & { requestId: string; note?: string | null }) {
  const req = await loadRequest(actor.requestId);
  if (!(req.status === S.DELIVERED || (req.status === S.IN_PROGRESS && req.deliveryCount > 0))) {
    assertStatus(req, [S.DELIVERED], 'completed (deliver profiles first)');
  }
  await transition(
    req.id,
    [S.DELIVERED, S.IN_PROGRESS],
    { status: S.COMPLETED, completedAt: new Date(), completedById: actor.adminUserId },
    'completed',
    { deliveryCount: { gt: 0 } }
  );
  await recordEvent({
    requestId: req.id,
    action: 'COMPLETED',
    actor: STAFF,
    actorUserId: actor.adminUserId,
    visible: true,
    audit: { request: actor.request, details: actor.note ? { note: actor.note } : undefined },
  });
  if (actor.note) {
    await recordEvent({
      requestId: req.id,
      action: 'NOTE',
      actor: STAFF,
      actorUserId: actor.adminUserId,
      body: actor.note,
      audit: { request: actor.request, details: { with: 'COMPLETED' } },
    });
  }
  const { assistedHiringCompletedEmail } = await import('../templates/email/assisted-hiring');
  await tellEmployerTeam(req, {
    title: 'Your Assisted Hiring request is complete',
    message: `${refOf(req)}: how did we do? Rate the service on the request page.`,
    type: 'SUCCESS',
    email: (p) =>
      assistedHiringCompletedEmail({
        name: p.firstName ?? 'there',
        reference: refOf(req),
        roleTitle: req.roleTitle,
        requestUrl: requestUrl(req.id),
      }),
    push: true,
  });
  return getRequestDetail(req.id);
}

/** Cancel a request that isn't closed, with the reason the employer sees. */
export async function cancelRequest(actor: Actor & { requestId: string; reason: string }) {
  const req = await loadRequest(actor.requestId);
  await transition(
    req.id,
    LIVE_STATUSES,
    {
      status: S.CANCELLED,
      cancelledAt: new Date(),
      cancelledById: actor.adminUserId,
      cancelReason: actor.reason,
    },
    'cancelled'
  );
  await recordEvent({
    requestId: req.id,
    action: 'CANCELLED',
    actor: STAFF,
    actorUserId: actor.adminUserId,
    visible: true,
    body: actor.reason,
    audit: { request: actor.request, details: { reason: actor.reason } },
  });
  const { assistedHiringCancelledEmail } = await import('../templates/email/assisted-hiring');
  await tellEmployerTeam(req, {
    title: 'Assisted Hiring request cancelled',
    message: `${refOf(req)}: ${actor.reason}`,
    type: 'WARNING',
    email: (p) =>
      assistedHiringCancelledEmail({
        name: p.firstName ?? 'there',
        reference: refOf(req),
        roleTitle: req.roleTitle,
        reason: actor.reason,
        requestUrl: requestUrl(req.id),
      }),
  });
  return getRequestDetail(req.id);
}

/** More days on the validity (from its end, or from now if it passed). */
export async function extendValidity(
  actor: Actor & { requestId: string; days: number; reason: string }
) {
  const req = await loadRequest(actor.requestId);
  assertStatus(req, LIVE_STATUSES, 'extended');
  const settings = await getAssistedHiringSettings();
  if (actor.days > settings.extension.maxDays) {
    throw new BadRequestError(`Extend by at most ${settings.extension.maxDays} days at a time.`);
  }
  const from = req.expiresAt;
  const base = Math.max(Date.now(), from?.getTime() ?? 0);
  const to = new Date(base + actor.days * 86_400_000);
  await transition(
    req.id,
    LIVE_STATUSES,
    { expiresAt: to, dueSoonAlertAt: null, overdueAlertAt: null },
    'extended'
  );
  await recordEvent({
    requestId: req.id,
    action: 'EXTENDED',
    actor: STAFF,
    actorUserId: actor.adminUserId,
    visible: true,
    body: actor.reason,
    data: { from: from?.toISOString() ?? null, to: to.toISOString(), days: actor.days },
    audit: { request: actor.request },
  });
  const { assistedHiringExtendedEmail } = await import('../templates/email/assisted-hiring');
  await tellEmployerTeam(req, {
    title: 'More time on your Assisted Hiring request',
    message: `${refOf(req)} now runs until ${to.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}.`,
    email: (p) =>
      assistedHiringExtendedEmail({
        name: p.firstName ?? 'there',
        reference: refOf(req),
        roleTitle: req.roleTitle,
        expiresAt: to,
        reason: actor.reason,
        requestUrl: requestUrl(req.id),
      }),
  });
  return getRequestDetail(req.id);
}

// =====================================================================
// Notes, messages, the job post
// =====================================================================

/** An internal note (the employer never sees it). */
export async function addNote(actor: Actor & { requestId: string; body: string }) {
  const req = await loadRequest(actor.requestId);
  await recordEvent({
    requestId: req.id,
    action: 'NOTE',
    actor: STAFF,
    actorUserId: actor.adminUserId,
    body: actor.body,
    audit: { request: actor.request, details: { length: actor.body.length } },
  });
  return getRequestDetail(req.id);
}

/** A message to the employer's team (email, Reply-To the admin, and in-app). */
export async function postStaffMessage(actor: Actor & { requestId: string; body: string }) {
  const req = await loadRequest(actor.requestId);
  if (req.status === S.CANCELLED) {
    throw new AppError('This request is cancelled.', 409, 'INVALID_STATE');
  }
  await recordEvent({
    requestId: req.id,
    action: 'MESSAGE',
    actor: STAFF,
    actorUserId: actor.adminUserId,
    visible: true,
    body: actor.body,
    audit: { request: actor.request, details: { length: actor.body.length } },
  });
  const me = await adminName(actor.adminUserId);
  const { assistedHiringMessageEmail } = await import('../templates/email/assisted-hiring');
  await tellEmployerTeam(req, {
    title: `${me.name} sent you a message`,
    message: `${refOf(req)}: ${actor.body.length > 140 ? `${actor.body.slice(0, 139)}…` : actor.body}`,
    email: (p) =>
      assistedHiringMessageEmail({
        name: p.firstName ?? 'there',
        reference: refOf(req),
        roleTitle: req.roleTitle,
        fromName: me.name,
        message: actor.body,
        requestUrl: requestUrl(req.id),
      }),
    replyTo: me.email,
    push: true,
  });
  return getRequestDetail(req.id);
}

/** The company's jobs, newest first, for linking one to the request. */
export async function listCompanyJobs(requestId: string) {
  const req = await loadRequest(requestId);
  if (!req.companyId) return [];
  const jobs = await prisma.jobPost.findMany({
    where: { companyId: req.companyId },
    orderBy: { createdAt: 'desc' },
    take: 50,
    select: {
      id: true,
      title: true,
      status: true,
      createdAt: true,
      _count: { select: { applications: true } },
    },
  });
  return jobs.map((j) => ({
    id: j.id,
    title: j.title,
    status: j.status,
    createdAt: j.createdAt,
    applications: j._count.applications,
    linked: j.id === req.jobPostId,
  }));
}

/** Link the job post the team set up (or one the company posted), or unlink it. */
export async function linkJobPost(actor: Actor & { requestId: string; jobPostId: string | null }) {
  const req = await loadRequest(actor.requestId);
  if (req.status === S.CANCELLED) {
    throw new AppError('This request is cancelled.', 409, 'INVALID_STATE');
  }
  if (!actor.jobPostId) {
    if (!req.jobPostId) return getRequestDetail(req.id);
    await prisma.assistedHiringRequest.update({ where: { id: req.id }, data: { jobPostId: null } });
    await recordEvent({
      requestId: req.id,
      action: 'JOB_UNLINKED',
      actor: STAFF,
      actorUserId: actor.adminUserId,
      audit: { request: actor.request },
    });
    return getRequestDetail(req.id);
  }
  const job = await prisma.jobPost.findUnique({
    where: { id: actor.jobPostId },
    select: { id: true, title: true, companyId: true },
  });
  if (!job) throw new NotFoundError('Job post not found');
  if (!req.companyId || job.companyId !== req.companyId) {
    throw new BadRequestError(
      "That job belongs to another company. Link one of this company's jobs."
    );
  }
  if (req.jobPostId === job.id) return getRequestDetail(req.id);
  await prisma.assistedHiringRequest.update({ where: { id: req.id }, data: { jobPostId: job.id } });
  await recordEvent({
    requestId: req.id,
    action: 'JOB_LINKED',
    actor: STAFF,
    actorUserId: actor.adminUserId,
    visible: true,
    data: { jobPostId: job.id, title: job.title },
    audit: { request: actor.request },
  });
  const { assistedHiringJobPostedEmail } = await import('../templates/email/assisted-hiring');
  await tellEmployerTeam(req, {
    title: "We've set up your job post",
    message: `${job.title} is linked to ${refOf(req)}. Applications arrive in your dashboard.`,
    email: (p) =>
      assistedHiringJobPostedEmail({
        name: p.firstName ?? 'there',
        reference: refOf(req),
        roleTitle: req.roleTitle,
        jobTitle: job.title,
        jobUrl: appUrl(`/employer/jobs/${job.id}`),
        requestUrl: requestUrl(req.id),
      }),
  });
  return getRequestDetail(req.id);
}

// =====================================================================
// Settings
// =====================================================================

export async function getSettings() {
  return getAssistedHiringSettings({ fresh: true });
}

export async function saveSettings(actor: Actor & { patch: Record<string, unknown> }) {
  let next;
  try {
    next = await updateAssistedHiringSettings(actor.patch, actor.adminUserId);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError) throw err;
    throw new BadRequestError('Some settings are out of range. Check the values and try again.');
  }
  try {
    const { AuditService } = await import('./audit.service');
    await AuditService.log({
      action: 'ASSISTED_HIRING_SETTINGS_UPDATED',
      entity: 'SystemConfig',
      entityId: 'assisted_hiring.settings',
      performedBy: actor.adminUserId,
      details: { patch: actor.patch },
      ipAddress: actor.request?.ip ?? undefined,
      userAgent: actor.request?.userAgent ?? undefined,
    });
  } catch {
    /* the save stands */
  }
  return next;
}
