import type { CompanyIdentityBlockType, IntegritySeverity, Prisma, Role } from '@prisma/client';
import {
  CompanyIdentityCaseKind,
  CompanyIdentityCaseSource,
  CompanyIdentityCaseStatus,
  CompanyIntegrityStatus,
  CompanyMatchStatus,
  JobOrigin,
  JobStatus,
  TeamMemberStatus,
} from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import { listOrderBy, type ListSort } from '../utils/list-sort';
import { emailDomainOf } from '../utils/email-domain';
import {
  legalIdentityChecks,
  maskPan,
  normalizeGstin,
  normalizeLegalCode,
  normalizeLlpin,
} from '../utils/legal-identity';
import { companyDomainOf } from '../ingest/companies/resolve';
import type {
  addBlockBodySchema,
  blockFromCaseBodySchema,
  caseDecisionBodySchema,
  createCaseBodySchema,
  ListCasesQuery,
  listBlocksQuerySchema,
  matchesQuerySchema,
  mergeCaseBodySchema,
} from '../schemas/company-integrity.schema';
import {
  HOLD_REASON,
  addCaseEvent,
  applyHoldEffects,
  caseOfPair,
  clearReviewHold,
  liftRestriction,
  newCaseReference,
  restrictCompany,
  signalsOf,
  tellHeldForReview,
} from './company-integrity.service';
import { companiesToCompare, likeNameKey, reasonsBetween } from './company-identity.service';
import { CONFIRMED_ACCOUNT, connected, mainFirst } from './company-integrity-groups';
import { getIntegritySettings } from './company-integrity-settings.service';
import {
  cachedGstinLookup,
  registryConfigured,
  lookupGstin,
  GST_PORTAL_SEARCH_URL,
} from './legal-registry.service';

/**
 * Company integrity: the reviewers' console
 * ═══════════════════════════════════════════════════════════════════════
 *
 *   overview            open cases by severity, held companies, open matches
 *   cases               list (one row a group of companies) / detail (both
 *                       companies side by side, evidence, timeline, related
 *                       cases) / manual case
 *   decisions           dismiss, resolve, severity, note
 *   after-bypass        hold for review, clear the hold, restrict, lift,
 *                       suspend the owner, merge an unclaimed page, block
 *                       identifiers so they can't be used again
 *   blocklist           identifiers no new company may use (or only reviewed)
 *   unclaimed pages     registration matches to merge (employer-confirmed first)
 *
 * Every write is audited by the route; every case step is a case event.
 */

const S = CompanyIdentityCaseStatus;
const SEVERITY_ORDER: IntegritySeverity[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];

async function namesOf(ids: Array<string | null | undefined>): Promise<Record<string, string>> {
  const unique = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  if (!unique.length) return {};
  const users = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, firstName: true, lastName: true, email: true },
  });
  return Object.fromEntries(
    users.map((u) => [u.id, `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() || u.email])
  );
}

// ── Overview ────────────────────────────────────────────────────────────

export async function integrityOverview() {
  const [bySeverity, byStatus, held, matches, confirmedMatches, pendingJoins, blocks, sweep] =
    await Promise.all([
      prisma.companyIdentityCase.groupBy({
        by: ['severity'],
        where: { status: S.OPEN },
        _count: { _all: true },
      }),
      prisma.companyIdentityCase.groupBy({ by: ['status'], _count: { _all: true } }),
      // Not a sign-up that never confirmed its email: it has no case until it does
      prisma.companyProfile.groupBy({
        by: ['integrityStatus'],
        where: { integrityStatus: { not: CompanyIntegrityStatus.CLEAR }, ...CONFIRMED_ACCOUNT },
        _count: { _all: true },
      }),
      prisma.companyRegistrationMatch.count({ where: { status: CompanyMatchStatus.OPEN } }),
      prisma.companyRegistrationMatch.count({
        where: { status: CompanyMatchStatus.OPEN, employerConfirmedAt: { not: null } },
      }),
      prisma.companyJoinRequest.count({ where: { status: 'PENDING' } }),
      prisma.companyIdentityBlock.count(),
      prisma.systemConfig.findUnique({ where: { key: 'company_integrity.lastSweep' } }),
    ]);
  const count = <T extends { _count: { _all: number } }>(rows: T[], key: keyof T, value: string) =>
    rows.find((r) => r[key] === value)?._count._all ?? 0;
  return {
    openBySeverity: Object.fromEntries(
      SEVERITY_ORDER.map((s) => [s, count(bySeverity, 'severity', s)])
    ),
    byStatus: Object.fromEntries(Object.values(S).map((s) => [s, count(byStatus, 'status', s)])),
    held: {
      underReview: count(held, 'integrityStatus', CompanyIntegrityStatus.UNDER_REVIEW),
      restricted: count(held, 'integrityStatus', CompanyIntegrityStatus.RESTRICTED),
    },
    unclaimedMatches: { open: matches, employerConfirmed: confirmedMatches },
    pendingJoinRequests: pendingJoins,
    blocklist: blocks,
    lastSweep: sweep?.value ?? null,
    registryConfigured: registryConfigured(),
  };
}

// ── Cases ───────────────────────────────────────────────────────────────

const CASE_COMPANY = {
  id: true,
  companyName: true,
  slug: true,
  logo: true,
  isVerified: true,
  integrityStatus: true,
  origin: true,
  claimStatus: true,
} satisfies Prisma.CompanyProfileSelect;

const CASE_ROW = {
  id: true,
  reference: true,
  kind: true,
  status: true,
  severity: true,
  source: true,
  reasonCodes: true,
  ownerResponse: true,
  resolution: true,
  createdAt: true,
  updatedAt: true,
  subject: { select: CASE_COMPANY },
  matched: { select: CASE_COMPANY },
} satisfies Prisma.CompanyIdentityCaseSelect;

/** `columnSort`: a column picked in the table header; it wins over `q.sort`. */
function casesQuery(q: ListCasesQuery, columnSort?: ListSort) {
  const where: Prisma.CompanyIdentityCaseWhereInput = {
    ...(q.status?.length ? { status: { in: q.status } } : { status: S.OPEN }),
    ...(q.severity?.length ? { severity: { in: q.severity } } : {}),
    ...(q.kind?.length ? { kind: { in: q.kind } } : {}),
    ...(q.source?.length ? { source: { in: q.source } } : {}),
    ...(q.companyId
      ? { OR: [{ subjectCompanyId: q.companyId }, { matchedCompanyId: q.companyId }] }
      : {}),
    ...(q.q
      ? {
          OR: [
            { reference: { equals: q.q.toUpperCase() } },
            { subject: { companyName: { contains: q.q, mode: 'insensitive' } } },
            { matched: { companyName: { contains: q.q, mode: 'insensitive' } } },
            { reporterEmail: { equals: q.q.toLowerCase() } },
          ],
        }
      : {}),
  };
  const usual: Prisma.CompanyIdentityCaseOrderByWithRelationInput[] =
    q.sort === 'oldest'
      ? [{ createdAt: 'asc' }]
      : q.sort === 'newest'
        ? [{ createdAt: 'desc' }]
        : // The enum sorts LOW → CRITICAL, so descending puts CRITICAL first
          [{ severity: 'desc' }, { updatedAt: 'desc' }];
  const orderBy = listOrderBy<Prisma.CompanyIdentityCaseOrderByWithRelationInput>(
    columnSort,
    {
      reference: (o) => ({ reference: o }),
      company: (o) => ({ subject: { companyName: o } }),
      matched: (o) => ({ matched: { companyName: o } }),
      kind: (o) => ({ kind: o }),
      severity: (o) => ({ severity: o }),
      status: (o) => ({ status: o }),
      createdAt: (o) => ({ createdAt: o }),
      updatedAt: (o) => ({ updatedAt: o }),
    },
    usual,
    (o) => ({ id: o })
  );
  return { where, orderBy };
}

/** One row a case: the console before 26 Dec 2026, still open in someone's tab. */
export async function listCases(q: ListCasesQuery, columnSort?: ListSort) {
  const { where, orderBy } = casesQuery(q, columnSort);
  const [rows, total] = await Promise.all([
    prisma.companyIdentityCase.findMany({
      where,
      orderBy,
      skip: (q.page - 1) * q.limit,
      take: q.limit,
      select: CASE_ROW,
    }),
    prisma.companyIdentityCase.count({ where }),
  ]);
  return { items: rows, total, page: q.page, limit: q.limit, pages: Math.ceil(total / q.limit) };
}

/** How many cases one list groups: far more than wait at once; the closed ones may pass it in time. */
const GROUPED_CASES = 5_000;
/** How many of a group's cases its row lists; the rest are found by the company's name. */
const CASES_A_GROUP = 50;

/**
 * The same cases, one row a group: those about the same companies, directly
 * or through one another ("Kavi Pvt Ltd" signed up four times is one row, not
 * six). Groups come in the order their first case would, and pages count them.
 */
export async function listCaseGroups(q: ListCasesQuery, columnSort?: ListSort) {
  const { where, orderBy } = casesQuery(q, columnSort);
  const [light, cases] = await Promise.all([
    prisma.companyIdentityCase.findMany({
      where,
      orderBy,
      take: GROUPED_CASES,
      select: { id: true, subjectCompanyId: true, matchedCompanyId: true },
    }),
    prisma.companyIdentityCase.count({ where }),
  ]);
  const companiesOf = (c: (typeof light)[number]) =>
    [c.subjectCompanyId, c.matchedCompanyId].filter((x): x is string => Boolean(x));
  const groups = connected(light, companiesOf);
  const shown = groups.slice((q.page - 1) * q.limit, q.page * q.limit);
  const rows = await prisma.companyIdentityCase.findMany({
    where: { id: { in: shown.flatMap((g) => g.slice(0, CASES_A_GROUP).map((c) => c.id)) } },
    select: {
      ...CASE_ROW,
      subject: { select: { ...CASE_COMPANY, createdAt: true } },
      matched: { select: { ...CASE_COMPANY, createdAt: true } },
    },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return {
    items: shown.flatMap((group) => {
      const of = group.flatMap((c) => byId.get(c.id) ?? []);
      if (!of.length) return []; // Deleted between the two queries
      const [main] = of
        .flatMap((c) => (c.matched ? [c.subject, c.matched] : [c.subject]))
        .map((company) => ({
          ...company,
          trusted:
            company.isVerified && company.integrityStatus !== CompanyIntegrityStatus.RESTRICTED,
        }))
        .sort(mainFirst);
      return [
        {
          id: of[0].id,
          /** The one the others are compared with: verified, else the oldest */
          main,
          companies: new Set(group.flatMap(companiesOf)).size,
          total: group.length,
          cases: of,
        },
      ];
    }),
    total: groups.length,
    /** Every case that matches; more than were grouped when `partial` */
    cases,
    partial: cases > light.length,
    page: q.page,
    limit: q.limit,
    pages: Math.ceil(groups.length / q.limit),
  };
}

const SUMMARY_SELECT = {
  id: true,
  companyName: true,
  slug: true,
  logo: true,
  website: true,
  primaryDomain: true,
  origin: true,
  claimStatus: true,
  isVerified: true,
  integrityStatus: true,
  integrityReason: true,
  integrityUpdatedAt: true,
  publicSearchable: true,
  mergedIntoId: true,
  accountType: true,
  hiringType: true,
  foundedYear: true,
  gstNumber: true,
  panNumber: true,
  cinNumber: true,
  llpinNumber: true,
  city: true,
  state: true,
  contactEmail: true,
  createdAt: true,
  userId: true,
  user: {
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      role: true,
      createdAt: true,
      lastLoginAt: true,
      isEmailVerified: true,
      isMobileVerified: true,
      isActive: true,
      isSuspended: true,
    },
  },
} satisfies Prisma.CompanyProfileSelect;

/** One company as the case page shows it: identity, owner, activity, checks. */
async function companySummary(id: string | null) {
  if (!id) return null;
  const c = await prisma.companyProfile.findUnique({ where: { id }, select: SUMMARY_SELECT });
  if (!c) return null;
  const [
    openJobs,
    pausedJobs,
    totalJobs,
    applications,
    teamSeats,
    followers,
    reviews,
    verifications,
  ] = await Promise.all([
    prisma.jobPost.count({ where: { companyId: id, status: JobStatus.OPEN } }),
    prisma.jobPost.count({
      where: { companyId: id, status: JobStatus.PAUSED, origin: JobOrigin.NATIVE },
    }),
    prisma.jobPost.count({ where: { companyId: id } }),
    prisma.jobApplication.count({ where: { job: { companyId: id } } }),
    prisma.employerTeamMember.count({
      where: { companyId: id, status: { in: [TeamMemberStatus.ACTIVE, TeamMemberStatus.PENDING] } },
    }),
    prisma.companyFollow.count({ where: { companyId: id } }),
    prisma.companyReview.count({ where: { companyId: id } }),
    c.userId
      ? prisma.verificationRequest.findMany({
          where: { userId: c.userId },
          orderBy: { createdAt: 'desc' },
          take: 5,
          select: {
            id: true,
            type: true,
            status: true,
            createdAt: true,
            reviewedAt: true,
            revokedAt: true,
          },
        })
      : Promise.resolve([]),
  ]);
  const { panNumber, ...rest } = c;
  return {
    ...rest,
    panMasked: maskPan(panNumber),
    domain: c.primaryDomain ?? companyDomainOf(c.website),
    ownerEmailDomain: c.user ? emailDomainOf(c.user.email) : null,
    counts: { openJobs, pausedJobs, totalJobs, applications, teamSeats, followers, reviews },
    verifications,
    identityChecks: legalIdentityChecks({
      legalName: c.companyName,
      gstin: c.gstNumber,
      pan: panNumber,
      cin: c.cinNumber,
      llpin: c.llpinNumber,
      state: c.state,
      accountType: c.accountType,
      foundedYear: c.foundedYear,
      personSurname: c.accountType === 'INDIVIDUAL' ? c.user?.lastName : null,
    }),
    registry: c.gstNumber ? await cachedGstinLookup(c.gstNumber) : null,
  };
}

/**
 * What both companies share, recomputed now (the case keeps what was seen
 * then), as the nightly check sees it. PANs included: until 26 Dec 2026 a
 * case about one never said the two had since become different.
 */
async function sharedNow(oneId: string, otherId: string | null): Promise<string[]> {
  if (!otherId) return [];
  const [companies, settings] = await Promise.all([
    companiesToCompare([oneId, otherId]),
    getIntegritySettings(),
  ]);
  const one = companies.find((c) => c.id === oneId);
  const other = companies.find((c) => c.id === otherId);
  return one && other ? reasonsBetween(one, other, settings.matching.similarNameThreshold) : [];
}

export async function getCase(id: string) {
  const row = await prisma.companyIdentityCase.findUnique({
    where: { id },
    include: { events: { orderBy: { createdAt: 'asc' } } },
  });
  if (!row) throw new AppError('Case not found', 404);
  const [subject, matched, shared, related, unclaimedMatches] = await Promise.all([
    companySummary(row.subjectCompanyId),
    companySummary(row.matchedCompanyId),
    sharedNow(row.subjectCompanyId, row.matchedCompanyId),
    prisma.companyIdentityCase.findMany({
      where: {
        id: { not: row.id },
        OR: [
          {
            subjectCompanyId: {
              in: [row.subjectCompanyId, row.matchedCompanyId].filter((x): x is string =>
                Boolean(x)
              ),
            },
          },
          {
            matchedCompanyId: {
              in: [row.subjectCompanyId, row.matchedCompanyId].filter((x): x is string =>
                Boolean(x)
              ),
            },
          },
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        id: true,
        reference: true,
        kind: true,
        status: true,
        severity: true,
        createdAt: true,
        subject: { select: { companyName: true } },
        matched: { select: { companyName: true } },
      },
    }),
    prisma.companyRegistrationMatch.findMany({
      where: { companyId: row.subjectCompanyId, status: CompanyMatchStatus.OPEN },
      select: {
        id: true,
        matchedBy: true,
        employerConfirmedAt: true,
        unclaimedCompany: { select: { id: true, companyName: true, slug: true } },
      },
    }),
  ]);
  if (!subject) throw new AppError('The company in this case no longer exists', 404);
  const names = await namesOf([row.decidedBy, ...row.events.map((e) => e.actorId)]);
  const { events, ...rest } = row;
  return {
    case: {
      ...rest,
      signals: signalsOf(row.signals),
      decidedByName: row.decidedBy ? (names[row.decidedBy] ?? null) : null,
    },
    subject,
    matched,
    sharedNow: shared,
    events: events.map((e) => ({
      ...e,
      actorName: e.actorId ? (names[e.actorId] ?? 'Admin') : null,
    })),
    related,
    unclaimedMatches,
    registry: { configured: registryConfigured(), portalUrl: GST_PORTAL_SEARCH_URL },
  };
}

export async function createManualCase(
  input: z.infer<typeof createCaseBodySchema>,
  actorId: string
) {
  const subject = await prisma.companyProfile.findUnique({
    where: { id: input.subjectCompanyId },
    select: { id: true },
  });
  if (!subject) throw new AppError('Company not found', 404);
  if (input.matchedCompanyId === input.subjectCompanyId) {
    throw new AppError('Pick two different companies', 400);
  }
  // One case a pair: the one there is takes the note, whichever company it names first
  const existing = await caseOfPair(
    input.subjectCompanyId,
    input.matchedCompanyId ?? null,
    input.kind
  );
  if (existing) {
    await prisma.$transaction(async (tx) => {
      if (existing.status !== S.OPEN) {
        await tx.companyIdentityCase.update({
          where: { id: existing.id },
          data: { status: S.OPEN, resolution: null, decidedAt: null, decidedBy: null },
        });
      }
      await addCaseEvent(tx, existing.id, existing.status === S.OPEN ? 'NOTE' : 'REOPENED', {
        actorId,
        message: input.note,
      });
    });
    return { id: existing.id, created: false };
  }
  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.companyIdentityCase.create({
      data: {
        reference: newCaseReference(),
        kind: input.kind,
        severity: input.severity,
        source: CompanyIdentityCaseSource.ADMIN,
        subjectCompanyId: input.subjectCompanyId,
        matchedCompanyId: input.matchedCompanyId ?? null,
        pairKey: `${input.subjectCompanyId}:${input.matchedCompanyId ?? '-'}:${input.kind}`,
        signals: [
          {
            code: 'ADMIN',
            label: 'Opened by a reviewer',
            detail: input.note.slice(0, 300),
            at: new Date().toISOString(),
          },
        ] as unknown as Prisma.InputJsonValue,
        reasonCodes: ['ADMIN'],
      },
      select: { id: true },
    });
    await addCaseEvent(tx, created.id, 'OPENED', { actorId, message: input.note });
    return created;
  });
  return { id: row.id, created: true };
}

async function caseOrThrow(id: string) {
  const row = await prisma.companyIdentityCase.findUnique({
    where: { id },
    select: {
      id: true,
      reference: true,
      status: true,
      kind: true,
      subjectCompanyId: true,
      matchedCompanyId: true,
    },
  });
  if (!row) throw new AppError('Case not found', 404);
  return row;
}

export async function decideCase(
  id: string,
  input: z.infer<typeof caseDecisionBodySchema>,
  actorId: string
) {
  const row = await caseOrThrow(id);
  if (row.status !== S.OPEN) {
    throw new AppError(
      'This case is already closed. Reopen it with a note first.',
      409,
      'CASE_CLOSED'
    );
  }
  const dismiss = input.action === 'DISMISS';
  const resolution = dismiss ? 'NOT_DUPLICATE' : (input.resolution ?? 'OTHER');
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const res = await tx.companyIdentityCase.updateMany({
      where: { id: row.id, status: S.OPEN },
      data: {
        status: dismiss ? S.DISMISSED : S.RESOLVED,
        resolution,
        decidedBy: actorId,
        decidedAt: now,
        decisionNote: input.note ?? null,
      },
    });
    if (res.count === 0) {
      throw new AppError('This case changed a moment ago. Reload it.', 409, 'CASE_CHANGED');
    }
    await addCaseEvent(tx, row.id, dismiss ? 'DISMISSED' : 'RESOLVED', {
      actorId,
      message: input.note ?? null,
      data: { resolution },
    });
  });
  // "Not a duplicate" on the only case holding a company frees it
  if (dismiss || resolution === 'VERIFIED_DISTINCT') {
    const stillOpen = await prisma.companyIdentityCase.count({
      where: {
        subjectCompanyId: row.subjectCompanyId,
        status: S.OPEN,
        kind: { in: [CompanyIdentityCaseKind.IMPERSONATION, CompanyIdentityCaseKind.DUPLICATE] },
      },
    });
    const subject = await prisma.companyProfile.findUnique({
      where: { id: row.subjectCompanyId },
      select: { integrityStatus: true },
    });
    if (stillOpen === 0 && subject?.integrityStatus === CompanyIntegrityStatus.UNDER_REVIEW) {
      await clearReviewHold({
        companyId: row.subjectCompanyId,
        actorId,
        note: input.note ?? null,
        resolution,
      });
    }
  }
  return { status: dismiss ? S.DISMISSED : S.RESOLVED, resolution };
}

export async function noteCase(id: string, actorId: string, note: string) {
  const row = await caseOrThrow(id);
  await addCaseEvent(prisma, row.id, 'NOTE', { actorId, message: note });
  return { noted: true };
}

export async function setCaseSeverity(id: string, actorId: string, severity: IntegritySeverity) {
  const row = await caseOrThrow(id);
  await prisma.$transaction(async (tx) => {
    await tx.companyIdentityCase.update({ where: { id: row.id }, data: { severity } });
    await addCaseEvent(tx, row.id, 'SEVERITY', { actorId, data: { severity } });
  });
  return { severity };
}

export async function holdFromCase(id: string, actorId: string, note?: string | null) {
  const row = await caseOrThrow(id);
  const res = await prisma.companyProfile.updateMany({
    where: {
      id: row.subjectCompanyId,
      integrityStatus: CompanyIntegrityStatus.CLEAR,
      userId: { not: null },
    },
    data: {
      integrityStatus: CompanyIntegrityStatus.UNDER_REVIEW,
      integrityReason: HOLD_REASON.REVIEWER,
      integrityUpdatedAt: new Date(),
      integrityUpdatedBy: actorId,
    },
  });
  if (res.count === 0) {
    throw new AppError(
      'Only a registered company that is clear can be held for review.',
      409,
      'NOT_HOLDABLE'
    );
  }
  // Its open jobs pause and it leaves search until the hold clears
  const { pausedJobs } = await applyHoldEffects(row.subjectCompanyId, { caseId: row.id });
  await addCaseEvent(prisma, row.id, 'HELD', {
    actorId,
    message: note ?? null,
    data: { pausedJobs },
  });
  await tellHeldForReview(row.subjectCompanyId);
  return { held: true, pausedJobs };
}

export async function clearHoldFromCase(id: string, actorId: string, note?: string | null) {
  const row = await caseOrThrow(id);
  const cleared = await clearReviewHold({
    companyId: row.subjectCompanyId,
    actorId,
    note: note ?? null,
    resolution: 'VERIFIED_DISTINCT',
  });
  if (!cleared) throw new AppError('This company is not held for review.', 409, 'NOT_HELD');
  await addCaseEvent(prisma, row.id, 'HOLD_CLEARED', { actorId, message: note ?? null });
  return { cleared: true };
}

export async function restrictFromCase(
  id: string,
  actorId: string,
  input: { reason: string; revokeBadge: boolean }
) {
  const row = await caseOrThrow(id);
  return restrictCompany({
    companyId: row.subjectCompanyId,
    actorId,
    reason: input.reason,
    caseId: row.id,
    revokeBadge: input.revokeBadge,
  });
}

export async function liftFromCase(id: string, actorId: string, note?: string | null) {
  const row = await caseOrThrow(id);
  return liftRestriction({ companyId: row.subjectCompanyId, actorId, note, caseId: row.id });
}

/** Suspend the subject company's owner account (needs the employer-suspend grant too). */
export async function suspendOwnerFromCase(
  id: string,
  actor: { id: string; role: Role },
  reason: string
) {
  const row = await caseOrThrow(id);
  const company = await prisma.companyProfile.findUnique({
    where: { id: row.subjectCompanyId },
    select: { userId: true },
  });
  if (!company?.userId) throw new AppError('This company has no account to suspend.', 409);
  const { permissionService } = await import('./permission.service');
  const allowed = await permissionService
    .can(actor.id, actor.role, 'users.employers.account.suspend')
    .catch(() => false);
  if (!allowed) {
    throw new AppError('You may not suspend employer accounts.', 403, 'FORBIDDEN');
  }
  const { adminService } = await import('./admin.service');
  await adminService.suspendUser(
    company.userId,
    actor.id,
    `Company integrity ${row.reference}: ${reason}`
  );
  await addCaseEvent(prisma, row.id, 'SUSPENDED', {
    actorId: actor.id,
    message: reason,
    data: { userId: company.userId },
  });
  return { suspended: true };
}

/** Merge the case's unclaimed page into the matched company. */
export async function mergeFromCase(
  id: string,
  actorId: string,
  input: z.infer<typeof mergeCaseBodySchema>
) {
  const row = await caseOrThrow(id);
  if (!row.matchedCompanyId) throw new AppError('This case names no company to merge into.', 409);
  const { mergeCompany } = await import('../ingest/admin/companies');
  const result = await mergeCompany(
    row.subjectCompanyId,
    { intoId: row.matchedCompanyId, attachJobs: input.attachJobs, note: input.note },
    actorId
  );
  await prisma.$transaction(async (tx) => {
    await tx.companyIdentityCase.updateMany({
      where: { id: row.id, status: S.OPEN },
      data: { status: S.RESOLVED, resolution: 'MERGED', decidedBy: actorId, decidedAt: new Date() },
    });
    await addCaseEvent(tx, row.id, 'MERGED', {
      actorId,
      message: input.note ?? null,
      data: result,
    });
  });
  return result;
}

/** Block the subject company's identifiers so they can't start another company. */
export async function blockFromCase(
  id: string,
  actorId: string,
  input: z.infer<typeof blockFromCaseBodySchema>
) {
  const row = await caseOrThrow(id);
  const company = await prisma.companyProfile.findUnique({
    where: { id: row.subjectCompanyId },
    select: {
      gstNumber: true,
      panNumber: true,
      cinNumber: true,
      llpinNumber: true,
      website: true,
      primaryDomain: true,
      isVerified: true,
      user: { select: { email: true } },
    },
  });
  if (!company) throw new AppError('Company not found', 404);
  if (company.isVerified) {
    throw new AppError(
      "A verified company's identifiers can't be blocked. Revoke its verification first.",
      409,
      'VERIFIED_COMPANY'
    );
  }
  const values: Array<{ type: CompanyIdentityBlockType; value: string | null }> = [];
  for (const t of input.types) {
    if (t === 'GSTIN') values.push({ type: t, value: normalizeGstin(company.gstNumber) });
    if (t === 'PAN') values.push({ type: t, value: normalizeLegalCode(company.panNumber) });
    if (t === 'CIN') values.push({ type: t, value: normalizeLegalCode(company.cinNumber) });
    if (t === 'LLPIN') values.push({ type: t, value: normalizeLlpin(company.llpinNumber) });
    if (t === 'DOMAIN') {
      values.push({ type: t, value: company.primaryDomain ?? companyDomainOf(company.website) });
    }
    if (t === 'EMAIL') values.push({ type: t, value: company.user?.email.toLowerCase() ?? null });
  }
  const usable = values.filter((v): v is { type: CompanyIdentityBlockType; value: string } =>
    Boolean(v.value)
  );
  if (usable.length === 0) throw new AppError('This company has none of those identifiers.', 400);
  // A domain or PAN a verified company uses is never blocked (it would lock them out)
  const protectedValues = await prisma.companyProfile.findMany({
    where: {
      isVerified: true,
      OR: usable.flatMap((v): Prisma.CompanyProfileWhereInput[] =>
        v.type === 'DOMAIN'
          ? [{ primaryDomain: v.value }]
          : v.type === 'PAN'
            ? [{ panNumber: { equals: v.value, mode: 'insensitive' } }]
            : []
      ),
    },
    select: { primaryDomain: true, panNumber: true },
  });
  const skipped = usable.filter((v) =>
    protectedValues.some(
      (p) =>
        (v.type === 'DOMAIN' && p.primaryDomain === v.value) ||
        (v.type === 'PAN' && normalizeLegalCode(p.panNumber) === v.value)
    )
  );
  const toBlock = usable.filter((v) => !skipped.includes(v));
  for (const v of toBlock) {
    await prisma.companyIdentityBlock.upsert({
      where: { type_value: { type: v.type, value: v.value } },
      create: {
        type: v.type,
        value: v.value,
        action: 'BLOCK',
        reason: input.reason,
        caseId: row.id,
        createdBy: actorId,
        expiresAt: input.expiresAt ?? null,
      },
      update: {
        action: 'BLOCK',
        reason: input.reason,
        caseId: row.id,
        expiresAt: input.expiresAt ?? null,
      },
    });
  }
  await addCaseEvent(prisma, row.id, 'BLOCKED', {
    actorId,
    message: input.reason,
    data: { blocked: toBlock.map((v) => v.type), skipped: skipped.map((v) => v.type) },
  });
  return { blocked: toBlock.map((v) => v.type), skipped: skipped.map((v) => v.type) };
}

// ── Blocklist ───────────────────────────────────────────────────────────

/** A block's value in the form the checks compare. */
export function normaliseBlockValue(type: CompanyIdentityBlockType, value: string): string | null {
  switch (type) {
    case 'GSTIN':
      return normalizeGstin(value);
    case 'PAN':
    case 'CIN':
      return normalizeLegalCode(value);
    case 'LLPIN':
      return normalizeLlpin(value);
    case 'DOMAIN':
      return companyDomainOf(value) ?? (value.trim().toLowerCase() || null);
    case 'EMAIL':
      return value.trim().toLowerCase() || null;
    case 'NAME':
      return likeNameKey(value);
    default:
      return null;
  }
}

export async function listBlocks(q: z.infer<typeof listBlocksQuerySchema>, columnSort?: ListSort) {
  const where: Prisma.CompanyIdentityBlockWhereInput = {
    ...(q.type ? { type: q.type } : {}),
    ...(q.q ? { value: { contains: q.q.toLowerCase(), mode: 'insensitive' } } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.companyIdentityBlock.findMany({
      where,
      orderBy: listOrderBy<Prisma.CompanyIdentityBlockOrderByWithRelationInput>(
        columnSort,
        {
          type: (o) => ({ type: o }),
          value: (o) => ({ value: o }),
          action: (o) => ({ action: o }),
          reason: (o) => ({ reason: o }),
          createdAt: (o) => ({ createdAt: o }),
          expiresAt: (o) => ({ expiresAt: { sort: o, nulls: 'last' } }),
        },
        { createdAt: 'desc' },
        (o) => ({ id: o })
      ),
      skip: (q.page - 1) * q.limit,
      take: q.limit,
    }),
    prisma.companyIdentityBlock.count({ where }),
  ]);
  const names = await namesOf(rows.map((r) => r.createdBy));
  return {
    items: rows.map((r) => ({ ...r, createdByName: names[r.createdBy] ?? null })),
    total,
    page: q.page,
    limit: q.limit,
    pages: Math.ceil(total / q.limit),
  };
}

export async function addBlock(input: z.infer<typeof addBlockBodySchema>, actorId: string) {
  const value = normaliseBlockValue(input.type, input.value);
  if (!value || value.length < 2) throw new AppError('Enter a value to block.', 400);
  if (input.type === 'NAME' && input.action === 'BLOCK' && value.length < 4) {
    throw new AppError(
      'A blocked name must be at least 4 letters, or it would catch other companies.',
      400
    );
  }
  return prisma.companyIdentityBlock.upsert({
    where: { type_value: { type: input.type, value } },
    create: {
      type: input.type,
      value,
      action: input.action,
      reason: input.reason,
      createdBy: actorId,
      expiresAt: input.expiresAt ?? null,
    },
    update: { action: input.action, reason: input.reason, expiresAt: input.expiresAt ?? null },
  });
}

export async function removeBlock(id: string) {
  const res = await prisma.companyIdentityBlock.deleteMany({ where: { id } });
  if (res.count === 0) throw new AppError('Entry not found', 404);
  return { removed: true };
}

// ── Unclaimed pages that match registered companies ─────────────────────

export async function listUnclaimedMatches(
  q: z.infer<typeof matchesQuerySchema>,
  columnSort?: ListSort
) {
  const where: Prisma.CompanyRegistrationMatchWhereInput = {
    status: { in: (q.status?.length ? q.status : ['OPEN']) as CompanyMatchStatus[] },
  };
  const [rows, total] = await Promise.all([
    prisma.companyRegistrationMatch.findMany({
      where,
      // Employer-confirmed first: they told us the page is theirs
      orderBy: listOrderBy<Prisma.CompanyRegistrationMatchOrderByWithRelationInput>(
        columnSort,
        {
          unclaimed: (o) => ({ unclaimedCompany: { companyName: o } }),
          matchedBy: (o) => [{ matchedBy: o }, { matchedValue: o }],
          confirmed: (o) => ({ employerConfirmedAt: { sort: o, nulls: 'last' } }),
          createdAt: (o) => ({ createdAt: o }),
        },
        [{ employerConfirmedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
        (o) => ({ id: o })
      ),
      skip: (q.page - 1) * q.limit,
      take: q.limit,
      include: {
        unclaimedCompany: {
          select: { id: true, companyName: true, slug: true, primaryDomain: true, logo: true },
        },
      },
    }),
    prisma.companyRegistrationMatch.count({ where }),
  ]);
  const employers = await prisma.companyProfile.findMany({
    where: { id: { in: rows.map((r) => r.companyId).filter((x): x is string => Boolean(x)) } },
    select: {
      id: true,
      companyName: true,
      slug: true,
      website: true,
      isVerified: true,
      integrityStatus: true,
    },
  });
  const byId = new Map(employers.map((e) => [e.id, e]));
  return {
    items: rows.map((r) => ({
      ...r,
      employerCompany: r.companyId ? (byId.get(r.companyId) ?? null) : null,
    })),
    total,
    page: q.page,
    limit: q.limit,
    pages: Math.ceil(total / q.limit),
  };
}

export async function decideUnclaimedMatch(
  id: string,
  input: { decision: 'merge' | 'dismiss'; attachJobs: boolean; note?: string },
  actorId: string
) {
  const { decideRegistrationMatch } = await import('../ingest/admin/companies');
  return decideRegistrationMatch(id, input, actorId);
}

// ── Registry ────────────────────────────────────────────────────────────

export async function registryCheck(input: {
  gstin: string;
  force: boolean;
  businessName?: string;
}) {
  if (!registryConfigured()) {
    throw new AppError(
      `No GST registry is configured. Check the GSTIN by hand on ${GST_PORTAL_SEARCH_URL}.`,
      409,
      'REGISTRY_NOT_CONFIGURED'
    );
  }
  const record = await lookupGstin(input.gstin, {
    force: input.force,
    businessName: input.businessName ?? null,
  });
  if (!record) throw new AppError('Enter a valid 15-character GSTIN.', 400, 'INVALID_GSTIN');
  return record;
}
