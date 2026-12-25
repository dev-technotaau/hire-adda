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
  type AssistedHiringSettings,
} from './assisted-hiring-settings.service';
import {
  LIVE_STATUSES,
  OPEN_STATUSES,
  PLACEHOLDER_REQUIREMENT,
  PLACEHOLDER_ROLE,
  allRolesFulfilled,
  allocateReference,
  announceNewRequest,
  assertStatus,
  briefChanges,
  consumeForDelivery,
  isExpired,
  loadRoles,
  recordEvent,
  roleLabel,
  roleView,
  slaFlags,
  syncRequestFromRoles,
  transition,
  type RequestMeta,
  type RequirementInput,
} from './assisted-hiring.service';
import {
  MAX_ROLES,
  SCREENING_STEPS,
  bandSalary,
  ensureRoles,
  isLegacyRequest,
  levelForBand,
  profileRule,
  qualificationOf,
  readRequirements,
  requestRoleTitle,
  roleBriefFilled,
  roleCapFor,
  roleChanges,
  roleProgress,
  screeningLabels,
  suggestedProfiles,
  type RoleBriefInput,
  type RoleTermsInput,
} from './assisted-hiring-roles';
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
        // Any of its roles (27 Nov 2026)
        { roles: { some: { title: { contains: q, mode: 'insensitive' } } } },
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
        roles: {
          orderBy: { position: 'asc' },
          select: { title: true, vacancies: true, profilesCommitted: true },
        },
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
      // Its roles, vacancies and candidates promised (one role before roles)
      rolesCount: Math.max(1, r.roles.length),
      vacancies: r.roles.length ? r.roles.reduce((n, x) => n + x.vacancies, 0) : 1,
      profilesCommitted: r.roles.length ? r.roles.reduce((n, x) => n + x.profilesCommitted, 0) : 5,
      roleTitles: r.roles
        .map((x) => x.title)
        .filter((t) => t !== PLACEHOLDER_ROLE)
        .slice(0, 5),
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

/** A request's quote, as far as whoever works the request needs it */
const QUOTE_SAID_SELECT = {
  createdAt: true,
  contactPerson: true,
  designation: true,
  email: true,
  phone: true,
  employeeRange: true,
  additionalNotes: true,
  requirements: true,
} as const;

/**
 * What the company told us on its quote besides the roles, whose briefs start
 * from it (30 Nov 2026): when it needs people, its note, who asked and what
 * the company is. Specialists work the request without access to quotes, so
 * they never saw these. The service budget and the offer stay on the quote.
 */
function saidOnQuote(
  quote: Prisma.QuoteRequestGetPayload<{ select: typeof QUOTE_SAID_SELECT }> | null
) {
  if (!quote) return null;
  const requirements = readRequirements(quote.requirements);
  return {
    sentAt: quote.createdAt,
    hiringTimeline: requirements?.hiringTimeline ?? null,
    note: quote.additionalNotes,
    contact: {
      name: quote.contactPerson,
      designation: quote.designation,
      email: quote.email,
      phone: quote.phone,
    },
    company: {
      size: quote.employeeRange,
      industry: requirements?.industry ?? null,
      city: requirements?.companyCity ?? null,
      website: requirements?.companyWebsite ?? null,
    },
  };
}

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
      quoteRequest: { select: QUOTE_SAID_SELECT },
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

  // Its roles (27 Nov 2026), each with what was sold, its brief and progress
  const loaded = await loadRoles(row.id);
  const legacy = isLegacyRequest(row);
  const roles = loaded.map((r) => roleView(r, { legacy, settings }));
  const firstRoleId = roles[0]?.id ?? null;

  const profiles = await Promise.all(
    row.matchedProfiles.map(async (p) => ({
      id: p.id,
      roleId: p.roleId ?? firstRoleId,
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
      qualification: p.qualification,
      currentCompany: p.currentCompany,
      currentCtc: p.currentCtc,
      expectedCtc: p.expectedCtc,
      noticePeriod: p.noticePeriod,
      candidateEmail: p.candidateEmail,
      candidatePhone: p.candidatePhone,
      notes: p.notes,
      screeningSteps: p.screeningSteps,
      resumeUrl: p.resumeUrl,
      resumeFileName: p.resumeFileName,
      cvSource: await cvSourceOf(p).catch(() => null),
      // What a candidate from outside Hire Adda still needs before delivery
      missing: p.deliveredAt ? [] : await missingForDelivery(p),
      deliveredAt: p.deliveredAt,
      deliveryBatch: p.deliveryBatch,
      employerStatus: p.employerStatus,
      employerNote: p.employerNote,
      employerStatusAt: p.employerStatusAt,
      createdAt: p.createdAt,
    }))
  );

  const delivered = profiles.filter((p) => p.deliveredAt).length;
  const roomOnSomeRole = roles.some(
    (r) => r.progress.delivered + r.progress.waiting < r.progress.cap
  );
  return {
    id: row.id,
    reference: row.reference,
    status: row.status,
    source: row.source,
    sourceNote: row.sourceNote,
    // The quote and offer it was bought on (27 Nov 2026)
    quoteRequestId: row.quoteRequestId,
    offerId: row.offerId,
    fromQuote: saidOnQuote(row.quoteRequest),
    legacy,
    roles,
    totals: {
      roles: roles.length,
      vacancies: roles.reduce((n, r) => n + r.vacancies, 0),
      profilesCommitted: roles.reduce((n, r) => n + r.profilesCommitted, 0),
      fulfilled: allRolesFulfilled(loaded),
    },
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
      // A request from before roles: its one role's most; else each role's cap
      maxProfiles: roles.reduce((n, r) => n + r.progress.cap, 0),
      maxExtensionDays: settings.extension.maxDays,
      maxProfilesPerRole: settings.delivery.maxProfilesPerRole,
      // The candidates suggested for a new role, by its level (30 Nov 2026);
      // the two before it are for pages from before
      profileRule: profileRule(settings.delivery),
      profilesPerVacancy: settings.delivery.profilesPerVacancy,
      minProfilesPerRole: settings.delivery.minProfilesPerRole,
    },
    state: {
      canClaim: LIVE_STATUSES.includes(row.status) && !row.assignedAdminId,
      canSchedule: OPEN_STATUSES.includes(row.status),
      canRecordOutcome: OPEN_STATUSES.includes(row.status) && Boolean(row.callScheduledAt),
      canStart: row.status === S.PENDING || row.status === S.CALL_SCHEDULED,
      canAddProfiles: LIVE_STATUSES.includes(row.status) && roomOnSomeRole,
      canDeliver:
        (row.status === S.IN_PROGRESS || row.status === S.DELIVERED) &&
        profiles.length - delivered > 0,
      canComplete:
        row.status === S.DELIVERED || (row.status === S.IN_PROGRESS && row.deliveryCount > 0),
      canCancel: LIVE_STATUSES.includes(row.status),
      canExtend: LIVE_STATUSES.includes(row.status),
      canEditBrief: LIVE_STATUSES.includes(row.status),
      canEditRoles: LIVE_STATUSES.includes(row.status),
      canMessage: row.status !== S.CANCELLED,
    },
  };
}

/**
 * What a shortlisted candidate still needs before they can be delivered
 * (27 Nov 2026). A Hire Adda candidate's details come from their profile;
 * one from outside it (the CV library, or typed in) needs its CV file and
 * the details an employer reads: their current role, experience, location,
 * skills, qualification, and an email or phone to reach them.
 */
async function missingForDelivery(p: {
  candidateUserId: string | null;
  candidateName: string;
  candidateHeadline: string | null;
  candidateExperience: string | null;
  candidateLocation: string | null;
  candidateSkills: string[];
  qualification: string | null;
  candidateEmail: string | null;
  candidatePhone: string | null;
  resumeKey: string | null;
  resumeFileName: string | null;
  resumeMimeType: string | null;
  offPlatformResumeId: string | null;
  resumeUrl: string | null;
  id: string;
}): Promise<string[]> {
  if (p.candidateUserId) return [];
  const missing: string[] = [];
  const source = await cvSourceOf(p).catch(() => null);
  if (source !== 'UPLOAD' && source !== 'LIBRARY') missing.push('CV file');
  if (!p.candidateHeadline?.trim()) missing.push('current role');
  if (!p.candidateExperience?.trim()) missing.push('experience');
  if (!p.candidateLocation?.trim()) missing.push('location');
  if (!p.candidateSkills?.length) missing.push('skills');
  if (!p.qualification?.trim()) missing.push('qualification');
  if (!p.candidateEmail?.trim() && !p.candidatePhone?.trim()) missing.push('email or phone');
  return missing;
}

// =====================================================================
// Opening a request by hand
// =====================================================================

/** A role the team opens a request with, or adds to one */
export type NewRoleInput = RoleBriefInput & RoleTermsInput & { title: string; vacancies: number };

/**
 * The rows for new roles: each with the candidates it promises (the settings'
 * suggestion for its level and vacancies when left out, at most the settings'
 * most). A role opened without a salary starts from its band's (30 Nov 2026),
 * as one bought on an offer does.
 */
function newRoleRows(
  requestId: string,
  roles: NewRoleInput[],
  delivery: AssistedHiringSettings['delivery'],
  startAt = 0
): Prisma.AssistedHiringRoleCreateManyInput[] {
  return roles.map((r, i) => {
    const profilesCommitted = r.profilesCommitted ?? suggestedProfiles(r, delivery);
    if (profilesCommitted > delivery.maxProfilesPerRole) {
      throw new BadRequestError(
        `${r.title}: a role can promise at most ${delivery.maxProfilesPerRole} candidates (Settings → Assisted Hiring).`
      );
    }
    const text = (v: string | null | undefined) => v?.trim() || null;
    // The "Add a role" form always sends both ends (null when empty): only
    // "Open a request", which has no salary fields, leaves them to the band
    const salary =
      r.ctcMin === undefined && r.ctcMax === undefined
        ? bandSalary(r.ctcBand)
        : { ctcMin: r.ctcMin ?? null, ctcMax: r.ctcMax ?? null };
    return {
      requestId,
      position: startAt + i,
      title: r.title.trim(),
      vacancies: r.vacancies,
      level: r.level ?? levelForBand(r.ctcBand) ?? null,
      ctcBand: r.ctcBand ?? null,
      profilesCommitted,
      requirementText: text(r.requirementText),
      mustHaveSkills: r.mustHaveSkills ?? [],
      niceToHaveSkills: r.niceToHaveSkills ?? [],
      education: text(r.education),
      experienceMin: r.experienceMin ?? null,
      experienceMax: r.experienceMax ?? null,
      locations: r.locations ?? [],
      workMode: r.workMode ?? null,
      employmentType: r.employmentType ?? null,
      noticePeriod: text(r.noticePeriod),
      ...salary,
      joinBy: r.joinBy ?? null,
      notes: text(r.notes),
      briefSubmittedAt: roleBriefFilled({
        title: r.title,
        requirementText: text(r.requirementText),
      })
        ? new Date()
        : null,
    };
  });
}

/** The team opens a request for a company (complimentary, enterprise, a replacement). */
export async function createManualRequest(
  actor: Actor & {
    companyId: string;
    reason: string;
    roleTitle?: string | null;
    requirementText?: string | null;
    /** The roles (27 Nov 2026); without them, one from the title and text */
    roles?: NewRoleInput[];
    /** Left out: the settings' default */
    validityDays?: number;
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
  const settings = await getAssistedHiringSettings();
  const validityDays = actor.validityDays ?? settings.defaults.validityDays;
  // Its roles; without any, one made from the title and text (as before roles)
  const roles: NewRoleInput[] = actor.roles?.length
    ? actor.roles
    : [
        {
          title: actor.roleTitle?.trim() || PLACEHOLDER_ROLE,
          vacancies: 1,
          requirementText: actor.requirementText ?? null,
        },
      ];
  const created = await prisma.$transaction(async (tx) => {
    const reference = await allocateReference(tx);
    const role = actor.roleTitle?.trim() || PLACEHOLDER_ROLE;
    const text = actor.requirementText?.trim() || PLACEHOLDER_REQUIREMENT;
    const row = await tx.assistedHiringRequest.create({
      data: {
        reference,
        employerId: owner.id,
        companyId: company.id,
        source: AssistedHiringSource.MANUAL,
        sourceNote: actor.reason,
        createdById: actor.adminUserId,
        roleTitle: role,
        requirementText: text,
        contactEmail: owner.email,
        contactPhone: owner.mobileNumber ?? null,
        startedAt: now,
        expiresAt: new Date(now.getTime() + validityDays * 86_400_000),
        status: S.PENDING,
        ...(actor.assignToMe ? { assignedAdminId: actor.adminUserId, claimedAt: now } : {}),
      },
      select: { id: true, reference: true },
    });
    await tx.assistedHiringRole.createMany({
      data: newRoleRows(row.id, roles, settings.delivery),
    });
    // The request's title, text and "brief in" follow its roles
    await syncRequestFromRoles(tx, row.id);
    return row;
  });
  await recordEvent({
    requestId: created.id,
    action: 'CREATED',
    actor: STAFF,
    actorUserId: actor.adminUserId,
    visible: true,
    body: null,
    data: {
      validityDays,
      companyId: company.id,
      roles: roles.length,
      vacancies: roles.reduce((n, r) => n + r.vacancies, 0),
    },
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

/**
 * The team writes the request's brief (from the call) or corrects it, as
 * pages before roles sent it: the contact phone and budget are the
 * request's; the role fields go to its one role (a request with several
 * roles takes them per role, `updateRole`).
 */
export async function updateBriefAsStaff(
  actor: Actor & { requestId: string; input: RequirementInput }
) {
  const req = await loadRequest(actor.requestId);
  assertStatus(req, LIVE_STATUSES, 'edited');
  const { contactPhone, budgetRange, ...brief } = actor.input;
  const own = briefChanges(req, { contactPhone, budgetRange });
  if (own.changed.length) {
    await transition(req.id, LIVE_STATUSES, own.data, 'edited');
    await recordEvent({
      requestId: req.id,
      action: 'BRIEF_UPDATED',
      actor: STAFF,
      actorUserId: actor.adminUserId,
      visible: true,
      data: { fields: own.changed },
      audit: { request: actor.request },
    });
  }
  if (Object.values(brief).every((v) => v === undefined)) return getRequestDetail(req.id);
  const loaded = await loadRoles(req.id);
  if (loaded.length !== 1) {
    throw new AppError(
      'This request hires for several roles: edit each role instead.',
      409,
      'BRIEF_PER_ROLE'
    );
  }
  return updateRole({
    ...actor,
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

// =====================================================================
// Roles (27 Nov 2026)
// =====================================================================

async function loadRole(requestId: string, roleId: string) {
  await ensureRoles(requestId);
  const role = await prisma.assistedHiringRole.findFirst({ where: { id: roleId, requestId } });
  if (!role) throw new NotFoundError('Role not found');
  return role;
}

/** Lock the request for a change to its roles, checking it is still live */
async function lockLive(tx: Prisma.TransactionClient, requestId: string, verb: string) {
  const [locked] = await tx.$queryRaw<Array<{ status: AssistedHiringStatus }>>`
    SELECT "status" FROM "AssistedHiringRequest" WHERE "id" = ${requestId} FOR UPDATE`;
  if (!locked) throw new NotFoundError('Request not found');
  assertStatus(locked, LIVE_STATUSES, verb);
}

/**
 * The team adds a role to a live request (a manual request, or what the
 * call agreed), with the candidates it promises.
 */
export async function addRole(actor: Actor & { requestId: string; input: NewRoleInput }) {
  const req = await loadRequest(actor.requestId);
  assertStatus(req, LIVE_STATUSES, 'given another role');
  await ensureRoles(req.id);
  const settings = await getAssistedHiringSettings();
  const created = await prisma.$transaction(async (tx) => {
    await lockLive(tx, req.id, 'given another role');
    const count = await tx.assistedHiringRole.count({ where: { requestId: req.id } });
    if (count >= MAX_ROLES) {
      throw new AppError(`A request holds at most ${MAX_ROLES} roles.`, 409, 'ROLE_CAP_REACHED');
    }
    const last = await tx.assistedHiringRole.aggregate({
      where: { requestId: req.id },
      _max: { position: true },
    });
    const [data] = newRoleRows(
      req.id,
      [actor.input],
      settings.delivery,
      (last._max.position ?? -1) + 1
    );
    const role = await tx.assistedHiringRole.create({ data, select: { id: true, title: true } });
    await syncRequestFromRoles(tx, req.id);
    return role;
  });
  await recordEvent({
    requestId: req.id,
    action: 'ROLE_ADDED',
    actor: STAFF,
    actorUserId: actor.adminUserId,
    visible: true,
    data: { roleId: created.id, role: created.title, vacancies: actor.input.vacancies },
    audit: { request: actor.request },
  });
  // A delivered request is being sourced again: the new role has nothing yet
  await settleDeliveryStatus(req.id);
  return getRequestDetail(req.id);
}

/**
 * The team edits a role: its brief, and what was sold (vacancies, level,
 * band, the candidates promised, which never drops below what it already
 * holds delivered). A role with delivered candidates keeps its brief as the
 * employer saw it unless the team changes it here.
 */
export async function updateRole(
  actor: Actor & { requestId: string; roleId: string; input: RoleBriefInput & RoleTermsInput }
) {
  const req = await loadRequest(actor.requestId);
  assertStatus(req, LIVE_STATUSES, 'edited');
  const role = await loadRole(req.id, actor.roleId);
  const settings = await getAssistedHiringSettings();
  const { data, changed } = roleChanges(role as unknown as Record<string, unknown>, actor.input, {
    terms: true,
  });
  if (changed.length === 0) return getRequestDetail(req.id);
  const committed = data.profilesCommitted as number | undefined;
  if (committed !== undefined && committed > settings.delivery.maxProfilesPerRole) {
    throw new BadRequestError(
      `A role can promise at most ${settings.delivery.maxProfilesPerRole} candidates (Settings → Assisted Hiring).`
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
  await prisma.$transaction(async (tx) => {
    await lockLive(tx, req.id, 'edited');
    if (committed !== undefined) {
      const delivered = await tx.assistedHiringMatchedProfile.count({
        where: { roleId: role.id, deliveredAt: { not: null } },
      });
      if (committed < delivered) {
        throw new BadRequestError(
          `${next.title} already has ${delivered} candidates delivered: it can't promise fewer.`
        );
      }
    }
    await tx.assistedHiringRole.update({
      where: { id: role.id },
      data: { ...data, ...(firstTime ? { briefSubmittedAt: new Date() } : {}) },
    });
    await syncRequestFromRoles(tx, req.id);
  });
  await recordEvent({
    requestId: req.id,
    action: 'ROLE_UPDATED',
    actor: STAFF,
    actorUserId: actor.adminUserId,
    visible: true,
    data: { roleId: role.id, role: next.title, fields: changed },
    audit: { request: actor.request },
  });
  // Promising more may reopen a delivered request; fewer may complete one
  if (committed !== undefined) await settleDeliveryStatus(req.id);
  return getRequestDetail(req.id);
}

/** The team removes a role that holds no candidates (a request keeps at least one) */
export async function removeRole(actor: Actor & { requestId: string; roleId: string }) {
  const req = await loadRequest(actor.requestId);
  assertStatus(req, LIVE_STATUSES, 'edited');
  const role = await loadRole(req.id, actor.roleId);
  await prisma.$transaction(async (tx) => {
    await lockLive(tx, req.id, 'edited');
    const [roles, held] = await Promise.all([
      tx.assistedHiringRole.count({ where: { requestId: req.id } }),
      tx.assistedHiringMatchedProfile.count({ where: { roleId: role.id } }),
    ]);
    if (roles <= 1) {
      throw new AppError('A request keeps at least one role.', 409, 'LAST_ROLE');
    }
    if (held > 0) {
      throw new AppError(
        `${role.title} holds ${held} candidate${held === 1 ? '' : 's'}: move or remove them first.`,
        409,
        'ROLE_HAS_PROFILES'
      );
    }
    await tx.assistedHiringRole.delete({ where: { id: role.id } });
    await syncRequestFromRoles(tx, req.id);
  });
  await recordEvent({
    requestId: req.id,
    action: 'ROLE_REMOVED',
    actor: STAFF,
    actorUserId: actor.adminUserId,
    visible: true,
    data: { roleId: role.id, role: role.title },
    audit: { request: actor.request },
  });
  await settleDeliveryStatus(req.id);
  return getRequestDetail(req.id);
}

/**
 * After the roles change: a delivered request whose roles are no longer all
 * fulfilled goes back to being sourced, and one being sourced whose roles
 * now all are (with something delivered) reads as delivered.
 */
async function settleDeliveryStatus(requestId: string): Promise<void> {
  const req = await prisma.assistedHiringRequest.findUnique({
    where: { id: requestId },
    select: { status: true, deliveryCount: true },
  });
  if (!req || req.deliveryCount === 0) return;
  const fulfilled = allRolesFulfilled(await loadRoles(requestId));
  if (req.status === S.DELIVERED && !fulfilled) {
    await prisma.assistedHiringRequest.updateMany({
      where: { id: requestId, status: S.DELIVERED },
      data: { status: S.IN_PROGRESS },
    });
  } else if (req.status === S.IN_PROGRESS && fulfilled) {
    await prisma.assistedHiringRequest.updateMany({
      where: { id: requestId, status: S.IN_PROGRESS },
      data: { status: S.DELIVERED },
    });
  }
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
export async function searchCandidates(args: {
  requestId: string;
  q?: string;
  suggest?: boolean;
  /** Suggest for this role (27 Nov 2026): its skills and title */
  roleId?: string;
}) {
  const loaded = await loadRequest(args.requestId);
  const role = args.roleId ? await loadRole(loaded.id, args.roleId) : null;
  // A role's skills and title stand in for the request's own
  const req = role
    ? {
        ...loaded,
        roleTitle: role.title,
        preferredSkills: [...new Set([...role.mustHaveSkills, ...role.niceToHaveSkills])],
      }
    : loaded;
  const q = args.q?.trim();
  const and: Prisma.CandidateProfileWhereInput[] = [
    {
      user: {
        role: Role.CANDIDATE,
        isActive: true,
        isSuspended: false,
        deletionRequestedAt: null,
      },
    },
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
  const shortlisted = await prisma.assistedHiringMatchedProfile.findMany({
    where: { requestId: req.id, candidateUserId: { not: null } },
    select: { candidateUserId: true, roleId: true },
  });
  const added = new Set(shortlisted.map((p) => p.candidateUserId));
  const addedFor = new Map(shortlisted.map((p) => [p.candidateUserId, p.roleId]));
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
    /** The role they are on the shortlist for */
    addedForRoleId: addedFor.get(r.userId) ?? null,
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
  /** The role it is put forward for (27 Nov 2026) */
  roleId?: string | null;
  qualification?: string | null;
  currentCtc?: string | null;
  /** What the team did with the candidate (SCREENING_STEPS) */
  screeningSteps?: string[];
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

/** Screening steps as stored: known ones, once each, in their order */
const steps = (list: string[] | undefined): string[] =>
  SCREENING_STEPS.filter((s) => list?.includes(s));

const capReached = (max: number, role?: string) =>
  new AppError(
    `${role ? `${role} is` : 'Already'} at its curation cap (${max}): remove one before adding more.`,
    409,
    'PROFILE_CAP_REACHED'
  );

/**
 * The role a profile goes on: the one named, or the request's only role
 * (27 Nov 2026). A request with several roles needs it named.
 */
async function roleFor(requestId: string, roleId: string | null | undefined) {
  await ensureRoles(requestId);
  if (roleId) return loadRole(requestId, roleId);
  const roles = await prisma.assistedHiringRole.findMany({
    where: { requestId },
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    take: 2,
  });
  if (roles.length !== 1) {
    throw new BadRequestError('Choose the role this candidate is for.');
  }
  return roles[0];
}

/** Add a profile to the shortlist (not shown to the employer until delivered). */
export async function addMatchedProfile(actor: Actor & { requestId: string; input: ProfileInput }) {
  const req = await loadRequest(actor.requestId);
  assertStatus(req, LIVE_STATUSES, 'given more profiles');
  const settings = await getAssistedHiringSettings();
  const role = await roleFor(req.id, actor.input.roleId);
  // A role holds up to twice what it promised (a request from before roles:
  // the settings' most); early answer, the transaction below is what holds
  const cap = roleCapFor(role, isLegacyRequest(req), settings.delivery);
  const count = await prisma.assistedHiringMatchedProfile.count({ where: { roleId: role.id } });
  if (count >= cap) throw capReached(cap, role.title);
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
            deletionRequestedAt: true,
          },
        },
      },
    });
    if (
      !cand ||
      cand.user.role !== Role.CANDIDATE ||
      !cand.user.isActive ||
      cand.user.isSuspended ||
      cand.user.deletionRequestedAt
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
      roleId: role.id,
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
      // From their profile's education; what they earn now stays theirs
      // unless the team types it (from the call with them)
      qualification: pick(input.qualification, qualificationOf(cand.education)),
      currentCtc: input.currentCtc ?? null,
      screeningSteps: steps(input.screeningSteps),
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
      roleId: role.id,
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
      qualification: input.qualification ?? null,
      currentCtc: input.currentCtc ?? null,
      screeningSteps: steps(input.screeningSteps),
      notes: input.notes ?? null,
    };
  } else {
    if (!input.candidateName?.trim()) throw new BadRequestError("Enter the candidate's name");
    data = {
      requestId: req.id,
      roleId: role.id,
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
      qualification: input.qualification ?? null,
      currentCtc: input.currentCtc ?? null,
      screeningSteps: steps(input.screeningSteps),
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
    const count = await tx.assistedHiringMatchedProfile.count({ where: { roleId: role.id } });
    if (count >= cap) throw capReached(cap, role.title);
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
      roleId: role.id,
      role: role.title,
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
  const data: Prisma.AssistedHiringMatchedProfileUncheckedUpdateManyInput = {};
  const fields = [
    'candidateName',
    'candidateHeadline',
    'candidateExperience',
    'candidateLocation',
    'qualification',
    'currentCompany',
    'currentCtc',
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
  if (i.screeningSteps !== undefined) data.screeningSteps = steps(i.screeningSteps);
  // Moved to another role of the request (27 Nov 2026), if it has room
  let moveTo: { id: string; title: string } | null = null;
  if (i.roleId && i.roleId !== profile.roleId) {
    const [role, req, settings] = await Promise.all([
      loadRole(profile.requestId, i.roleId),
      prisma.assistedHiringRequest.findUniqueOrThrow({
        where: { id: profile.requestId },
        select: { offerId: true, source: true },
      }),
      getAssistedHiringSettings(),
    ]);
    const cap = roleCapFor(role, isLegacyRequest(req), settings.delivery);
    const held = await prisma.assistedHiringMatchedProfile.count({ where: { roleId: role.id } });
    if (held >= cap) throw capReached(cap, role.title);
    data.roleId = role.id;
    moveTo = { id: role.id, title: role.title };
  }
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
    data: {
      matchedProfileId: profile.id,
      candidateName: updated.candidateName,
      ...(moveTo ? { movedToRoleId: moveTo.id, movedToRole: moveTo.title } : {}),
    },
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
      user: { select: { isActive: true, isSuspended: true, deletionRequestedAt: true } },
    },
  });
  const byUser = new Map(rows.map((r) => [r.userId, r]));
  const blocked: string[] = [];
  const hidden: string[] = [];
  const inactive: string[] = [];
  for (const p of profiles) {
    if (!p.candidateUserId) continue;
    const row = byUser.get(p.candidateUserId);
    if (!row || !row.user.isActive || row.user.isSuspended || row.user.deletionRequestedAt) {
      inactive.push(p.candidateName);
    } else if (blocksCompany(row.blockedCompanies, companyName)) blocked.push(p.candidateName);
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

/**
 * Refuse candidates from outside Hire Adda who still lack their CV file or
 * the details an employer reads (27 Nov 2026: a delivery is the whole
 * profile, not a name).
 */
async function assertCompleteForDelivery(
  profiles: Parameters<typeof missingForDelivery>[0][]
): Promise<void> {
  const gaps: string[] = [];
  for (const p of profiles) {
    const missing = await missingForDelivery(p);
    if (missing.length) gaps.push(`${p.candidateName} (${missing.join(', ')})`);
  }
  if (gaps.length) {
    throw new AppError(
      `Complete ${gaps.length === 1 ? 'this candidate' : 'these candidates'} before delivering: ${gaps.join('; ')}.`,
      409,
      'PROFILE_INCOMPLETE'
    );
  }
}

/** The chosen profiles by role, in the request's role order, for the emails */
async function byRole(requestId: string, chosen: Array<{ roleId: string | null }>) {
  const loaded = await loadRoles(requestId);
  const first = loaded[0]?.role.id ?? null;
  return loaded
    .map(({ role }) => ({
      id: role.id,
      title: role.title === PLACEHOLDER_ROLE ? '' : role.title,
      count: chosen.filter((p) => (p.roleId ?? first) === role.id).length,
    }))
    .filter((r) => r.count > 0);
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
  await assertCompleteForDelivery(chosen);
  const roles = await byRole(req.id, chosen);
  const roleTitle = roles.length
    ? requestRoleTitle(roles.map((r) => ({ title: r.title || 'Role' })))
    : req.roleTitle;
  const { assistedHiringDeliveryEmail } = await import('../templates/email/assisted-hiring');
  const tmpl = assistedHiringDeliveryEmail({
    recipientName: 'there',
    roleTitle,
    profiles: chosen,
    roles: await profileGroups(req.id, chosen),
    customMessage: args.message ?? undefined,
    reference: refOf(req),
    batch: req.deliveryCount + 1,
    requestUrl: requestUrl(req.id),
  });
  return { subject: tmpl.subject, html: tmpl.html, count: chosen.length, roles };
}

/** The chosen profiles grouped under their roles' titles (several roles only) */
async function profileGroups<T extends { roleId: string | null }>(
  requestId: string,
  chosen: T[]
): Promise<Array<{ title: string; profiles: T[] }> | undefined> {
  const loaded = await loadRoles(requestId);
  if (loaded.length < 2) return undefined;
  const first = loaded[0]?.role.id ?? null;
  return loaded
    .map(({ role }) => ({
      title: role.title === PLACEHOLDER_ROLE ? 'Role' : role.title,
      profiles: chosen.filter((p) => (p.roleId ?? first) === role.id),
    }))
    .filter((g) => g.profiles.length > 0);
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
  await assertCompleteForDelivery(chosen);
  await ensureRoles(req.id);
  const ids = chosen.map((p) => p.id);
  const batch = req.deliveryCount + 1;
  const now = new Date();
  let fulfilled = false;
  await prisma.$transaction(async (tx) => {
    const res = await tx.assistedHiringRequest.updateMany({
      where: {
        id: req.id,
        status: { in: [S.IN_PROGRESS, S.DELIVERED] },
        deliveryCount: req.deliveryCount,
      },
      data: { deliveredAt: now, deliveryCount: batch },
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
    // A role whose ask for more was open is answered by this batch
    const roles = await tx.assistedHiringRole.findMany({
      where: { requestId: req.id },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    });
    const first = roles[0]?.id ?? null;
    const inBatch = new Set(chosen.map((p) => p.roleId ?? first));
    await tx.assistedHiringRole.updateMany({
      where: {
        id: { in: [...inBatch].filter((x): x is string => Boolean(x)) },
        moreRequestedAt: { not: null },
        moreFulfilledAt: null,
      },
      data: { moreFulfilledAt: now },
    });
    // Delivered once every role has its promised candidates and no ask for
    // more is open (27 Nov 2026: a single batch made it delivered before);
    // until then it stays in progress with what is delivered visible
    const counts = await tx.assistedHiringMatchedProfile.groupBy({
      by: ['roleId'],
      where: { requestId: req.id, deliveredAt: { not: null } },
      _count: { _all: true },
    });
    const sent = new Map(counts.map((c) => [c.roleId ?? first, 0]));
    for (const c of counts) {
      const key = c.roleId ?? first;
      sent.set(key, (sent.get(key) ?? 0) + c._count._all);
    }
    const fresh = await tx.assistedHiringRole.findMany({ where: { requestId: req.id } });
    fulfilled =
      fresh.length > 0 &&
      fresh.every(
        (r) =>
          roleProgress(r, { delivered: sent.get(r.id) ?? 0, total: sent.get(r.id) ?? 0 }).fulfilled
      );
    await tx.assistedHiringRequest.update({
      where: { id: req.id },
      data: { status: fulfilled ? S.DELIVERED : S.IN_PROGRESS },
    });
  });
  await ensureAssigned(req.id, actor);
  const credits = await consumeForDelivery(req, chosen);
  const roles = await byRole(req.id, chosen);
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
      roles: roles.map((r) => ({ roleId: r.id, role: r.title, count: r.count })),
      complete: fulfilled,
    },
    audit: { request: actor.request, details: { creditsUsed: credits } },
  });
  const fresh = await loadRequest(req.id);
  const specialist = fresh.assignedAdminId ? await adminName(fresh.assignedAdminId) : null;
  const { assistedHiringDeliveryEmail } = await import('../templates/email/assisted-hiring');
  const reference = refOf(fresh);
  // The roles this batch is for, in a phrase ("Sales Executive (+1 more)")
  const forRoles = roles.length
    ? requestRoleTitle(roles.map((r) => ({ title: r.title || roleLabel(fresh.roleTitle) })))
    : roleLabel(fresh.roleTitle);
  const groups = await profileGroups(req.id, chosen);
  await tellEmployerTeam(fresh, {
    title:
      batch > 1
        ? `${chosen.length} more matched candidate${chosen.length === 1 ? '' : 's'}`
        : `${chosen.length} matched candidate${chosen.length === 1 ? '' : 's'} for you`,
    message: `${reference}: review the candidates for ${forRoles} and download the CVs.${fulfilled ? '' : ' More are on the way.'}`,
    type: 'SUCCESS',
    email: (p) =>
      assistedHiringDeliveryEmail({
        recipientName: p.firstName ?? 'there',
        roleTitle: forRoles,
        profiles: chosen,
        roles: groups,
        customMessage: actor.customMessage ?? undefined,
        reference,
        batch,
        requestUrl: requestUrl(fresh.id),
        moreToCome: !fulfilled,
      }),
    replyTo: specialist?.email ?? null,
    whatsapp: async () => {
      const { assistedHiringDeliveredWhatsapp } = await import('../templates/whatsapp');
      return assistedHiringDeliveredWhatsapp(
        String(chosen.length),
        forRoles.replace(/[\r\n\t]+/g, ' '),
        requestUrl(fresh.id)
      );
    },
    method: 'deliverAssistedHiring',
    push: true,
  });
  // The company's webhooks (services/webhooks): the profiles delivered, and
  // the role each is for
  const titleOf = new Map(
    (await loadRoles(req.id)).map(({ role }) => [
      role.id,
      role.title === PLACEHOLDER_ROLE ? null : role.title,
    ])
  );
  const firstRole = [...titleOf.keys()][0] ?? null;
  void import('./webhooks/emit')
    .then(({ emitAssistedHiringDelivered }) =>
      emitAssistedHiringDelivered({
        companyId: fresh.companyId ?? null,
        employerUserId: fresh.employerId,
        request: {
          id: fresh.id,
          reference,
          roleTitle: fresh.roleTitle ?? null,
          batch,
          complete: fulfilled,
        },
        requestUrl: requestUrl(fresh.id),
        profiles: chosen.map((p) => {
          const roleId = p.roleId ?? firstRole;
          return {
            ...p,
            roleId,
            role: roleId ? (titleOf.get(roleId) ?? null) : null,
            screening: screeningLabels(p.screeningSteps),
          };
        }),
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
  // Which of its roles each job is linked to (27 Nov 2026)
  const roles = await prisma.assistedHiringRole.findMany({
    where: { requestId: req.id, jobPostId: { not: null } },
    select: { id: true, jobPostId: true },
  });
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
    linked: j.id === req.jobPostId || roles.some((r) => r.jobPostId === j.id),
    linkedRoleIds: roles.filter((r) => r.jobPostId === j.id).map((r) => r.id),
  }));
}

/**
 * Link the job post the team set up (or one the company posted), or unlink
 * it: for one role (27 Nov 2026), or for the request when it has one role.
 * A job post is never needed: Assisted Hiring fills roles whether or not
 * they are posted on Hire Adda.
 */
export async function linkJobPost(
  actor: Actor & { requestId: string; jobPostId: string | null; roleId?: string | null }
) {
  const req = await loadRequest(actor.requestId);
  if (req.status === S.CANCELLED) {
    throw new AppError('This request is cancelled.', 409, 'INVALID_STATE');
  }
  await ensureRoles(req.id);
  const roles = await prisma.assistedHiringRole.findMany({
    where: { requestId: req.id },
    select: { id: true, title: true, jobPostId: true },
  });
  const role = actor.roleId
    ? roles.find((r) => r.id === actor.roleId)
    : roles.length === 1
      ? roles[0]
      : null;
  if (actor.roleId && !role) throw new NotFoundError('Role not found');
  // The request's own link follows a one-role request's role
  const alsoRequest = !role || roles.length === 1;
  const current = role ? role.jobPostId : req.jobPostId;
  if (!actor.jobPostId) {
    if (!current && !(alsoRequest && req.jobPostId)) return getRequestDetail(req.id);
    await prisma.$transaction([
      ...(role
        ? [prisma.assistedHiringRole.update({ where: { id: role.id }, data: { jobPostId: null } })]
        : []),
      ...(alsoRequest
        ? [
            prisma.assistedHiringRequest.update({
              where: { id: req.id },
              data: { jobPostId: null },
            }),
          ]
        : []),
    ]);
    await recordEvent({
      requestId: req.id,
      action: 'JOB_UNLINKED',
      actor: STAFF,
      actorUserId: actor.adminUserId,
      data: role ? { roleId: role.id, role: role.title } : null,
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
  if (current === job.id) return getRequestDetail(req.id);
  await prisma.$transaction([
    ...(role
      ? [prisma.assistedHiringRole.update({ where: { id: role.id }, data: { jobPostId: job.id } })]
      : []),
    ...(alsoRequest
      ? [
          prisma.assistedHiringRequest.update({
            where: { id: req.id },
            data: { jobPostId: job.id },
          }),
        ]
      : []),
  ]);
  await recordEvent({
    requestId: req.id,
    action: 'JOB_LINKED',
    actor: STAFF,
    actorUserId: actor.adminUserId,
    visible: true,
    data: {
      jobPostId: job.id,
      title: job.title,
      ...(role ? { roleId: role.id, role: role.title } : {}),
    },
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
