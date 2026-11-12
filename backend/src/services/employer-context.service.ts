import type { Prisma } from '@prisma/client';
import { TeamMemberStatus, TeamRole } from '@prisma/client';
import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import logger from '../config/logger';
import { AppError } from '../exceptions';
import { effectivePermissions, type TeamPermission } from '../config/team-permissions';

/**
 * The company workspace a signed-in employer works in
 * ═══════════════════════════════════════════════════════════════════════
 *
 * An employer account either owns a company (CompanyProfile.userId) or holds
 * a seat on one company's team (EmployerTeamMember, ACTIVE). Either way it
 * works in that one company: its jobs, applicants, CV credits and plan. One
 * account is in one company at a time: accepting an invitation or a request
 * to join is refused to an account with a company of its own, and a team
 * member can't create one.
 *
 * Services scope company data with `companyAccessWhere(userId)` (the owner
 * and every active member reach the same rows); routes decide what each
 * person may do with `requireTeamPermission` (middleware/team-permission.ts).
 * The person stays the actor everywhere: credits they use are recorded under
 * their own id (the company pays: entitlement.service resolveBillingUserId),
 * and jobs they post carry `createdById`.
 *
 * A team is a paid feature: a member works while the company's plan covers
 * their seat (`seatCovered`). Otherwise the seat waits (NO_SEAT) until the
 * plan is renewed or a seat is freed; only billing stays open, so a member
 * who looks after it can renew.
 */

export interface EmployerContext {
  companyId: string;
  companyName: string;
  companySlug: string | null;
  companyLogo: string | null;
  companyVerified: boolean;
  /** The company's owner: its billing account */
  ownerUserId: string;
  actorUserId: string;
  role: TeamRole;
  isOwner: boolean;
  /** The seat of a team member; null for the owner */
  seatId: string | null;
  title: string | null;
  /**
   * ACTIVE: works in the company. SUSPENDED: the company blocked the seat.
   * NO_SEAT: the company's plan doesn't cover the seat (no team seats, or
   * more people than seats); billing alone stays open.
   */
  status: 'ACTIVE' | 'SUSPENDED' | 'NO_SEAT';
  /** What the person may do now */
  permissions: TeamPermission[];
  /** What the seat's role and overrides allow while it is active */
  seatPermissions: TeamPermission[];
  joinedAt: Date | null;
}

const BILLING_PERMISSIONS: TeamPermission[] = ['billing.view', 'billing.manage'];

const COMPANY_SELECT = {
  id: true,
  companyName: true,
  slug: true,
  logo: true,
  isVerified: true,
  userId: true,
} satisfies Prisma.CompanyProfileSelect;

/**
 * The companies a user works in, as a filter: the one they own, or the one
 * they hold an active seat in. Use it wherever company data was scoped by
 * `{ userId }` (the owner's), e.g. `company: companyAccessWhere(userId)`.
 */
export function companyAccessWhere(userId: string): Prisma.CompanyProfileWhereInput {
  return {
    OR: [{ userId }, { teamMembers: { some: { userId, status: TeamMemberStatus.ACTIVE } } }],
  };
}

/** Whether the user works in this company (its owner, or an active member). */
export async function worksInCompany(
  userId: string,
  companyId: string | null | undefined
): Promise<boolean> {
  if (!companyId) return false;
  const n = await prisma.companyProfile.count({
    where: { id: companyId, ...companyAccessWhere(userId) },
  });
  return n > 0;
}

/** The company a user works in, with `select` (the owned one first). Null if none. */
export async function findAccessibleCompany<S extends Prisma.CompanyProfileSelect>(
  userId: string,
  select: S
): Promise<Prisma.CompanyProfileGetPayload<{ select: S }> | null> {
  const owned = await prisma.companyProfile.findUnique({ where: { userId }, select });
  if (owned) return owned;
  return prisma.companyProfile.findFirst({
    where: { teamMembers: { some: { userId, status: TeamMemberStatus.ACTIVE } } },
    select,
  });
}

/**
 * Who this employer is in their company: owner, or a member with a role and
 * permissions (a suspended member included, so they can be told). Null for
 * an account in no company.
 */
export async function getEmployerContext(userId: string): Promise<EmployerContext | null> {
  const owned = await prisma.companyProfile.findUnique({
    where: { userId },
    select: { ...COMPANY_SELECT, createdAt: true },
  });
  if (owned) {
    return {
      companyId: owned.id,
      companyName: owned.companyName,
      companySlug: owned.slug,
      companyLogo: owned.logo,
      companyVerified: owned.isVerified,
      ownerUserId: userId,
      actorUserId: userId,
      role: TeamRole.OWNER,
      isOwner: true,
      seatId: null,
      title: null,
      status: 'ACTIVE',
      permissions: effectivePermissions({ role: TeamRole.OWNER }),
      seatPermissions: effectivePermissions({ role: TeamRole.OWNER }),
      joinedAt: owned.createdAt,
    };
  }
  // An active seat first; a suspended one only so the member can be told
  const seat = await prisma.employerTeamMember.findFirst({
    where: {
      userId,
      status: { in: [TeamMemberStatus.ACTIVE, TeamMemberStatus.SUSPENDED] },
      company: { userId: { not: null }, mergedIntoId: null },
    },
    orderBy: [{ status: 'asc' }, { joinedAt: 'desc' }],
    select: {
      id: true,
      role: true,
      status: true,
      title: true,
      joinedAt: true,
      permissionGrants: true,
      permissionRevokes: true,
      company: { select: COMPANY_SELECT },
    },
  });
  if (!seat?.company.userId) return null;
  // A seat that says OWNER but isn't the company's owner (the owner handed
  // the company on since) works as an Admin
  const role = seat.role === TeamRole.OWNER ? TeamRole.ADMIN : seat.role;
  const seatPermissions = effectivePermissions({
    role,
    permissionGrants: seat.permissionGrants,
    permissionRevokes: seat.permissionRevokes,
  });
  const status: EmployerContext['status'] =
    seat.status !== TeamMemberStatus.ACTIVE
      ? 'SUSPENDED'
      : (await seatCovered(seat.company.id, seat.company.userId, seat.id))
        ? 'ACTIVE'
        : 'NO_SEAT';
  return {
    companyId: seat.company.id,
    companyName: seat.company.companyName,
    companySlug: seat.company.slug,
    companyLogo: seat.company.logo,
    companyVerified: seat.company.isVerified,
    ownerUserId: seat.company.userId,
    actorUserId: userId,
    role,
    isOwner: false,
    seatId: seat.id,
    title: seat.title,
    status,
    permissions:
      status === 'ACTIVE'
        ? seatPermissions
        : status === 'NO_SEAT'
          ? seatPermissions.filter((p) => BILLING_PERMISSIONS.includes(p))
          : [],
    seatPermissions,
    joinedAt: seat.joinedAt,
  };
}

/** The plan feature that gives a company team seats (CV Enterprise). */
export const MULTI_SEAT_FEATURE = 'feature.multi_seat';

/** What the seat rule reads of an active plan: its features and its resources. */
export interface SeatEntitlement {
  features: ReadonlyArray<{ key: string; included: boolean }>;
  resources: ReadonlyArray<{ unit: string; totalAllocated: number }>;
}

export interface TeamSeatAllowance {
  /** Some active plan includes team seats */
  multiSeat: boolean;
  /** Seats in all, the owner's included; null: no cap */
  limit: number | null;
}

/**
 * The team seats a company's active plans give (11 Nov 2026). Only plans
 * with team seats (`feature.multi_seat`) count:
 *   - one without a seat count gives seats without a cap (CV Enterprise as
 *     staff grant it);
 *   - otherwise the largest seat count among them, the owner's seat
 *     included. Not their sum: a renewal bought before the plan ends is
 *     active alongside it and would double the team. A count of 1 is one
 *     seat (the owner's).
 * Single-user plans (CV Lite, CV Pro: one seat each) neither cap a team nor
 * add to it. Before this, seat counts were summed across every plan and a
 * total of 1 meant no cap, so a CV Lite bought beside an Enterprise plan
 * could shrink the team.
 */
export function teamSeatAllowance(entitlements: readonly SeatEntitlement[]): TeamSeatAllowance {
  let multiSeat = false;
  let limit = 1;
  for (const ent of entitlements) {
    if (!ent.features.some((f) => f.key === MULTI_SEAT_FEATURE && f.included)) continue;
    const seats = ent.resources.find((r) => r.unit === 'SEAT');
    if (!seats) return { multiSeat: true, limit: null };
    multiSeat = true;
    limit = Math.max(limit, seats.totalAllocated);
  }
  return { multiSeat, limit: multiSeat ? limit : 1 };
}

/**
 * The member seats (not the owner's) an allowance covers: none without team
 * seats, all without a cap, else the earliest joiners, suspended members
 * included (they keep their seat).
 */
export async function membersCoveredBy(
  companyId: string,
  ownerUserId: string,
  allowance: TeamSeatAllowance
): Promise<Set<string> | 'ALL'> {
  if (!allowance.multiSeat) return new Set();
  if (allowance.limit === null) return 'ALL';
  if (allowance.limit <= 1) return new Set();
  const rows = await prisma.employerTeamMember.findMany({
    where: {
      companyId,
      status: { in: [TeamMemberStatus.ACTIVE, TeamMemberStatus.SUSPENDED] },
      userId: { not: ownerUserId },
    },
    orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
    take: allowance.limit - 1,
    select: { id: true },
  });
  return new Set(rows.map((r) => r.id));
}

/** The member seats the company's plans cover now. */
export async function coveredMemberSeats(
  companyId: string,
  ownerUserId: string
): Promise<Set<string> | 'ALL'> {
  const { getActiveEntitlementsForUser } = await import('./entitlement.service');
  const plan = await getActiveEntitlementsForUser(ownerUserId);
  return membersCoveredBy(companyId, ownerUserId, teamSeatAllowance(plan.entitlements));
}

/**
 * Whether the company's plan covers a member's seat (`teamSeatAllowance`):
 * the owner holds one seat; members hold theirs in the order they joined,
 * suspended ones included. Nothing is stored: renewing the plan, adding
 * seats or removing someone gives the seat back at once.
 */
export async function seatCovered(
  companyId: string,
  ownerUserId: string,
  seatId: string
): Promise<boolean> {
  const covered = await coveredMemberSeats(companyId, ownerUserId);
  return covered === 'ALL' || covered.has(seatId);
}

/**
 * The 403 (or 402) for a member who can't work in the company right now:
 * suspended by it, or a seat its plan doesn't cover.
 */
export function inactiveSeatError(ctx: EmployerContext): AppError {
  if (ctx.status === 'NO_SEAT') {
    return new AppError(
      `${ctx.companyName}'s plan doesn't cover your seat right now (no team seats, or more people than seats). Ask the company's owner to renew the plan, add seats or free one.`,
      402,
      'TEAM_SEAT_NOT_COVERED'
    );
  }
  return new AppError(
    `Your access to ${ctx.companyName} is suspended. Ask the company's owner or an admin to reactivate it.`,
    403,
    'TEAM_ACCESS_SUSPENDED'
  );
}

/**
 * An employer's notification settings: the owner's are the company's
 * (CompanyProfile.notificationPreferences), a team member's are their
 * seat's own. Null when none were saved (everything on).
 */
export async function employerNotificationPreferences(
  userId: string
): Promise<Record<string, unknown> | null> {
  const owned = await prisma.companyProfile.findUnique({
    where: { userId },
    select: { notificationPreferences: true },
  });
  if (owned) return (owned.notificationPreferences as Record<string, unknown> | null) ?? null;
  const seat = await prisma.employerTeamMember.findFirst({
    where: { userId, status: { in: [TeamMemberStatus.ACTIVE, TeamMemberStatus.SUSPENDED] } },
    select: { notificationPreferences: true },
  });
  return (seat?.notificationPreferences as Record<string, unknown> | null) ?? null;
}

/**
 * Whether the user works in this company right now (its owner, or a member
 * whose seat works) with `permission` when given. Unlike `worksInCompany`
 * (data scoping), a suspended seat or one the plan doesn't cover is out.
 */
export async function canWorkIn(
  userId: string,
  companyId: string | null | undefined,
  permission?: TeamPermission
): Promise<boolean> {
  if (!companyId) return false;
  const ctx = await getEmployerContext(userId);
  return Boolean(
    ctx &&
    ctx.companyId === companyId &&
    ctx.status === 'ACTIVE' &&
    (!permission || ctx.permissions.includes(permission))
  );
}

export function hasTeamPermission(ctx: EmployerContext | null, permission: TeamPermission) {
  return Boolean(ctx && ctx.status === 'ACTIVE' && ctx.permissions.includes(permission));
}

/**
 * The account whose company the request works in: the owner's id for a team
 * member (the id company data and billing are kept under), the user's own
 * otherwise.
 */
export function companyOwnerIdOf(ctx: EmployerContext | null, userId: string): string {
  return ctx?.status === 'ACTIVE' ? ctx.ownerUserId : userId;
}

const ACTIVE_TOUCH_SECONDS = 300;

/** Note that a member worked in the company (at most every 5 minutes). Never throws. */
export function touchSeatActivity(ctx: EmployerContext): void {
  if (!ctx.seatId || ctx.status !== 'ACTIVE') return;
  const seatId = ctx.seatId;
  void (async () => {
    try {
      const fresh = await redis.set(`team:active:${seatId}`, '1', 'EX', ACTIVE_TOUCH_SECONDS, 'NX');
      if (fresh !== 'OK') return;
      await prisma.employerTeamMember.update({
        where: { id: seatId },
        data: { lastActiveAt: new Date() },
      });
    } catch (err) {
      logger.debug('Seat activity not recorded', {
        seatId,
        err: err instanceof Error ? err.message : err,
      });
    }
  })();
}
