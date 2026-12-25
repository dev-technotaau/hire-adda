/**
 * Employer teams, for Hire Adda's admins
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every company's team across the platform: who is on it (roles,
 * permissions, status, whether the plan covers each seat), its
 * invitations, requests to join and blocks, its history, and how much each
 * person drew on the company's credits.
 *
 * Changes go through team.service's `platform*` functions: the same rules
 * the company's own managers follow (never the owner's seat; a handover
 * only to an active member with a confirmed email), recorded in the
 * company's history as Hire Adda's support team and audited as
 * SUPER_ADMIN_TEAM_* under the admin's id, with the member and the
 * company's owner told. Plan features are not applied here: admins see
 * every company.
 */
import type { Prisma } from '@prisma/client';
import {
  CompanyJoinRequestStatus,
  EntitlementStatus,
  ResourceUnit,
  TeamMemberStatus,
  TeamRole,
  TeamSeatSource,
} from '@prisma/client';
import { prisma } from '../config/prisma';
import { NotFoundError } from '../exceptions';
import { GONE_NAME, isGoneEmail } from '../account-deletion/gone-email';
import { listOrderBy, type ListSort } from '../utils/list-sort';
import { ROLE_LABEL, effectivePermissions } from '../config/team-permissions';
import { coveredSeatIds, keptOffMatcher, seatSummary } from './team.service';
import { teamSeatAllowance, type SeatEntitlement } from './employer-context.service';

const S = TeamMemberStatus;

const nameOf = (
  u:
    | { firstName?: string | null; lastName?: string | null; email?: string | null }
    | null
    | undefined
) => [u?.firstName, u?.lastName].filter(Boolean).join(' ').trim() || u?.email || 'Someone';

export type TeamListFilter = 'all' | 'with_team' | 'pending' | 'suspended';
export type TeamListSort = 'recent' | 'name' | 'created';

export interface ListTeamsArgs {
  /** Company name or owner email */
  query?: string;
  filter?: TeamListFilter;
  sort?: TeamListSort;
  /** A column picked in the table header; it wins over `sort` */
  columnSort?: ListSort;
  page?: number;
  limit?: number;
}

/**
 * A page of companies with their team at a glance: members by status and
 * role, open invitations and requests to join, and whether the owner's plan
 * includes team seats and how many.
 */
export async function listTeams(args: ListTeamsArgs = {}) {
  const page = Math.max(1, Math.floor(args.page ?? 1));
  const limit = Math.min(100, Math.max(1, Math.floor(args.limit ?? 25)));
  const now = new Date();
  // Teams belong to companies with an owner (an unclaimed one has none)
  const where: Prisma.CompanyProfileWhereInput = { userId: { not: null }, mergedIntoId: null };
  const q = args.query?.trim();
  if (q) {
    where.OR = [
      { companyName: { contains: q, mode: 'insensitive' } },
      { user: { email: { contains: q, mode: 'insensitive' } } },
    ];
  }
  const and: Prisma.CompanyProfileWhereInput[] = [];
  if (args.filter === 'with_team') {
    and.push({ teamMembers: { some: { status: { in: [S.ACTIVE, S.SUSPENDED] } } } });
  } else if (args.filter === 'suspended') {
    and.push({ teamMembers: { some: { status: S.SUSPENDED } } });
  } else if (args.filter === 'pending') {
    and.push({
      OR: [
        { teamMembers: { some: { status: S.PENDING, inviteExpiresAt: { gt: now } } } },
        {
          joinRequests: {
            some: {
              status: CompanyJoinRequestStatus.PENDING,
              notifiedAt: { not: null },
              expiresAt: { gt: now },
            },
          },
        },
      ],
    });
  }
  if (and.length) where.AND = and;
  const usual: Prisma.CompanyProfileOrderByWithRelationInput =
    args.sort === 'name'
      ? { companyName: 'asc' }
      : args.sort === 'created'
        ? { createdAt: 'desc' }
        : { updatedAt: 'desc' };
  const orderBy = listOrderBy<Prisma.CompanyProfileOrderByWithRelationInput>(
    args.columnSort,
    {
      company: (o) => ({ companyName: o }),
      owner: (o) => ({ user: { email: o } }),
      team: (o) => ({ teamMembers: { _count: o } }),
      createdAt: (o) => ({ createdAt: o }),
      updatedAt: (o) => ({ updatedAt: o }),
    },
    usual,
    (o) => ({ id: o })
  );

  const [companies, total] = await prisma.$transaction([
    prisma.companyProfile.findMany({
      where,
      orderBy,
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true,
        userId: true,
        companyName: true,
        slug: true,
        logo: true,
        isVerified: true,
        integrityStatus: true,
        createdAt: true,
        user: { select: { email: true, firstName: true, lastName: true } },
      },
    }),
    prisma.companyProfile.count({ where }),
  ]);
  const ids = companies.map((c) => c.id);
  const ownerIds = companies.flatMap((c) => (c.userId ? [c.userId] : []));

  const [seatGroups, pendingGroups, formerGroups, requestGroups, lastActivity, ents] =
    await Promise.all([
      prisma.employerTeamMember.groupBy({
        by: ['companyId', 'status', 'role'],
        where: { companyId: { in: ids }, status: { in: [S.ACTIVE, S.SUSPENDED] } },
        _count: { _all: true },
      }),
      prisma.employerTeamMember.groupBy({
        by: ['companyId'],
        where: { companyId: { in: ids }, status: S.PENDING, inviteExpiresAt: { gt: now } },
        _count: { _all: true },
      }),
      prisma.employerTeamMember.groupBy({
        by: ['companyId'],
        where: { companyId: { in: ids }, status: S.REVOKED, joinedAt: { not: null } },
        _count: { _all: true },
      }),
      prisma.companyJoinRequest.groupBy({
        by: ['companyId'],
        where: {
          companyId: { in: ids },
          status: CompanyJoinRequestStatus.PENDING,
          notifiedAt: { not: null },
          expiresAt: { gt: now },
        },
        _count: { _all: true },
      }),
      prisma.teamActivity.groupBy({
        by: ['companyId'],
        where: { companyId: { in: ids } },
        _max: { createdAt: true },
      }),
      prisma.entitlement.findMany({
        where: {
          userId: { in: ownerIds },
          status: EntitlementStatus.ACTIVE,
          validUntil: { gt: now },
        },
        select: {
          userId: true,
          plan: {
            select: {
              name: true,
              features: {
                where: { key: 'feature.multi_seat', included: true },
                select: { key: true },
              },
            },
          },
          resources: {
            where: { unit: ResourceUnit.SEAT },
            select: { allocated: true, carriedForward: true },
          },
        },
      }),
    ]);

  const count = (rows: Array<{ companyId: string; _count: { _all: number } }>) =>
    new Map(rows.map((r) => [r.companyId, r._count._all]));
  const pendingBy = count(pendingGroups);
  const formerBy = count(formerGroups);
  const requestsBy = count(requestGroups);
  const lastBy = new Map(lastActivity.map((r) => [r.companyId, r._max.createdAt]));
  // Each owner's active plans, as the seat rule reads them (teamSeatAllowance)
  const plans = new Map<string, { names: string[]; seats: SeatEntitlement[] }>();
  for (const e of ents) {
    const p = plans.get(e.userId) ?? { names: [], seats: [] };
    p.names.push(e.plan.name);
    p.seats.push({
      features: e.plan.features.map((f) => ({ key: f.key, included: true })),
      resources: e.resources.map((r) => ({
        unit: ResourceUnit.SEAT,
        totalAllocated: r.allocated + r.carriedForward,
      })),
    });
    plans.set(e.userId, p);
  }

  const items = companies.flatMap((c) => {
    if (!c.userId || !c.user) return [];
    const mine = seatGroups.filter((g) => g.companyId === c.id);
    const active = mine.filter((g) => g.status === S.ACTIVE).reduce((n, g) => n + g._count._all, 0);
    const suspended = mine
      .filter((g) => g.status === S.SUSPENDED)
      .reduce((n, g) => n + g._count._all, 0);
    const roles: Partial<Record<TeamRole, number>> = {};
    for (const g of mine) {
      const role = g.role === TeamRole.OWNER ? TeamRole.ADMIN : g.role;
      roles[role] = (roles[role] ?? 0) + g._count._all;
    }
    const plan = plans.get(c.userId);
    const used = 1 + active + suspended;
    const allowance = teamSeatAllowance(plan?.seats ?? []);
    const seatLimit = allowance.limit;
    return [
      {
        companyId: c.id,
        companyName: c.companyName,
        slug: c.slug,
        logo: c.logo,
        isVerifiedCompany: c.isVerified,
        integrityStatus: c.integrityStatus,
        ownerUserId: c.userId,
        ownerEmail: c.user.email,
        ownerName: nameOf(c.user),
        activeMembers: active,
        suspendedMembers: suspended,
        formerMembers: formerBy.get(c.id) ?? 0,
        pendingInvites: pendingBy.get(c.id) ?? 0,
        pendingJoinRequests: requestsBy.get(c.id) ?? 0,
        roles,
        /** The owner and every active or suspended member */
        totalSeats: used,
        ownerHasActivePlan: Boolean(plan),
        planNames: plan?.names ?? [],
        multiSeat: allowance.multiSeat,
        seatLimit,
        /** More people than the plan covers (some members wait for a seat) */
        overLimit: used > 1 && seatLimit !== null && used > seatLimit,
        lastActivityAt: lastBy.get(c.id) ?? null,
        createdAt: c.createdAt,
      },
    ];
  });

  return {
    items,
    pagination: { total, page, limit, pages: Math.ceil(total / limit) || 1 },
  };
}

/** Platform-wide team numbers for the page's summary tiles. */
export async function getTeamStats() {
  const now = new Date();
  const since = new Date(now.getTime() - 30 * 86_400_000);
  const [teams, statusGroups, roleGroups, pendingInvites, pendingRequests, recent] =
    await Promise.all([
      prisma.employerTeamMember.groupBy({
        by: ['companyId'],
        where: { status: { in: [S.ACTIVE, S.SUSPENDED] } },
      }),
      prisma.employerTeamMember.groupBy({
        by: ['status'],
        where: { status: { in: [S.ACTIVE, S.SUSPENDED] } },
        _count: { _all: true },
      }),
      prisma.employerTeamMember.groupBy({
        by: ['role'],
        where: { status: { in: [S.ACTIVE, S.SUSPENDED] } },
        _count: { _all: true },
      }),
      prisma.employerTeamMember.count({
        where: { status: S.PENDING, inviteExpiresAt: { gt: now } },
      }),
      prisma.companyJoinRequest.count({
        where: {
          status: CompanyJoinRequestStatus.PENDING,
          notifiedAt: { not: null },
          expiresAt: { gt: now },
        },
      }),
      prisma.teamActivity.groupBy({
        by: ['action'],
        where: { createdAt: { gte: since } },
        _count: { _all: true },
      }),
    ]);
  const byStatus = new Map(statusGroups.map((g) => [g.status, g._count._all]));
  const roles: Partial<Record<TeamRole, number>> = {};
  for (const g of roleGroups) {
    const role = g.role === TeamRole.OWNER ? TeamRole.ADMIN : g.role;
    roles[role] = (roles[role] ?? 0) + g._count._all;
  }
  const recentBy = new Map(recent.map((g) => [g.action, g._count._all]));
  const sent = (recentBy.get('INVITE_SENT') ?? 0) + (recentBy.get('INVITE_RESENT') ?? 0);
  const accepted = recentBy.get('INVITE_ACCEPTED') ?? 0;
  return {
    teams: teams.length,
    activeMembers: byStatus.get(S.ACTIVE) ?? 0,
    suspendedMembers: byStatus.get(S.SUSPENDED) ?? 0,
    pendingInvitations: pendingInvites,
    pendingJoinRequests: pendingRequests,
    roles,
    last30Days: {
      invitationsSent: sent,
      invitationsAccepted: accepted,
      invitationsDeclined: recentBy.get('INVITE_DECLINED') ?? 0,
      joinRequestsApproved: recentBy.get('JOIN_REQUEST_APPROVED') ?? 0,
      membersRemoved: recentBy.get('MEMBER_REMOVED') ?? 0,
      membersLeft: recentBy.get('MEMBER_LEFT') ?? 0,
      ownershipTransfers: recentBy.get('OWNERSHIP_TRANSFERRED') ?? 0,
    },
  };
}

const USER_SELECT = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  avatar: true,
  isActive: true,
  isSuspended: true,
  isEmailVerified: true,
  lastLoginAt: true,
} satisfies Prisma.UserSelect;

function isPlatformRow(data: Prisma.JsonValue | null): boolean {
  return Boolean(
    data &&
    typeof data === 'object' &&
    !Array.isArray(data) &&
    (data as { byPlatform?: unknown }).byPlatform
  );
}

/** A page of a company's team history (newest first), with who did what. */
export async function listCompanyTeamActivity(
  companyId: string,
  opts: { before?: string | null; limit?: number } = {}
) {
  const limit = Math.min(100, Math.max(1, opts.limit ?? 50));
  const rows = await prisma.teamActivity.findMany({
    where: {
      companyId,
      ...(opts.before ? { createdAt: { lt: new Date(opts.before) } } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: limit + 1,
    include: { actor: { select: { id: true, firstName: true, lastName: true, email: true } } },
  });
  const page = rows.slice(0, limit);
  const targets = await prisma.user.findMany({
    where: { id: { in: page.map((r) => r.targetUserId).filter((x): x is string => Boolean(x)) } },
    select: { id: true, firstName: true, lastName: true, email: true },
  });
  const targetById = new Map(targets.map((u) => [u.id, u]));
  return {
    items: page.map((r) => ({
      id: r.id,
      action: r.action,
      createdAt: r.createdAt,
      byPlatform: isPlatformRow(r.data),
      // Admins see which admin acted, even for the platform's changes
      actor: r.actor ? { id: r.actor.id, name: nameOf(r.actor), email: r.actor.email } : null,
      target: r.targetUserId
        ? {
            id: r.targetUserId,
            name: nameOf(targetById.get(r.targetUserId) ?? { email: r.targetEmail }),
            email: targetById.get(r.targetUserId)?.email ?? r.targetEmail,
          }
        : r.targetEmail
          ? { id: null, name: r.targetEmail, email: r.targetEmail }
          : null,
      data: r.data,
    })),
    nextBefore: rows.length > limit ? page[page.length - 1].createdAt.toISOString() : null,
  };
}

/**
 * One company's team: the owner and every member (former ones too), each
 * with role, permissions, status and whether the plan covers their seat;
 * the invitations (every state), requests to join, the company's blocks and
 * the people Hire Adda's support team keeps off the team, history, the
 * audit trail and 30 days of credit use per person.
 */
export async function getTeamDetail(companyId: string) {
  const company = await prisma.companyProfile.findUnique({
    where: { id: companyId },
    select: {
      id: true,
      userId: true,
      companyName: true,
      slug: true,
      logo: true,
      isVerified: true,
      integrityStatus: true,
      createdAt: true,
      user: { select: USER_SELECT },
    },
  });
  if (!company) throw new NotFoundError('Company not found');
  const owner = company.user;
  const ownerId = company.userId;
  if (!owner || !ownerId) {
    throw new NotFoundError('This company has no owner, so no team (an unclaimed company)');
  }

  const since = new Date(Date.now() - 30 * 86_400_000);
  const [seats, summary, joinRequests, blocks, platformBlocks, activity, ledger] =
    await Promise.all([
      prisma.employerTeamMember.findMany({
        where: { companyId },
        orderBy: [{ status: 'asc' }, { invitedAt: 'desc' }],
        include: {
          user: { select: USER_SELECT },
          invitedBy: { select: { id: true, email: true, firstName: true, lastName: true } },
        },
        take: 1000,
      }),
      seatSummary(companyId, ownerId),
      prisma.companyJoinRequest.findMany({
        where: { companyId },
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: {
          requester: { select: { id: true, email: true, firstName: true, lastName: true } },
        },
      }),
      prisma.companyTeamBlock.findMany({
        where: { companyId },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
      prisma.companyTeamPlatformBlock.findMany({
        where: { companyId },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
      listCompanyTeamActivity(companyId, { limit: 50 }),
      prisma.resourceLedger.findMany({
        where: {
          reason: 'CONSUME',
          delta: { lt: 0 },
          createdAt: { gte: since },
          entitlementResource: { entitlement: { userId: ownerId } },
        },
        select: { userId: true, delta: true, entitlementResource: { select: { unit: true } } },
      }),
    ]);
  const covered = await coveredSeatIds(companyId, ownerId, summary);

  // People named on the page: who decided, blocked, suspended or removed
  const peopleIds = new Set<string>();
  for (const s of seats) {
    if (s.suspendedById) peopleIds.add(s.suspendedById);
    if (s.revokedById) peopleIds.add(s.revokedById);
  }
  for (const r of joinRequests) if (r.decidedBy) peopleIds.add(r.decidedBy);
  for (const b of blocks) peopleIds.add(b.createdById);
  for (const b of platformBlocks) {
    peopleIds.add(b.createdById);
    if (b.userId) peopleIds.add(b.userId);
  }
  const people = await prisma.user.findMany({
    where: { id: { in: [...peopleIds] } },
    select: { id: true, email: true, firstName: true, lastName: true, role: true },
  });
  const personName = new Map(people.map((u) => [u.id, nameOf(u)]));
  // Suspensions by Hire Adda from before the flag was kept
  const admins = new Set(
    people.filter((u) => u.role === 'ADMIN' || u.role === 'SUPER_ADMIN').map((u) => u.id)
  );
  const keptOff = keptOffMatcher(platformBlocks);

  // Audit entries about this team: its seats and the company's team actions
  const audit = await prisma.auditLog.findMany({
    where: {
      OR: [
        { entity: 'EmployerTeamMember', entityId: { in: seats.map((s) => s.id) } },
        { entity: 'CompanyProfile', entityId: company.id, action: { contains: 'TEAM_' } },
      ],
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });

  const byUser = new Map<string, { perUnit: Record<string, number>; total: number }>();
  for (const e of ledger) {
    const row = byUser.get(e.userId) ?? { perUnit: {}, total: 0 };
    const consumed = Math.abs(e.delta);
    row.perUnit[e.entitlementResource.unit] =
      (row.perUnit[e.entitlementResource.unit] ?? 0) + consumed;
    row.total += consumed;
    byUser.set(e.userId, row);
  }
  const usageOf = (userId: string | null) =>
    (userId && byUser.get(userId)) || { perUnit: {}, total: 0 };

  const ownerRow = {
    id: `owner:${owner.id}`,
    userId: owner.id,
    email: owner.email,
    name: nameOf(owner),
    avatar: owner.avatar ?? null,
    role: TeamRole.OWNER,
    roleLabel: ROLE_LABEL.OWNER,
    title: null,
    status: S.ACTIVE,
    permissions: effectivePermissions({ role: TeamRole.OWNER }),
    customized: false,
    permissionGrants: [] as string[],
    permissionRevokes: [] as string[],
    source: null,
    invitedAt: null,
    joinedAt: company.createdAt,
    lastActiveAt: owner.lastLoginAt,
    invitedBy: null,
    suspendedAt: null,
    suspendedBy: null,
    suspendReason: null,
    suspendedByPlatform: false,
    revokedAt: null,
    revokedBy: null,
    removeReason: null,
    keptOff: false,
    seatCovered: true,
    account: {
      active: owner.isActive && !owner.isSuspended,
      emailVerified: owner.isEmailVerified,
      lastLoginAt: owner.lastLoginAt,
    },
    isOwner: true,
    usage30d: usageOf(owner.id),
  };

  const memberSeats = seats.filter(
    (s) =>
      s.userId !== ownerId &&
      (s.status === S.ACTIVE ||
        s.status === S.SUSPENDED ||
        (s.status === S.REVOKED && s.joinedAt !== null))
  );
  const members = memberSeats.map((s) => {
    const role = s.role === TeamRole.OWNER ? TeamRole.ADMIN : s.role;
    const gone = isGoneEmail(s.invitedEmail);
    return {
      id: s.id,
      userId: s.userId,
      email: s.user?.email ?? (gone ? '' : s.invitedEmail),
      name: s.user ? nameOf(s.user) : gone ? GONE_NAME : s.invitedEmail,
      avatar: s.user?.avatar ?? null,
      role,
      roleLabel: ROLE_LABEL[role],
      title: s.title,
      status: s.status,
      permissions: effectivePermissions({ ...s, role }),
      customized: s.permissionGrants.length > 0 || s.permissionRevokes.length > 0,
      permissionGrants: s.permissionGrants,
      permissionRevokes: s.permissionRevokes,
      source: s.source,
      invitedAt: s.invitedAt,
      joinedAt: s.joinedAt,
      lastActiveAt: s.lastActiveAt ?? s.user?.lastLoginAt ?? null,
      invitedBy: s.invitedBy ? { id: s.invitedBy.id, name: nameOf(s.invitedBy) } : null,
      suspendedAt: s.suspendedAt,
      suspendedBy: s.suspendedById ? (personName.get(s.suspendedById) ?? null) : null,
      suspendReason: s.suspendReason,
      /** Suspended by Hire Adda's support team (the company can't lift it) */
      suspendedByPlatform:
        s.status === S.SUSPENDED &&
        (s.suspendedByPlatform || Boolean(s.suspendedById && admins.has(s.suspendedById))),
      revokedAt: s.revokedAt,
      revokedBy: s.revokedById ? (personName.get(s.revokedById) ?? null) : null,
      removeReason: s.removeReason,
      /** Removed and kept off the team by Hire Adda's support team */
      keptOff: s.status === S.REVOKED && keptOff(s.userId, s.invitedEmail, s.user?.email),
      seatCovered: s.status === S.REVOKED ? null : covered === 'ALL' || covered.has(s.id),
      account: s.user
        ? {
            active: s.user.isActive && !s.user.isSuspended,
            emailVerified: s.user.isEmailVerified,
            lastLoginAt: s.user.lastLoginAt,
          }
        : null,
      isOwner: false,
      usage30d: usageOf(s.userId),
    };
  });

  type InvitationState = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | 'REVOKED';
  const now = new Date();
  const invitations = seats
    .filter(
      (s) =>
        s.status === S.PENDING ||
        s.status === S.EXPIRED ||
        s.status === S.DECLINED ||
        (s.status === S.REVOKED && s.joinedAt === null) ||
        (s.source === TeamSeatSource.INVITE && s.joinedAt !== null)
    )
    .map((s) => {
      const lapsed =
        s.status === S.PENDING && s.inviteExpiresAt !== null && s.inviteExpiresAt < now;
      const state: InvitationState =
        s.joinedAt && s.source === TeamSeatSource.INVITE
          ? 'ACCEPTED'
          : s.status === S.REVOKED
            ? 'REVOKED'
            : lapsed
              ? 'EXPIRED'
              : (s.status as 'PENDING' | 'EXPIRED' | 'DECLINED');
      const role = s.role === TeamRole.OWNER ? TeamRole.ADMIN : s.role;
      return {
        id: s.id,
        email: isGoneEmail(s.invitedEmail) ? GONE_NAME : s.invitedEmail,
        role,
        roleLabel: ROLE_LABEL[role],
        title: s.title,
        status: state,
        permissions: effectivePermissions({ ...s, role }),
        invitedAt: s.invitedAt,
        lastSentAt: s.lastSentAt ?? s.invitedAt,
        sendCount: Math.max(1, s.sendCount),
        expiresAt: s.inviteExpiresAt,
        respondedAt: s.respondedAt ?? s.joinedAt,
        declineReason: s.declineReason,
        revokedAt: s.joinedAt ? null : s.revokedAt,
        revokedBy: !s.joinedAt && s.revokedById ? (personName.get(s.revokedById) ?? null) : null,
        removeReason: s.joinedAt ? null : s.removeReason,
        invitedBy: s.invitedBy ? { id: s.invitedBy.id, name: nameOf(s.invitedBy) } : null,
      };
    })
    .sort((a, b) => b.invitedAt.getTime() - a.invitedAt.getTime());

  return {
    company: {
      id: company.id,
      userId: ownerId,
      companyName: company.companyName,
      slug: company.slug,
      logo: company.logo,
      isVerified: company.isVerified,
      integrityStatus: company.integrityStatus,
      createdAt: company.createdAt,
      user: {
        id: owner.id,
        email: owner.email,
        firstName: owner.firstName,
        lastName: owner.lastName,
        avatar: owner.avatar,
      },
    },
    seats: summary,
    members: [ownerRow, ...members],
    invitations,
    joinRequests: joinRequests.map((r) => ({
      id: r.id,
      status: r.status,
      requester: r.requester
        ? { id: r.requester.id, name: nameOf(r.requester), email: r.requester.email }
        : null,
      title: r.title,
      message: r.message,
      role: r.role,
      createdAt: r.createdAt,
      expiresAt: r.expiresAt,
      notified: r.notifiedAt !== null,
      decidedAt: r.decidedAt,
      decidedBy: r.decidedBy ? (personName.get(r.decidedBy) ?? null) : null,
      decisionNote: r.decisionNote,
    })),
    blocks: blocks.map((b) => ({
      id: b.id,
      email: b.email,
      userId: b.userId,
      reason: b.reason,
      createdAt: b.createdAt,
      createdBy: personName.get(b.createdById) ?? null,
    })),
    platformBlocks: platformBlocks.map((b) => ({
      id: b.id,
      emails: b.emails,
      userId: b.userId,
      name: b.userId ? (personName.get(b.userId) ?? null) : null,
      reason: b.reason,
      seatId: b.seatId,
      createdAt: b.createdAt,
      createdBy: personName.get(b.createdById) ?? null,
    })),
    activity,
    audit,
  };
}
