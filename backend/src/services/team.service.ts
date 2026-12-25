/**
 * Employer teams: one company, one workspace, many people
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A company's owner (CompanyProfile.userId, the account that set it up) and
 * the members of its team (EmployerTeamMember) work in the same jobs,
 * applicants, CV credits and plan (services/employer-context.service.ts).
 * What each member may do is their role's preset of team permissions plus
 * or minus the seat's own grants and revokes (config/team-permissions.ts).
 *
 *   Invitations   the company invites by email (team.invite): a PENDING seat
 *                 with a hashed link, open 7 days, resendable. The invitee
 *                 sees it on /team/accept, signs in or signs up with that
 *                 address, and accepts (ACTIVE) or declines (DECLINED). The
 *                 company can withdraw it (REVOKED).
 *   Join requests the other way round (company-join-request.service).
 *   Members       roles and permissions changed (team.manage), suspended and
 *                 reactivated, removed; a member can leave. Only the owner
 *                 makes Admins, changes an Admin, or gives or takes
 *                 team.manage and billing.manage; nobody changes their own
 *                 access or gives a permission they don't hold.
 *   Handover      the owner hands the company to an active member: the
 *                 company, its plan, credits and billing history move to
 *                 them; the previous owner stays as an Admin.
 *   Seats         a paid feature (feature.multi_seat). The largest SEAT
 *                 count among the plans with team seats caps the team (owner
 *                 included); such a plan without one is unlimited
 *                 (employer-context.service teamSeatAllowance). A member
 *                 whose seat the plan doesn't cover waits (seatCovered).
 *   Support       Hire Adda's support team can change, suspend, reactivate
 *                 and remove members, withdraw invitations and move a
 *                 company to another member (`platform*`, the super-admin
 *                 teams pages): the same rules, recorded as the platform's.
 *                 Its suspensions are lifted only by it; removing someone,
 *                 it can keep them off the team (CompanyTeamPlatformBlock):
 *                 no invitations, acceptances, requests or approvals for
 *                 them until it lifts that.
 *
 * One account is in one company: an account with a company of its own, or
 * a seat elsewhere, can't accept an invitation or be reactivated. Every
 * change is a TeamActivity row (the company's history) and an audit entry.
 */
import crypto from 'crypto';
import type { Prisma } from '@prisma/client';
import {
  CompanyIntegrityStatus,
  CompanyJoinRequestStatus,
  Role,
  TeamMemberStatus,
  TeamRole,
  TeamSeatSource,
  type EmployerTeamMember,
} from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError, NotFoundError, BadRequestError } from '../exceptions';
import { GONE_NAME, isGoneEmail } from '../account-deletion/gone-email';
import {
  ALL_TEAM_PERMISSIONS,
  ASSIGNABLE_ROLES,
  OWNER_GRANTED_PERMISSIONS,
  ROLE_DESCRIPTION,
  ROLE_LABEL,
  ROLE_PRESETS,
  TEAM_PERMISSIONS,
  effectivePermissions,
  overridesFor,
  roleWithArticle,
  type TeamPermission,
} from '../config/team-permissions';
import {
  getEmployerContext,
  inactiveSeatError,
  membersCoveredBy,
  teamSeatAllowance,
  type EmployerContext,
} from './employer-context.service';
import {
  appUrl,
  displayName,
  sendTeamEmail,
  sendTeamWhatsapp,
  teamManagers,
  tellTeamUser,
} from './team-notify';

export const INVITE_VALID_DAYS = 7;
const MAX_INVITES_PER_REQUEST = 20;
const MAX_INVITES_PER_DAY = 100;
const MAX_SENDS_PER_INVITE = 5;
const RESEND_COOLDOWN_MS = 2 * 60 * 1000;

const PERMISSION_LABEL = new Map<string, string>(TEAM_PERMISSIONS.map((p) => [p.key, p.label]));
const labelsOf = (permissions: readonly string[]) =>
  permissions.map((p) => PERMISSION_LABEL.get(p) ?? p);

const S = TeamMemberStatus;

// ── Workspace and rules ─────────────────────────────────────────────────

/** The caller's company workspace, with `permission` required (the owner holds all). */
async function workspace(userId: string, permission?: TeamPermission): Promise<EmployerContext> {
  const ctx = await getEmployerContext(userId);
  if (!ctx) {
    throw new AppError(
      'Only employers working in a registered company can do this.',
      400,
      'NO_COMPANY_PROFILE'
    );
  }
  if (ctx.status !== 'ACTIVE') throw inactiveSeatError(ctx);
  if (permission && !ctx.permissions.includes(permission)) {
    throw new AppError(
      `Your role at ${ctx.companyName} doesn't include "${PERMISSION_LABEL.get(permission) ?? permission}". Ask the company's owner or an admin if you need it.`,
      403,
      'TEAM_PERMISSION_DENIED'
    );
  }
  return ctx;
}

/**
 * Resolve the company a user manages, for older callers: `{ company, role }`.
 * The company's `userId` is its owner. Throws for someone in no company.
 */
export async function getManagedCompany(userId: string): Promise<{
  company: { id: string; companyName: string; userId: string };
  role: TeamRole;
  permissions: TeamPermission[];
}> {
  const ctx = await workspace(userId);
  return {
    company: { id: ctx.companyId, companyName: ctx.companyName, userId: ctx.ownerUserId },
    role: ctx.role,
    permissions: ctx.permissions,
  };
}

/** Older callers: whether a role runs the team (OWNER, ADMIN). New code checks permissions. */
export function canManageTeam(role: TeamRole): boolean {
  return role === TeamRole.OWNER || role === TeamRole.ADMIN;
}

function forbidden(message: string): AppError {
  return new AppError(message, 403, 'TEAM_RBAC_FORBIDDEN');
}

/** Whether the actor may change this seat at all (not themselves, not the owner, an Admin only by the owner). */
function assertCanManageSeat(
  ctx: EmployerContext,
  seat: { userId: string | null; role: TeamRole; invitedEmail: string }
): void {
  if (seat.userId && seat.userId === ctx.actorUserId) {
    throw forbidden("You can't change your own access. Ask the company's owner or another admin.");
  }
  if (seat.userId && seat.userId === ctx.ownerUserId) {
    throw forbidden("The owner's access can't be changed. They can hand the company over instead.");
  }
  if ((seat.role === TeamRole.ADMIN || seat.role === TeamRole.OWNER) && !ctx.isOwner) {
    throw forbidden('Only the company owner can change an Admin.');
  }
}

/**
 * Whether the actor may give `role` with `permissions` (the effective set),
 * starting from `previous` (none for a new seat): only the owner makes
 * Admins or moves team.manage and billing.manage, and nobody gives what they
 * don't hold themselves.
 */
function assertCanGive(
  ctx: EmployerContext,
  role: TeamRole,
  permissions: TeamPermission[],
  previous: TeamPermission[] = []
): void {
  if (!ASSIGNABLE_ROLES.includes(role)) {
    throw new BadRequestError('Pick one of the team roles. The owner is changed by a handover.');
  }
  if (ctx.isOwner) return;
  if (role === TeamRole.ADMIN) throw forbidden('Only the company owner can make someone an Admin.');
  const added = permissions.filter((p) => !previous.includes(p));
  const removed = previous.filter((p) => !permissions.includes(p));
  const ownerOnly = [...added, ...removed].find((p) => OWNER_GRANTED_PERMISSIONS.includes(p));
  if (ownerOnly) {
    throw forbidden(
      `Only the company owner can give or take "${PERMISSION_LABEL.get(ownerOnly) ?? ownerOnly}".`
    );
  }
  const notHeld = added.find((p) => !ctx.permissions.includes(p));
  if (notHeld) {
    throw forbidden(
      `You can't give "${PERMISSION_LABEL.get(notHeld) ?? notHeld}": your own role doesn't include it.`
    );
  }
}

/** The role's preset, or the explicit set picked for it. */
function permissionsFor(role: TeamRole, picked: readonly string[] | null | undefined) {
  if (picked === null || picked === undefined) {
    return {
      permissions: effectivePermissions({ role }),
      overrides: { permissionGrants: [], permissionRevokes: [] } as ReturnType<typeof overridesFor>,
    };
  }
  const overrides = overridesFor(role, picked);
  return { permissions: effectivePermissions({ role, ...overrides }), overrides };
}

// ── Seats and the plan ──────────────────────────────────────────────────

export interface SeatSummary {
  /** The owner and every active or suspended member */
  used: number;
  /** Open invitations (they take a seat once accepted) */
  pendingInvites: number;
  /** null: no cap */
  limit: number | null;
  /** The plan includes team seats at all */
  multiSeat: boolean;
}

export async function seatSummary(companyId: string, ownerUserId: string): Promise<SeatSummary> {
  const { getActiveEntitlementsForUser } = await import('./entitlement.service');
  const [members, pendingInvites, plan] = await Promise.all([
    prisma.employerTeamMember.count({
      where: {
        companyId,
        status: { in: [S.ACTIVE, S.SUSPENDED] },
        OR: [{ userId: null }, { userId: { not: ownerUserId } }],
      },
    }),
    prisma.employerTeamMember.count({
      where: { companyId, status: S.PENDING, inviteExpiresAt: { gt: new Date() } },
    }),
    getActiveEntitlementsForUser(ownerUserId),
  ]);
  const allowance = teamSeatAllowance(plan.entitlements);
  return {
    used: members + 1,
    pendingInvites,
    limit: allowance.limit,
    multiSeat: allowance.multiSeat,
  };
}

/**
 * The member seats the plan covers (employer-context.service seatCovered,
 * for a whole team at once): all of them when the plan has no cap, none
 * without team seats, else the earliest joiners (suspended ones keep theirs).
 */
export async function coveredSeatIds(
  companyId: string,
  ownerUserId: string,
  summary: SeatSummary
): Promise<Set<string> | 'ALL'> {
  return membersCoveredBy(companyId, ownerUserId, {
    multiSeat: summary.multiSeat,
    limit: summary.limit,
  });
}

function assertMultiSeat(summary: SeatSummary): void {
  if (!summary.multiSeat) {
    throw new AppError(
      "The company's plan doesn't include team seats. Upgrade the plan to add people to the team.",
      402,
      'PLAN_FEATURE_REQUIRED'
    );
  }
}

/** `extra` more seats fit under the plan's cap (invitations count, as they become seats). */
function assertSeatsFree(summary: SeatSummary, extra: number): void {
  if (summary.limit === null) return;
  const free = summary.limit - summary.used - summary.pendingInvites;
  if (free < extra) {
    throw new AppError(
      summary.limit <= 1
        ? "The company's plan has one seat, the owner's. Add seats to the plan to invite people."
        : free <= 0
          ? `All ${summary.limit} seats on the company's plan are taken (open invitations count). Withdraw an invitation, remove a member or add seats to the plan.`
          : `Only ${free} seat${free === 1 ? '' : 's'} left on the company's plan (open invitations count).`,
      409,
      'SEAT_LIMIT_REACHED'
    );
  }
}

/**
 * For other services adding someone to a team (join requests): check that
 * the actor may give this role and these permissions, that the plan has
 * team seats and one more seat is free, and that the person may take it.
 */
export async function prepareSeat(args: {
  actorUserId: string;
  role: TeamRole | null | undefined;
  permissions?: string[] | null;
  joinerUserId: string;
}): Promise<{
  ctx: EmployerContext;
  role: TeamRole;
  permissions: TeamPermission[];
  overrides: ReturnType<typeof overridesFor>;
}> {
  const ctx = await workspace(args.actorUserId, 'team.invite');
  await assertCompanyCanGrow(ctx.companyId);
  const role = args.role && args.role !== TeamRole.OWNER ? args.role : TeamRole.RECRUITER;
  const { permissions, overrides } = permissionsFor(role, args.permissions);
  assertCanGive(ctx, role, permissions);
  const summary = await seatSummary(ctx.companyId, ctx.ownerUserId);
  assertMultiSeat(summary);
  assertSeatsFree(summary, 1);
  const joiner = await assertCanTakeSeat(args.joinerUserId, ctx.companyId);
  await assertNotKeptOff(ctx.companyId, { userId: joiner.id, email: joiner.email });
  return { ctx, role, permissions, overrides };
}

/**
 * A restricted company (Company Integrity) adds nobody to its team until the
 * restriction is lifted: no invitations, approvals or acceptances. Nor does
 * one whose owner's account is being deleted: a member would stop the
 * deletion, and lose the company with it.
 */
async function assertCompanyCanGrow(companyId: string, forInvitee = false): Promise<void> {
  const company = await prisma.companyProfile.findUnique({
    where: { id: companyId },
    select: {
      companyName: true,
      integrityStatus: true,
      user: { select: { deletionRequestedAt: true } },
    },
  });
  if (company?.user?.deletionRequestedAt) {
    throw new AppError(
      forInvitee
        ? `${company.companyName} is closing its account, so nobody can join its team.`
        : 'The owner’s account is being deleted, so nobody can join the team. Keep the account (Settings) first.',
      409,
      'ACCOUNT_DELETION_PENDING'
    );
  }
  if (company?.integrityStatus === CompanyIntegrityStatus.RESTRICTED) {
    throw new AppError(
      forInvitee
        ? `${company.companyName} can't add people to its team right now. Ask them about it, or write to support@hireadda.in.`
        : "Your company is restricted, so it can't add people to its team. Write to support@hireadda.in to resolve it.",
      403,
      'COMPANY_RESTRICTED'
    );
  }
}

/** The caller's workspace for answering requests to join (team.invite). */
export async function invitingWorkspace(userId: string): Promise<EmployerContext> {
  return workspace(userId, 'team.invite');
}

// ── Kept off by Hire Adda ───────────────────────────────────────────────

/**
 * Hire Adda's support team's block on someone joining this company's team
 * (matched by account or address), if there is one.
 */
export async function platformBlockFor(
  companyId: string,
  who: { userId?: string | null; email?: string | null }
) {
  const email = who.email?.trim().toLowerCase() || null;
  if (!who.userId && !email) return null;
  return prisma.companyTeamPlatformBlock.findFirst({
    where: {
      companyId,
      OR: [
        ...(who.userId ? [{ userId: who.userId }] : []),
        ...(email ? [{ emails: { has: email } }] : []),
      ],
    },
  });
}

/** For lists: whether a person (account or any of their addresses) is among these blocks. */
export function keptOffMatcher(blocks: Array<{ userId: string | null; emails: string[] }>) {
  const users = new Set(blocks.map((b) => b.userId).filter((x): x is string => Boolean(x)));
  const emails = new Set(blocks.flatMap((b) => b.emails));
  return (userId: string | null | undefined, ...addresses: Array<string | null | undefined>) =>
    Boolean(
      (userId && users.has(userId)) ||
      addresses.some((a) => a && emails.has(a.trim().toLowerCase()))
    );
}

/**
 * Refuse a seat to someone Hire Adda's support team keeps off this team.
 * `joiningCompany`: the company's name, when the person joining is told.
 */
async function assertNotKeptOff(
  companyId: string,
  who: { userId?: string | null; email?: string | null },
  joiningCompany?: string
): Promise<void> {
  if (!(await platformBlockFor(companyId, who))) return;
  throw new AppError(
    joiningCompany
      ? `Hire Adda's support team removed you from ${joiningCompany}'s team, so you can't join it again. Write to support@hireadda.in if you think that's a mistake.`
      : "Hire Adda's support team removed this person from your team and keeps them off it. Write to support@hireadda.in if you think that's a mistake.",
    403,
    'TEAM_PLATFORM_BLOCK'
  );
}

// ── History ─────────────────────────────────────────────────────────────

export type TeamActivityAction =
  | 'INVITE_SENT'
  | 'INVITE_RESENT'
  | 'INVITE_REVOKED'
  | 'INVITE_ACCEPTED'
  | 'INVITE_DECLINED'
  | 'INVITE_UPDATED'
  | 'JOIN_REQUEST_APPROVED'
  | 'JOIN_REQUEST_DECLINED'
  | 'REQUESTER_BLOCKED'
  | 'REQUESTER_UNBLOCKED'
  | 'MEMBER_ACCESS_CHANGED'
  | 'MEMBER_SUSPENDED'
  | 'MEMBER_REACTIVATED'
  | 'MEMBER_REMOVED'
  | 'MEMBER_LEFT'
  | 'OWNERSHIP_TRANSFERRED'
  /** Hire Adda's support team lets someone it kept off the team be added again */
  | 'PLATFORM_BLOCK_LIFTED';

const AUDIT_ACTION: Record<TeamActivityAction, string> = {
  INVITE_SENT: 'TEAM_INVITE_SENT',
  INVITE_RESENT: 'TEAM_INVITE_RESENT',
  INVITE_REVOKED: 'TEAM_INVITE_REVOKED',
  INVITE_ACCEPTED: 'TEAM_INVITE_ACCEPTED',
  INVITE_DECLINED: 'TEAM_INVITE_DECLINED',
  INVITE_UPDATED: 'TEAM_INVITE_UPDATED',
  JOIN_REQUEST_APPROVED: 'COMPANY_JOIN_REQUEST_APPROVED',
  JOIN_REQUEST_DECLINED: 'COMPANY_JOIN_REQUEST_DECLINED',
  REQUESTER_BLOCKED: 'TEAM_REQUESTER_BLOCKED',
  REQUESTER_UNBLOCKED: 'TEAM_REQUESTER_UNBLOCKED',
  MEMBER_ACCESS_CHANGED: 'TEAM_ROLE_CHANGED',
  MEMBER_SUSPENDED: 'TEAM_MEMBER_SUSPENDED',
  MEMBER_REACTIVATED: 'TEAM_MEMBER_REACTIVATED',
  MEMBER_REMOVED: 'TEAM_MEMBER_REMOVED',
  MEMBER_LEFT: 'TEAM_MEMBER_LEFT',
  OWNERSHIP_TRANSFERRED: 'TEAM_OWNERSHIP_TRANSFERRED',
  PLATFORM_BLOCK_LIFTED: 'TEAM_PLATFORM_BLOCK_LIFTED',
};

/** Where a support action came from, for its audit entry. */
export interface RequestMeta {
  ip?: string | null;
  userAgent?: string | null;
}

/**
 * The audit action for a team change: TEAM_* for the company's people,
 * SUPER_ADMIN_TEAM_* when Hire Adda's support team made it.
 */
function auditActionFor(action: TeamActivityAction, platform: boolean): string {
  if (!platform) return AUDIT_ACTION[action];
  if (action === 'MEMBER_REMOVED') return 'SUPER_ADMIN_TEAM_FORCE_REVOKE';
  return `SUPER_ADMIN_${AUDIT_ACTION[action]}`;
}

/** A row in the company's team history, and the audit copy. Never throws. */
export async function recordTeamActivity(args: {
  companyId: string;
  actorUserId: string | null;
  action: TeamActivityAction;
  seatId?: string | null;
  targetUserId?: string | null;
  targetEmail?: string | null;
  data?: Record<string, unknown>;
  /** Hire Adda's support team did it (the history shows the platform, not the admin) */
  platform?: boolean;
  request?: RequestMeta | null;
}): Promise<void> {
  const data = args.platform ? { ...(args.data ?? {}), byPlatform: true } : args.data;
  try {
    await prisma.teamActivity.create({
      data: {
        companyId: args.companyId,
        actorUserId: args.actorUserId,
        action: args.action,
        seatId: args.seatId ?? null,
        targetUserId: args.targetUserId ?? null,
        targetEmail: args.targetEmail ?? null,
        data: (data ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });
  } catch (err) {
    logger.warn(`Team activity not recorded: ${args.action}`, {
      err: err instanceof Error ? err.message : err,
    });
  }
  if (!args.actorUserId) return;
  try {
    const { AuditService } = await import('./audit.service');
    await AuditService.log({
      action: auditActionFor(args.action, Boolean(args.platform)),
      entity: args.seatId ? 'EmployerTeamMember' : 'CompanyProfile',
      entityId: args.seatId ?? args.companyId,
      performedBy: args.actorUserId,
      details: {
        companyId: args.companyId,
        targetUserId: args.targetUserId ?? null,
        targetEmail: args.targetEmail ?? null,
        ...(data ?? {}),
      },
      ipAddress: args.request?.ip ?? undefined,
      userAgent: args.request?.userAgent ?? undefined,
    });
  } catch (err) {
    logger.warn(`Team audit not written: ${args.action}`, {
      err: err instanceof Error ? err.message : err,
    });
  }
}

// ── Invitation links ────────────────────────────────────────────────────

export function hashInviteToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

function newInviteToken(): { raw: string; hash: string } {
  const raw = crypto.randomBytes(24).toString('hex');
  return { raw, hash: hashInviteToken(raw) };
}

export function inviteUrl(token: string): string {
  return appUrl(`/team/accept?token=${token}`);
}

/** The seat behind an invitation link (hashed, or a link sent before hashing). */
async function seatByToken(token: string) {
  const clean = token.trim();
  if (!/^[a-f0-9]{16,128}$/i.test(clean)) return null;
  const hashed = await prisma.employerTeamMember.findUnique({
    where: { inviteTokenHash: hashInviteToken(clean) },
  });
  return hashed ?? prisma.employerTeamMember.findUnique({ where: { inviteToken: clean } });
}

function isExpired(seat: { status: TeamMemberStatus; inviteExpiresAt: Date | null }): boolean {
  return (
    seat.status === S.PENDING && Boolean(seat.inviteExpiresAt && seat.inviteExpiresAt < new Date())
  );
}

/** Lapse invitations past their date (read paths call this; it is idempotent). */
async function expireStaleInvites(companyId?: string): Promise<void> {
  await prisma.employerTeamMember
    .updateMany({
      where: {
        ...(companyId ? { companyId } : {}),
        status: S.PENDING,
        inviteExpiresAt: { lt: new Date() },
      },
      // The hash stays: the link then shows the invitation lapsed
      data: { status: S.EXPIRED, inviteToken: null },
    })
    .catch(() => {});
}

async function sendInvitation(args: {
  ctx: EmployerContext;
  email: string;
  role: TeamRole;
  permissions: TeamPermission[];
  title: string | null;
  message: string | null;
  token: string;
}): Promise<void> {
  const inviter = await prisma.user.findUnique({
    where: { id: args.ctx.actorUserId },
    select: { firstName: true, lastName: true, email: true },
  });
  const url = inviteUrl(args.token);
  const { teamInviteEmail } = await import('../templates/email/team');
  await sendTeamEmail(
    args.email,
    teamInviteEmail({
      companyName: args.ctx.companyName,
      inviterName: displayName(inviter),
      role: args.role,
      acceptUrl: url,
      expiresInDays: INVITE_VALID_DAYS,
      title: args.title,
      message: args.message,
      permissionLabels: labelsOf(args.permissions),
    })
  );
  // Someone with an account also hears in-app (and on WhatsApp, as they allow)
  const invitee = await prisma.user.findUnique({
    where: { email: args.email },
    select: { id: true },
  });
  if (invitee) {
    await tellTeamUser({
      userId: invitee.id,
      title: `${args.ctx.companyName} invited you to its team`,
      message: `${displayName(inviter)} invited you as ${roleWithArticle(args.role)}.`,
      link: `/team/accept?token=${args.token}`,
      metadata: { companyId: args.ctx.companyId },
      push: true,
    });
    await sendTeamWhatsapp(
      invitee.id,
      async () => {
        const { teamInviteWhatsapp } = await import('../templates/whatsapp');
        return teamInviteWhatsapp(args.ctx.companyName, roleWithArticle(args.role), url);
      },
      'sendInvitation'
    );
  }
}

// ── Reading ─────────────────────────────────────────────────────────────

/** The permission catalog and the roles, for the team pages. */
export function getTeamCatalog() {
  return {
    permissions: TEAM_PERMISSIONS,
    ownerGranted: OWNER_GRANTED_PERMISSIONS,
    roles: [TeamRole.OWNER, ...ASSIGNABLE_ROLES].map((role) => ({
      role,
      label: ROLE_LABEL[role],
      description: ROLE_DESCRIPTION[role],
      permissions: ROLE_PRESETS[role],
      assignable: role !== TeamRole.OWNER,
    })),
  };
}

/**
 * The caller's own place: their company, role, permissions and status (a
 * suspended member included), with the team's numbers when they may see
 * them; and, for someone in no company, the invitations waiting for them.
 */
export async function getMyTeam(userId: string) {
  const ctx = await getEmployerContext(userId);
  if (!ctx) {
    return { context: null, invitations: await myInvitations(userId) };
  }
  const active = ctx.status === 'ACTIVE';
  const can = (p: TeamPermission) => active && ctx.permissions.includes(p);
  // Why a member's seat waits: the plan has no team seats, or more people than seats
  const seatIssue =
    ctx.status === 'NO_SEAT'
      ? await seatSummary(ctx.companyId, ctx.ownerUserId).then((summary) => ({
          reason: summary.multiSeat ? ('OVER_LIMIT' as const) : ('NO_TEAM_PLAN' as const),
          limit: summary.limit,
          used: summary.used,
        }))
      : null;
  const [seats, pendingJoinRequests, pendingInvites] = await Promise.all([
    can('team.view') ? seatSummary(ctx.companyId, ctx.ownerUserId) : null,
    can('team.invite')
      ? prisma.companyJoinRequest.count({
          where: {
            companyId: ctx.companyId,
            status: CompanyJoinRequestStatus.PENDING,
            notifiedAt: { not: null },
            expiresAt: { gt: new Date() },
          },
        })
      : 0,
    can('team.invite')
      ? prisma.employerTeamMember.count({
          where: {
            companyId: ctx.companyId,
            status: S.PENDING,
            inviteExpiresAt: { gt: new Date() },
          },
        })
      : 0,
  ]);
  return {
    context: {
      company: {
        id: ctx.companyId,
        name: ctx.companyName,
        slug: ctx.companySlug,
        logo: ctx.companyLogo,
        verified: ctx.companyVerified,
      },
      role: ctx.role,
      roleLabel: ROLE_LABEL[ctx.role],
      isOwner: ctx.isOwner,
      title: ctx.title,
      status: ctx.status,
      permissions: ctx.permissions,
      seatPermissions: ctx.seatPermissions,
      seatId: ctx.seatId,
      joinedAt: ctx.joinedAt,
    },
    seatIssue,
    seats,
    pending: { joinRequests: pendingJoinRequests, invitations: pendingInvites },
    invitations: [],
  };
}

const MEMBER_USER_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  avatar: true,
  isActive: true,
  isSuspended: true,
  lastLoginAt: true,
} satisfies Prisma.UserSelect;

/**
 * The team: the owner and every active or suspended member (former members
 * too, when asked), with what each may do and what the viewer may do to
 * them. Open invitations are on the requests page.
 */
export async function listTeamMembers(userId: string, opts: { includeFormer?: boolean } = {}) {
  const ctx = await workspace(userId, 'team.view');
  const [owner, seats, summary] = await Promise.all([
    prisma.user.findUnique({ where: { id: ctx.ownerUserId }, select: MEMBER_USER_SELECT }),
    prisma.employerTeamMember.findMany({
      where: {
        companyId: ctx.companyId,
        OR: [
          { status: { in: [S.ACTIVE, S.SUSPENDED] } },
          ...(opts.includeFormer ? [{ status: S.REVOKED, joinedAt: { not: null } }] : []),
        ],
      },
      include: {
        user: { select: MEMBER_USER_SELECT },
        invitedBy: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
      orderBy: [{ status: 'asc' }, { joinedAt: 'asc' }],
    }),
    seatSummary(ctx.companyId, ctx.ownerUserId),
  ]);
  const canManage = ctx.permissions.includes('team.manage');
  const [company, covered, platformHolds, platformBlocks] = await Promise.all([
    prisma.companyProfile.findUnique({
      where: { id: ctx.companyId },
      select: { createdAt: true },
    }),
    coveredSeatIds(ctx.companyId, ctx.ownerUserId, summary),
    // Suspensions from before the flag was kept (or by a pod without it)
    suspendedByPlatform(
      seats
        .filter((x) => x.status === S.SUSPENDED && !x.suspendedByPlatform)
        .map((x) => x.suspendedById)
    ),
    opts.includeFormer
      ? prisma.companyTeamPlatformBlock.findMany({
          where: { companyId: ctx.companyId },
          select: { userId: true, emails: true },
        })
      : [],
  ]);
  const keptOff = keptOffMatcher(platformBlocks);

  const members = seats
    .filter((s) => s.userId !== ctx.ownerUserId)
    .map((s) => {
      const role = s.role === TeamRole.OWNER ? TeamRole.ADMIN : s.role;
      const permissions = effectivePermissions({ ...s, role });
      const isYou = s.userId === ctx.actorUserId;
      const gone = isGoneEmail(s.invitedEmail);
      const platformHold =
        s.status === S.SUSPENDED &&
        (s.suspendedByPlatform || Boolean(s.suspendedById && platformHolds.has(s.suspendedById)));
      const managed =
        canManage &&
        !isYou &&
        s.status !== S.REVOKED &&
        (ctx.isOwner || (role !== TeamRole.ADMIN && s.role !== TeamRole.OWNER));
      return {
        id: s.id,
        userId: s.userId,
        name: s.user ? displayName(s.user) : gone ? GONE_NAME : s.invitedEmail,
        email: s.user?.email ?? (gone ? '' : s.invitedEmail),
        avatar: s.user?.avatar ?? null,
        role,
        roleLabel: ROLE_LABEL[role],
        title: s.title,
        status: s.status,
        permissions,
        customized: s.permissionGrants.length > 0 || s.permissionRevokes.length > 0,
        source: s.source,
        joinedAt: s.joinedAt,
        lastActiveAt: s.lastActiveAt ?? s.user?.lastLoginAt ?? null,
        invitedBy: s.invitedBy ? { id: s.invitedBy.id, name: displayName(s.invitedBy) } : null,
        suspendedAt: s.suspendedAt,
        suspendReason: s.suspendReason,
        /** Suspended by Hire Adda's support team: only it can lift it */
        suspendedByPlatform: platformHold,
        revokedAt: s.revokedAt,
        removeReason: s.removeReason,
        /** Removed by Hire Adda's support team, which keeps them off the team */
        keptOffByPlatform:
          s.status === S.REVOKED && keptOff(s.userId, s.invitedEmail, s.user?.email),
        accountActive: Boolean(s.user?.isActive && !s.user?.isSuspended),
        /** The plan covers the seat (else the member waits for a seat) */
        seatCovered: s.status === S.REVOKED ? null : covered === 'ALL' || covered.has(s.id),
        isOwner: false,
        isYou,
        can: {
          edit: managed,
          suspend: managed && s.status === S.ACTIVE,
          reactivate: managed && s.status === S.SUSPENDED && !platformHold,
          remove: managed,
          makeOwner: ctx.isOwner && s.status === S.ACTIVE && !isYou,
        },
      };
    });

  const ownerRow = owner
    ? {
        id: `owner:${owner.id}`,
        userId: owner.id,
        name: displayName(owner),
        email: owner.email,
        avatar: owner.avatar,
        role: TeamRole.OWNER,
        roleLabel: ROLE_LABEL.OWNER,
        title: null,
        status: S.ACTIVE,
        permissions: effectivePermissions({ role: TeamRole.OWNER }),
        customized: false,
        source: null,
        joinedAt: company?.createdAt ?? null,
        lastActiveAt: owner.lastLoginAt,
        invitedBy: null,
        suspendedAt: null,
        suspendReason: null,
        suspendedByPlatform: false,
        revokedAt: null,
        removeReason: null,
        keptOffByPlatform: false,
        accountActive: owner.isActive && !owner.isSuspended,
        seatCovered: true,
        isOwner: true,
        isYou: owner.id === ctx.actorUserId,
        can: { edit: false, suspend: false, reactivate: false, remove: false, makeOwner: false },
      }
    : null;

  return {
    company: { id: ctx.companyId, companyName: ctx.companyName, userId: ctx.ownerUserId },
    viewer: {
      role: ctx.role,
      isOwner: ctx.isOwner,
      permissions: ctx.permissions,
      canInvite: ctx.permissions.includes('team.invite'),
      canManage,
    },
    // Older clients
    viewerRole: ctx.role,
    canManage,
    seats: summary,
    members: [...(ownerRow ? [ownerRow] : []), ...members],
  };
}

/** Invitations the company sent, with where each stands. */
export async function listInvitations(
  userId: string,
  opts: { status?: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | 'REVOKED' } = {}
) {
  const ctx = await workspace(userId, 'team.invite');
  await expireStaleInvites(ctx.companyId);
  const since = new Date(Date.now() - 180 * 86_400_000);
  const rows = await prisma.employerTeamMember.findMany({
    where: {
      companyId: ctx.companyId,
      invitedAt: { gte: since },
      OR: [
        { status: { in: [S.PENDING, S.EXPIRED, S.DECLINED] } },
        // Withdrawn before it was ever accepted
        { status: S.REVOKED, joinedAt: null },
        // Accepted invitations (the seat came from one)
        { source: TeamSeatSource.INVITE, joinedAt: { not: null } },
      ],
    },
    include: {
      invitedBy: { select: { id: true, firstName: true, lastName: true, email: true } },
      user: { select: { id: true, firstName: true, lastName: true, email: true } },
    },
    orderBy: { invitedAt: 'desc' },
    take: 300,
  });
  const revokers = await prisma.user.findMany({
    where: {
      id: { in: rows.map((r) => r.revokedById).filter((x): x is string => Boolean(x)) },
    },
    select: { id: true, firstName: true, lastName: true, email: true },
  });
  const byId = new Map(revokers.map((u) => [u.id, u]));
  type InvitationState = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | 'REVOKED';
  const items = rows.map((r) => {
    const state: InvitationState =
      r.joinedAt && r.source === TeamSeatSource.INVITE
        ? 'ACCEPTED'
        : r.status === S.REVOKED
          ? 'REVOKED'
          : (r.status as 'PENDING' | 'EXPIRED' | 'DECLINED');
    const role = r.role === TeamRole.OWNER ? TeamRole.ADMIN : r.role;
    return {
      id: r.id,
      email: isGoneEmail(r.invitedEmail) ? GONE_NAME : r.invitedEmail,
      role,
      roleLabel: ROLE_LABEL[role],
      title: r.title,
      message: r.inviteMessage,
      status: state,
      permissions: effectivePermissions({ ...r, role }),
      customized: r.permissionGrants.length > 0 || r.permissionRevokes.length > 0,
      invitedAt: r.invitedAt,
      lastSentAt: r.lastSentAt ?? r.invitedAt,
      sendCount: Math.max(1, r.sendCount),
      expiresAt: r.inviteExpiresAt,
      respondedAt: r.respondedAt ?? r.joinedAt,
      declineReason: r.declineReason,
      revokedAt: r.joinedAt ? null : r.revokedAt,
      revokedBy: r.revokedById && !r.joinedAt ? displayName(byId.get(r.revokedById) ?? null) : null,
      invitedBy: r.invitedBy ? { id: r.invitedBy.id, name: displayName(r.invitedBy) } : null,
      member: r.user ? { id: r.user.id, name: displayName(r.user) } : null,
      can: {
        resend:
          (state === 'PENDING' || state === 'EXPIRED') &&
          Math.max(1, r.sendCount) < MAX_SENDS_PER_INVITE,
        revoke: state === 'PENDING',
        edit: state === 'PENDING' && (ctx.isOwner || role !== TeamRole.ADMIN),
      },
    };
  });
  const counts: Record<InvitationState, number> = {
    PENDING: 0,
    ACCEPTED: 0,
    DECLINED: 0,
    EXPIRED: 0,
    REVOKED: 0,
  };
  for (const i of items) counts[i.status] += 1;
  return {
    items: opts.status ? items.filter((i) => i.status === opts.status) : items,
    counts,
    seats: await seatSummary(ctx.companyId, ctx.ownerUserId),
  };
}

const PLATFORM_NAME = "Hire Adda's support team";

function isPlatformRow(data: Prisma.JsonValue | null): boolean {
  return Boolean(
    data &&
    typeof data === 'object' &&
    !Array.isArray(data) &&
    (data as { byPlatform?: unknown }).byPlatform
  );
}

/** The company's team history, newest first. */
export async function listTeamActivity(
  userId: string,
  opts: {
    before?: string | null;
    limit?: number;
    action?: string | null;
    /** One member's or invitation's history */
    seatId?: string | null;
  } = {}
) {
  const ctx = await workspace(userId, 'team.view');
  const limit = Math.min(100, Math.max(1, opts.limit ?? 50));
  // A seat's history: its rows, and (for a member) what they did themselves
  const seat = opts.seatId
    ? await prisma.employerTeamMember.findFirst({
        where: { id: opts.seatId, companyId: ctx.companyId },
        select: { id: true, userId: true },
      })
    : null;
  if (opts.seatId && !seat) throw new NotFoundError('Team member or invitation not found');
  const rows = await prisma.teamActivity.findMany({
    where: {
      companyId: ctx.companyId,
      ...(opts.action ? { action: opts.action } : {}),
      ...(seat
        ? {
            OR: [
              { seatId: seat.id },
              ...(seat.userId ? [{ targetUserId: seat.userId }, { actorUserId: seat.userId }] : []),
            ],
          }
        : {}),
      ...(opts.before ? { createdAt: { lt: new Date(opts.before) } } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: limit + 1,
    include: { actor: { select: { id: true, firstName: true, lastName: true, email: true } } },
  });
  const targets = await prisma.user.findMany({
    where: {
      id: { in: rows.map((r) => r.targetUserId).filter((x): x is string => Boolean(x)) },
    },
    select: { id: true, firstName: true, lastName: true, email: true },
  });
  const targetById = new Map(targets.map((u) => [u.id, u]));
  const page = rows.slice(0, limit);
  return {
    items: page.map((r) => ({
      id: r.id,
      action: r.action,
      createdAt: r.createdAt,
      // Hire Adda's support team shows as the platform, not the admin
      actor: isPlatformRow(r.data)
        ? { id: null, name: PLATFORM_NAME, platform: true }
        : r.actor
          ? { id: r.actor.id, name: displayName(r.actor), platform: false }
          : null,
      target: r.targetUserId
        ? {
            id: r.targetUserId,
            name: displayName(targetById.get(r.targetUserId) ?? { email: r.targetEmail }),
          }
        : r.targetEmail
          ? { id: null, name: r.targetEmail }
          : null,
      data: r.data,
    })),
    nextBefore: rows.length > limit ? page[page.length - 1].createdAt.toISOString() : null,
  };
}

/**
 * Per-member credit use over the past N days: who is drawing on the
 * company's pool (owner and members; the ledger records the person).
 */
export async function getTeamUsage(
  userId: string,
  daysBack = 30
): Promise<{
  windowDays: number;
  rows: Array<{
    userId: string;
    name: string;
    email: string;
    isOwner: boolean;
    role: TeamRole;
    perUnit: Record<string, number>;
    total: number;
  }>;
}> {
  const ctx = await workspace(userId, 'team.view');
  if (!ctx.permissions.includes('team.manage') && !ctx.permissions.includes('billing.view')) {
    throw new AppError(
      'Team usage is for people who manage the team or see billing.',
      403,
      'TEAM_PERMISSION_DENIED'
    );
  }
  const since = new Date(Date.now() - daysBack * 86_400_000);
  const billingUserId = ctx.ownerUserId;
  const [seatRows, owner, ledger] = await Promise.all([
    prisma.employerTeamMember.findMany({
      where: {
        companyId: ctx.companyId,
        status: { in: [S.ACTIVE, S.SUSPENDED, S.REVOKED] },
        userId: { not: null },
      },
      select: {
        userId: true,
        role: true,
        user: { select: { firstName: true, lastName: true, email: true } },
      },
    }),
    prisma.user.findUnique({
      where: { id: billingUserId },
      select: { firstName: true, lastName: true, email: true },
    }),
    prisma.resourceLedger.findMany({
      where: {
        reason: 'CONSUME',
        delta: { lt: 0 },
        createdAt: { gte: since },
        entitlementResource: { entitlement: { userId: billingUserId } },
      },
      select: { userId: true, delta: true, entitlementResource: { select: { unit: true } } },
    }),
  ]);
  const byUser: Record<
    string,
    {
      userId: string;
      name: string;
      email: string;
      isOwner: boolean;
      role: TeamRole;
      perUnit: Record<string, number>;
      total: number;
    }
  > = {};
  if (owner) {
    byUser[billingUserId] = {
      userId: billingUserId,
      name: displayName(owner),
      email: owner.email,
      isOwner: true,
      role: TeamRole.OWNER,
      perUnit: {},
      total: 0,
    };
  }
  for (const seat of seatRows) {
    if (!seat.userId || byUser[seat.userId]) continue;
    byUser[seat.userId] = {
      userId: seat.userId,
      name: displayName(seat.user),
      email: seat.user?.email ?? '',
      isOwner: false,
      role: seat.role === TeamRole.OWNER ? TeamRole.ADMIN : seat.role,
      perUnit: {},
      total: 0,
    };
  }
  for (const entry of ledger) {
    const row = byUser[entry.userId];
    if (!row) continue;
    const unit = entry.entitlementResource.unit;
    const consumed = Math.abs(entry.delta);
    row.perUnit[unit] = (row.perUnit[unit] ?? 0) + consumed;
    row.total += consumed;
  }
  return {
    windowDays: daysBack,
    rows: Object.values(byUser).sort((a, b) => b.total - a.total),
  };
}

// ── Invitations: the company's side ─────────────────────────────────────

export interface InviteInput {
  email: string;
  role: TeamRole;
  /** The exact permissions; the role's preset when absent */
  permissions?: string[] | null;
  title?: string | null;
}

export type InviteOutcome =
  | 'INVITED'
  | 'REINVITED'
  | 'ALREADY_MEMBER'
  | 'IS_OWNER'
  | 'INVALID_EMAIL'
  | 'DUPLICATE'
  /** The address belongs to a candidate or admin account: it can never take a seat */
  | 'NOT_EMPLOYER_ACCOUNT'
  /** Hire Adda's support team removed this person and keeps them off the team */
  | 'BLOCKED_BY_HIRE_ADDA';

/** Sent, but the person has to do something first to accept. */
export type InviteWarning = 'OWNS_COMPANY' | 'ON_OTHER_TEAM';

/**
 * Invite people by email. An address with an open, expired, declined or
 * withdrawn invitation gets a fresh one; a member already on the team is
 * reported, not re-invited. Each result carries the invitation link, shown
 * once (only its hash is kept).
 */
export async function inviteMembers(args: {
  userId: string;
  invites: InviteInput[];
  message?: string | null;
}): Promise<{
  results: Array<{
    email: string;
    outcome: InviteOutcome;
    warning?: InviteWarning;
    seatId?: string;
    inviteUrl?: string;
  }>;
  seats: SeatSummary;
}> {
  const ctx = await workspace(args.userId, 'team.invite');
  await assertCompanyCanGrow(ctx.companyId);
  if (!args.invites.length) throw new BadRequestError('Add at least one email address.');
  if (args.invites.length > MAX_INVITES_PER_REQUEST) {
    throw new BadRequestError(`Invite at most ${MAX_INVITES_PER_REQUEST} people at a time.`);
  }
  const message = args.message?.trim().slice(0, 1000) || null;

  const recent = await prisma.teamActivity.count({
    where: {
      companyId: ctx.companyId,
      action: { in: ['INVITE_SENT', 'INVITE_RESENT'] },
      createdAt: { gte: new Date(Date.now() - 86_400_000) },
    },
  });
  if (recent + args.invites.length > MAX_INVITES_PER_DAY) {
    throw new AppError(
      `A company can send ${MAX_INVITES_PER_DAY} invitations a day. Try again tomorrow, or write to support@hireadda.in.`,
      429,
      'INVITE_DAILY_LIMIT'
    );
  }

  const owner = await prisma.user.findUnique({
    where: { id: ctx.ownerUserId },
    select: { email: true },
  });
  const ownerEmail = owner?.email.trim().toLowerCase() ?? '';
  const keptOff = keptOffMatcher(
    await prisma.companyTeamPlatformBlock.findMany({
      where: { companyId: ctx.companyId },
      select: { userId: true, emails: true },
    })
  );

  // Check every row before sending any
  const seen = new Set<string>();
  const planned: Array<{
    email: string;
    role: TeamRole;
    permissions: TeamPermission[];
    overrides: ReturnType<typeof overridesFor>;
    title: string | null;
    existing: EmployerTeamMember | null;
    outcome: InviteOutcome;
    warning?: InviteWarning;
  }> = [];
  for (const input of args.invites) {
    const email = input.email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254) {
      planned.push({
        email: input.email,
        role: input.role,
        permissions: [],
        overrides: { permissionGrants: [], permissionRevokes: [] },
        title: null,
        existing: null,
        outcome: 'INVALID_EMAIL',
      });
      continue;
    }
    if (seen.has(email)) {
      planned.push({
        email,
        role: input.role,
        permissions: [],
        overrides: { permissionGrants: [], permissionRevokes: [] },
        title: null,
        existing: null,
        outcome: 'DUPLICATE',
      });
      continue;
    }
    seen.add(email);
    const { permissions, overrides } = permissionsFor(input.role, input.permissions);
    assertCanGive(ctx, input.role, permissions);
    const existing = await prisma.employerTeamMember.findUnique({
      where: { companyId_invitedEmail: { companyId: ctx.companyId, invitedEmail: email } },
    });
    // The account with this email may be on the team under another seat
    // (its email changed since it joined), be a candidate's (it can never
    // take a seat: one email, one account), or already run a company or sit
    // on another team (it can accept once that changes)
    const account = await prisma.user.findUnique({
      where: { email },
      select: { id: true, role: true, companyProfile: { select: { id: true } } },
    });
    const seats = account
      ? await prisma.employerTeamMember.findMany({
          where: { userId: account.id, status: { in: [S.ACTIVE, S.SUSPENDED] } },
          select: { companyId: true },
        })
      : [];
    const seatedHere = seats.some((x) => x.companyId === ctx.companyId);
    const outcome: InviteOutcome =
      email === ownerEmail || account?.id === ctx.ownerUserId
        ? 'IS_OWNER'
        : (existing && (existing.status === S.ACTIVE || existing.status === S.SUSPENDED)) ||
            seatedHere
          ? 'ALREADY_MEMBER'
          : account && account.role !== Role.EMPLOYER
            ? 'NOT_EMPLOYER_ACCOUNT'
            : keptOff(account?.id, email)
              ? 'BLOCKED_BY_HIRE_ADDA'
              : existing && existing.status === S.PENDING && !isExpired(existing)
                ? 'REINVITED'
                : 'INVITED';
    const warning: InviteWarning | undefined = account?.companyProfile
      ? 'OWNS_COMPANY'
      : seats.some((x) => x.companyId !== ctx.companyId)
        ? 'ON_OTHER_TEAM'
        : undefined;
    planned.push({
      email,
      role: input.role,
      permissions,
      overrides,
      title: input.title?.trim().slice(0, 80) || null,
      existing,
      outcome,
      warning,
    });
  }

  const summary = await seatSummary(ctx.companyId, ctx.ownerUserId);
  assertMultiSeat(summary);
  assertSeatsFree(summary, planned.filter((p) => p.outcome === 'INVITED').length);

  const now = new Date();
  const expiresAt = new Date(now.getTime() + INVITE_VALID_DAYS * 86_400_000);
  const results: Array<{
    email: string;
    outcome: InviteOutcome;
    warning?: InviteWarning;
    seatId?: string;
    inviteUrl?: string;
  }> = [];
  for (const p of planned) {
    if (p.outcome !== 'INVITED' && p.outcome !== 'REINVITED') {
      results.push({ email: p.email, outcome: p.outcome });
      continue;
    }
    const token = newInviteToken();
    const data = {
      role: p.role,
      ...p.overrides,
      title: p.title,
      inviteMessage: message,
      status: S.PENDING,
      inviteToken: null,
      inviteTokenHash: token.hash,
      inviteExpiresAt: expiresAt,
      invitedAt: now,
      invitedById: ctx.actorUserId,
      lastSentAt: now,
      source: TeamSeatSource.INVITE,
    };
    const seat = p.existing
      ? await prisma.employerTeamMember.update({
          where: { id: p.existing.id },
          data: {
            ...data,
            userId: null,
            joinedAt: null,
            revokedAt: null,
            revokedById: null,
            removeReason: null,
            respondedAt: null,
            declineReason: null,
            suspendedAt: null,
            suspendedById: null,
            suspendReason: null,
            suspendedByPlatform: false,
            sendCount: p.outcome === 'REINVITED' ? { increment: 1 } : 1,
          },
        })
      : await prisma.employerTeamMember.create({
          data: { ...data, companyId: ctx.companyId, invitedEmail: p.email, sendCount: 1 },
        });
    await recordTeamActivity({
      companyId: ctx.companyId,
      actorUserId: ctx.actorUserId,
      action: p.outcome === 'REINVITED' ? 'INVITE_RESENT' : 'INVITE_SENT',
      seatId: seat.id,
      targetEmail: p.email,
      data: { role: p.role, permissions: p.permissions, title: p.title },
    });
    await sendInvitation({
      ctx,
      email: p.email,
      role: p.role,
      permissions: p.permissions,
      title: p.title,
      message,
      token: token.raw,
    });
    results.push({
      email: p.email,
      outcome: p.outcome,
      ...(p.warning ? { warning: p.warning } : {}),
      seatId: seat.id,
      inviteUrl: inviteUrl(token.raw),
    });
  }
  return { results, seats: await seatSummary(ctx.companyId, ctx.ownerUserId) };
}

/** Older callers: invite one person. */
export async function inviteMember(args: {
  ownerUserId: string;
  email: string;
  role: TeamRole;
}): Promise<{ id: string; invitedEmail: string; role: TeamRole; status: TeamMemberStatus }> {
  const { results } = await inviteMembers({
    userId: args.ownerUserId,
    invites: [{ email: args.email, role: args.role }],
  });
  const r = results[0];
  if (r.outcome === 'ALREADY_MEMBER') {
    throw new AppError(`${r.email} is already on your team`, 409, 'ALREADY_MEMBER');
  }
  if (r.outcome === 'IS_OWNER') throw new BadRequestError("You can't invite the company's owner.");
  if (r.outcome === 'INVALID_EMAIL') throw new BadRequestError('Invalid email address');
  if (r.outcome === 'NOT_EMPLOYER_ACCOUNT') {
    throw new BadRequestError(
      `${r.email} belongs to a candidate account, which can't join a company's team. Invite their work email instead.`
    );
  }
  if (r.outcome === 'BLOCKED_BY_HIRE_ADDA') {
    throw new AppError(
      "Hire Adda's support team removed this person from your team and keeps them off it.",
      403,
      'TEAM_PLATFORM_BLOCK'
    );
  }
  return { id: r.seatId!, invitedEmail: r.email, role: args.role, status: S.PENDING };
}

async function companySeat(ctx: EmployerContext, seatId: string) {
  const seat = await prisma.employerTeamMember.findFirst({
    where: { id: seatId, companyId: ctx.companyId },
  });
  if (!seat) throw new NotFoundError('Team member or invitation not found');
  return seat;
}

/** Send an open or lapsed invitation again: a new link, open another 7 days. */
export async function resendInvitation(userId: string, seatId: string) {
  const ctx = await workspace(userId, 'team.invite');
  await assertCompanyCanGrow(ctx.companyId);
  const seat = await companySeat(ctx, seatId);
  const lapsed = seat.status === S.EXPIRED || isExpired(seat);
  if (seat.status !== S.PENDING && seat.status !== S.EXPIRED) {
    throw new AppError('Only an open or lapsed invitation can be sent again.', 409, 'NOT_PENDING');
  }
  if (seat.role === TeamRole.ADMIN && !ctx.isOwner) {
    throw forbidden('Only the company owner can send an invitation to be an Admin.');
  }
  const invitee = await prisma.user.findUnique({
    where: { email: seat.invitedEmail },
    select: { id: true },
  });
  await assertNotKeptOff(ctx.companyId, { userId: invitee?.id, email: seat.invitedEmail });
  if (Math.max(1, seat.sendCount) >= MAX_SENDS_PER_INVITE) {
    throw new AppError(
      `This invitation was sent ${MAX_SENDS_PER_INVITE} times. Withdraw it and invite them again if needed.`,
      429,
      'INVITE_RESEND_LIMIT'
    );
  }
  if (seat.lastSentAt && Date.now() - seat.lastSentAt.getTime() < RESEND_COOLDOWN_MS) {
    throw new AppError(
      'It was sent a moment ago. Give it a couple of minutes.',
      429,
      'INVITE_RESEND_TOO_SOON'
    );
  }
  const summary = await seatSummary(ctx.companyId, ctx.ownerUserId);
  assertMultiSeat(summary);
  if (lapsed) assertSeatsFree(summary, 1);
  const token = newInviteToken();
  const now = new Date();
  const updated = await prisma.employerTeamMember.update({
    where: { id: seat.id },
    data: {
      status: S.PENDING,
      inviteToken: null,
      inviteTokenHash: token.hash,
      inviteExpiresAt: new Date(now.getTime() + INVITE_VALID_DAYS * 86_400_000),
      lastSentAt: now,
      sendCount: { increment: 1 },
    },
  });
  const role = updated.role === TeamRole.OWNER ? TeamRole.ADMIN : updated.role;
  await recordTeamActivity({
    companyId: ctx.companyId,
    actorUserId: ctx.actorUserId,
    action: 'INVITE_RESENT',
    seatId: seat.id,
    targetEmail: seat.invitedEmail,
  });
  await sendInvitation({
    ctx,
    email: seat.invitedEmail,
    role,
    permissions: effectivePermissions({ ...updated, role }),
    title: updated.title,
    message: updated.inviteMessage,
    token: token.raw,
  });
  return { seatId: seat.id, inviteUrl: inviteUrl(token.raw), expiresAt: updated.inviteExpiresAt };
}

/** Withdraw an open invitation: its link stops working and the invitee is told. */
export async function revokeInvitation(userId: string, seatId: string, reason?: string | null) {
  const ctx = await workspace(userId, 'team.invite');
  return revokeSeatInvitation(ctx, await companySeat(ctx, seatId), reason);
}

/** Hire Adda's support team withdraws an invitation (sent to the wrong person, abuse). */
export async function platformRevokeInvitation(
  adminUserId: string,
  seatId: string,
  reason: string,
  request?: RequestMeta | null
) {
  const { ctx, seat } = await platformSeat(adminUserId, seatId, request);
  return revokeSeatInvitation(ctx, seat, reason);
}

async function revokeSeatInvitation(
  ctx: TeamActor,
  seat: EmployerTeamMember,
  reason?: string | null
) {
  if (seat.status !== S.PENDING) {
    throw new AppError('Only an open invitation can be withdrawn.', 409, 'NOT_PENDING');
  }
  if (seat.role === TeamRole.ADMIN && !ctx.isOwner) {
    throw forbidden('Only the company owner can withdraw an invitation to be an Admin.');
  }
  const res = await prisma.employerTeamMember.updateMany({
    where: { id: seat.id, status: S.PENDING },
    data: {
      status: S.REVOKED,
      revokedAt: new Date(),
      revokedById: ctx.actorUserId,
      removeReason: reason?.trim().slice(0, 500) || null,
      inviteToken: null,
    },
  });
  if (res.count === 0) {
    throw new AppError('This invitation changed a moment ago. Reload the page.', 409, 'CHANGED');
  }
  await recordTeamActivity({
    companyId: ctx.companyId,
    actorUserId: ctx.actorUserId,
    action: 'INVITE_REVOKED',
    seatId: seat.id,
    targetEmail: seat.invitedEmail,
    data: { reason: reason ?? null },
    platform: ctx.platform,
    request: ctx.request,
  });
  if (!isExpired(seat)) {
    const { teamInviteRevokedEmail } = await import('../templates/email/team');
    await sendTeamEmail(
      seat.invitedEmail,
      teamInviteRevokedEmail({ companyName: ctx.companyName })
    );
  }
  if (ctx.platform) {
    await tellOwnerOfPlatformChange(ctx, {
      summary: `withdrew the invitation sent to ${seat.invitedEmail}`,
      reason: reason ?? null,
    });
  }
  return { revoked: true };
}

// ── Invitations: the invitee's side ─────────────────────────────────────

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return email;
  return `${local.slice(0, 2)}${'•'.repeat(Math.max(1, local.length - 2))}@${domain}`;
}

/**
 * What an invitation link shows before anyone signs in: the company, who
 * invited, the role and what it allows, the inviter's note, and where it
 * stands. Anyone holding the link was sent it.
 */
export async function previewInvitation(token: string, viewerUserId?: string | null) {
  const seat = await seatByToken(token);
  if (!seat) {
    throw new AppError(
      'This invitation link is not valid. It may have been replaced by a newer one: check your latest email from Hire Adda.',
      404,
      'INVITE_NOT_FOUND'
    );
  }
  if (isExpired(seat)) await expireStaleInvites(seat.companyId);
  const [company, inviter, account, viewer] = await Promise.all([
    prisma.companyProfile.findUnique({
      where: { id: seat.companyId },
      select: {
        companyName: true,
        slug: true,
        logo: true,
        isVerified: true,
        industry: true,
        city: true,
      },
    }),
    prisma.user.findUnique({
      where: { id: seat.invitedById },
      select: { firstName: true, lastName: true, email: true },
    }),
    prisma.user.findUnique({ where: { email: seat.invitedEmail }, select: { id: true } }),
    viewerUserId
      ? prisma.user.findUnique({ where: { id: viewerUserId }, select: { email: true } })
      : null,
  ]);
  const status = isExpired(seat)
    ? 'EXPIRED'
    : seat.status === S.PENDING
      ? 'PENDING'
      : seat.joinedAt
        ? 'ACCEPTED'
        : seat.status === S.DECLINED
          ? 'DECLINED'
          : seat.status === S.EXPIRED
            ? 'EXPIRED'
            : 'REVOKED';
  const role = seat.role === TeamRole.OWNER ? TeamRole.ADMIN : seat.role;
  const permissions = effectivePermissions({ ...seat, role });
  const viewerEmail = viewer?.email.trim().toLowerCase() ?? null;
  return {
    status,
    company: {
      name: company?.companyName ?? 'A company',
      slug: company?.slug ?? null,
      logo: company?.logo ?? null,
      verified: Boolean(company?.isVerified),
      industry: company?.industry ?? null,
      city: company?.city ?? null,
    },
    inviterName: displayName(inviter),
    role,
    roleLabel: ROLE_LABEL[role],
    roleDescription: ROLE_DESCRIPTION[role],
    permissions: permissions.map((p) => ({ key: p, label: PERMISSION_LABEL.get(p) ?? p })),
    title: seat.title,
    message: seat.inviteMessage,
    email: seat.invitedEmail,
    emailMasked: maskEmail(seat.invitedEmail),
    hasAccount: Boolean(account),
    /** The signed-in account is the invited one */
    isRecipient: viewerEmail ? viewerEmail === seat.invitedEmail.toLowerCase() : null,
    expiresAt: seat.inviteExpiresAt,
    invitedAt: seat.invitedAt,
  };
}

/**
 * Whether this account may take a seat: no company of its own, no seat
 * elsewhere, and not already on this team under another seat (an account
 * whose email changed since it joined). `exceptSeatId`: the seat being
 * taken back (reactivating it).
 */
async function assertCanTakeSeat(userId: string, companyId: string, exceptSeatId?: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      role: true,
      isActive: true,
      isSuspended: true,
      companyProfile: { select: { id: true, companyName: true } },
    },
  });
  if (!user) throw new NotFoundError('Account not found');
  if (user.role !== Role.EMPLOYER) {
    throw new AppError(
      'Team seats are for employer accounts. Sign in with (or create) an employer account using this email address.',
      403,
      'NOT_EMPLOYER'
    );
  }
  if (!user.isActive || user.isSuspended) {
    throw new AppError('This account is not active.', 403, 'ACCOUNT_INACTIVE');
  }
  if (user.companyProfile && user.companyProfile.id !== companyId) {
    throw new AppError(
      `Your account already runs ${user.companyProfile.companyName}. One account works in one company: hand that company over or use another account to join this one.`,
      409,
      'HAS_OWN_COMPANY'
    );
  }
  const elsewhere = await prisma.employerTeamMember.findFirst({
    where: {
      userId,
      status: { in: [S.ACTIVE, S.SUSPENDED] },
      companyId: { not: companyId },
    },
    select: { status: true, company: { select: { companyName: true } } },
  });
  if (elsewhere) {
    throw new AppError(
      `You're on ${elsewhere.company.companyName}'s team${elsewhere.status === S.SUSPENDED ? ' (suspended)' : ''}. Leave that team first: one account works in one company.`,
      409,
      'ALREADY_ON_TEAM'
    );
  }
  const here = await prisma.employerTeamMember.findFirst({
    where: {
      userId,
      companyId,
      status: { in: [S.ACTIVE, S.SUSPENDED] },
      ...(exceptSeatId ? { id: { not: exceptSeatId } } : {}),
    },
    select: { id: true },
  });
  if (here) {
    throw new AppError("This account is already on the company's team.", 409, 'ALREADY_ON_TEAM');
  }
  return user;
}

/** Accept by link (the invitation page) or by id (the account's own invitations). */
export async function acceptInvitation(args: {
  userId: string;
  token?: string | null;
  seatId?: string | null;
}) {
  const seat = args.token
    ? await seatByToken(args.token)
    : args.seatId
      ? await prisma.employerTeamMember.findUnique({ where: { id: args.seatId } })
      : null;
  if (!seat) throw new NotFoundError('Invitation not found or already used');
  if (seat.status === S.ACTIVE && seat.userId === args.userId) {
    return { companyId: seat.companyId, alreadyMember: true };
  }
  if (isExpired(seat) || seat.status === S.EXPIRED) {
    await expireStaleInvites(seat.companyId);
    throw new AppError(
      'This invitation has expired. Ask the company to send a new one.',
      410,
      'INVITE_EXPIRED'
    );
  }
  if (seat.status !== S.PENDING) {
    throw new AppError(
      seat.status === S.DECLINED
        ? 'This invitation was declined.'
        : 'This invitation was withdrawn or already used.',
      410,
      'INVITE_USED'
    );
  }
  const user = await assertCanTakeSeat(args.userId, seat.companyId);
  if (user.email.trim().toLowerCase() !== seat.invitedEmail.trim().toLowerCase()) {
    throw new AppError(
      `This invitation was sent to ${maskEmail(seat.invitedEmail)}. Sign in with that email address to accept it.`,
      403,
      'INVITE_EMAIL_MISMATCH'
    );
  }
  const company = await prisma.companyProfile.findUnique({
    where: { id: seat.companyId },
    select: { id: true, companyName: true, userId: true, mergedIntoId: true },
  });
  if (!company?.userId || company.mergedIntoId) {
    throw new AppError('This company is no longer on Hire Adda.', 410, 'COMPANY_GONE');
  }
  await assertNotKeptOff(company.id, { userId: user.id, email: user.email }, company.companyName);
  await assertCompanyCanGrow(company.id, true);
  const summary = await seatSummary(company.id, company.userId);
  if (!summary.multiSeat) {
    throw new AppError(
      `${company.companyName}'s plan no longer includes team seats. Ask them to renew it, then accept again.`,
      402,
      'PLAN_FEATURE_REQUIRED'
    );
  }
  const now = new Date();
  const res = await prisma.employerTeamMember.updateMany({
    where: { id: seat.id, status: S.PENDING },
    data: {
      userId: user.id,
      status: S.ACTIVE,
      joinedAt: now,
      respondedAt: now,
      // The hash stays (the link then shows it accepted); only an open seat can be taken
      inviteToken: null,
      inviteExpiresAt: null,
      source: TeamSeatSource.INVITE,
    },
  });
  if (res.count === 0) {
    throw new AppError('This invitation changed a moment ago. Reload the page.', 409, 'CHANGED');
  }
  // Waiting to join a company is moot now
  await prisma.companyJoinRequest
    .updateMany({
      where: { requesterUserId: user.id, status: CompanyJoinRequestStatus.PENDING },
      data: {
        status: CompanyJoinRequestStatus.CANCELLED,
        decidedAt: now,
        decisionNote: `Joined ${company.companyName} by invitation.`,
      },
    })
    .catch(() => {});
  const role = seat.role === TeamRole.OWNER ? TeamRole.ADMIN : seat.role;
  await recordTeamActivity({
    companyId: company.id,
    actorUserId: user.id,
    action: 'INVITE_ACCEPTED',
    seatId: seat.id,
    targetUserId: user.id,
    targetEmail: seat.invitedEmail,
    data: { role },
  });
  const { invalidateEntitlementCache } = await import('./entitlement.service');
  await invalidateEntitlementCache(user.id);

  const memberName = displayName(user);
  const { teamInviteAcceptedEmail } = await import('../templates/email/team');
  const notifyIds = new Set<string>([seat.invitedById, company.userId]);
  for (const id of notifyIds) {
    const person = await prisma.user.findUnique({
      where: { id },
      select: { id: true, email: true, firstName: true, isActive: true },
    });
    if (!person?.isActive || person.id === user.id) continue;
    await sendTeamEmail(
      person.email,
      teamInviteAcceptedEmail({
        name: person.firstName ?? 'there',
        companyName: company.companyName,
        memberName,
        memberEmail: user.email,
        role,
        teamUrl: appUrl('/employer/team'),
      })
    );
    await tellTeamUser({
      userId: person.id,
      title: `${memberName} joined the team`,
      message: `They accepted the invitation and joined as ${roleWithArticle(role)}.`,
      link: '/employer/team',
      type: 'SUCCESS',
      metadata: { seatId: seat.id },
    });
  }
  await tellTeamUser({
    userId: user.id,
    title: `Welcome to ${company.companyName}`,
    message: `You joined as ${roleWithArticle(role)}. The company's jobs and plan are yours to work with now.`,
    link: '/employer',
    type: 'SUCCESS',
  });
  return { companyId: company.id, alreadyMember: false };
}

/** Older callers: accept by link. */
export async function acceptInvite(args: { token: string; userId: string }) {
  return acceptInvitation({ userId: args.userId, token: args.token });
}

// ── Signing up from an invitation ───────────────────────────────────────

const SIGNUP_INVITE_KEY = (userId: string) => `team:signup-invite:${userId}`;

/**
 * Registration with an invitation link: the invitation must be open and sent
 * to this email. Returns its seat, which the new account takes once its
 * email is confirmed (`acceptSignupInvitation`).
 */
export async function signupInvitation(token: string, email: string): Promise<string> {
  const seat = await seatByToken(token);
  if (!seat || seat.status !== S.PENDING) {
    throw new AppError(
      'This invitation is no longer open. Ask the company to send a new one, or sign up without it.',
      410,
      'INVITE_USED'
    );
  }
  if (isExpired(seat)) {
    throw new AppError(
      'This invitation has expired. Ask the company to send a new one.',
      410,
      'INVITE_EXPIRED'
    );
  }
  if (seat.invitedEmail.trim().toLowerCase() !== email.trim().toLowerCase()) {
    throw new AppError(
      `This invitation was sent to ${maskEmail(seat.invitedEmail)}. Sign up with that email address to join.`,
      400,
      'INVITE_EMAIL_MISMATCH'
    );
  }
  return seat.id;
}

/** Remember the invitation a new account signed up from (8 days: past its expiry). */
export async function rememberSignupInvitation(userId: string, seatId: string): Promise<void> {
  try {
    const { redis } = await import('../config/redis');
    await redis.set(SIGNUP_INVITE_KEY(userId), seatId, 'EX', 8 * 86_400);
  } catch (err) {
    logger.warn('Signup invitation not remembered (they can accept it from their invitations)', {
      userId,
      err: err instanceof Error ? err.message : err,
    });
  }
}

/** Once the new account's email is confirmed: take the seat it signed up for. Never throws. */
export async function acceptSignupInvitation(userId: string): Promise<boolean> {
  try {
    const { redis } = await import('../config/redis');
    const seatId = await redis.get(SIGNUP_INVITE_KEY(userId));
    if (!seatId) return false;
    await redis.del(SIGNUP_INVITE_KEY(userId));
    await acceptInvitation({ userId, seatId });
    return true;
  } catch (err) {
    logger.warn('Signup invitation not accepted automatically', {
      userId,
      err: err instanceof Error ? err.message : err,
    });
    return false;
  }
}

/** Decline by link (no account needed: the link was sent to them) or by id (signed in). */
export async function declineInvitation(args: {
  token?: string | null;
  seatId?: string | null;
  userId?: string | null;
  reason?: string | null;
}) {
  const seat = args.token
    ? await seatByToken(args.token)
    : args.seatId
      ? await prisma.employerTeamMember.findUnique({ where: { id: args.seatId } })
      : null;
  if (!seat) throw new NotFoundError('Invitation not found');
  if (!args.token) {
    // By id: only the invited account
    const user = args.userId
      ? await prisma.user.findUnique({ where: { id: args.userId }, select: { email: true } })
      : null;
    if (!user || user.email.trim().toLowerCase() !== seat.invitedEmail.trim().toLowerCase()) {
      throw new NotFoundError('Invitation not found');
    }
  }
  if (seat.status !== S.PENDING || isExpired(seat)) {
    throw new AppError('This invitation is no longer open.', 410, 'INVITE_USED');
  }
  const reason = args.reason?.trim().slice(0, 500) || null;
  const now = new Date();
  const res = await prisma.employerTeamMember.updateMany({
    where: { id: seat.id, status: S.PENDING },
    data: {
      status: S.DECLINED,
      respondedAt: now,
      declineReason: reason,
      inviteToken: null,
    },
  });
  if (res.count === 0) throw new AppError('This invitation is no longer open.', 410, 'INVITE_USED');
  await recordTeamActivity({
    companyId: seat.companyId,
    actorUserId: args.userId ?? null,
    action: 'INVITE_DECLINED',
    seatId: seat.id,
    targetEmail: seat.invitedEmail,
    data: { reason },
  });
  const [inviter, company] = await Promise.all([
    prisma.user.findUnique({
      where: { id: seat.invitedById },
      select: { id: true, email: true, firstName: true, isActive: true },
    }),
    prisma.companyProfile.findUnique({
      where: { id: seat.companyId },
      select: { companyName: true },
    }),
  ]);
  if (inviter?.isActive && company) {
    const { teamInviteDeclinedEmail } = await import('../templates/email/team');
    await sendTeamEmail(
      inviter.email,
      teamInviteDeclinedEmail({
        name: inviter.firstName ?? 'there',
        companyName: company.companyName,
        inviteeEmail: seat.invitedEmail,
        reason,
        requestsUrl: appUrl('/employer/team/requests'),
      })
    );
    await tellTeamUser({
      userId: inviter.id,
      title: 'Invitation declined',
      message: `${seat.invitedEmail} declined the invitation to join ${company.companyName}.`,
      link: '/employer/team/requests',
    });
  }
  return { declined: true };
}

// ── The person's own notification settings ──────────────────────────────

/**
 * An employer's notification settings: the company's for its owner (as
 * before), a team member's own for a member.
 */
export async function getMyPreferences(userId: string) {
  const { employerNotificationPreferences } = await import('./employer-context.service');
  return { notificationPreferences: (await employerNotificationPreferences(userId)) ?? {} };
}

export async function saveMyPreferences(userId: string, prefs: Record<string, unknown>) {
  const ctx = await getEmployerContext(userId);
  if (!ctx) {
    throw new AppError('Set up your company first.', 404, 'NO_COMPANY_PROFILE');
  }
  const value = prefs as Prisma.InputJsonValue;
  if (ctx.isOwner) {
    await prisma.companyProfile.update({
      where: { id: ctx.companyId },
      data: { notificationPreferences: value },
    });
  } else if (ctx.seatId) {
    await prisma.employerTeamMember.update({
      where: { id: ctx.seatId },
      data: { notificationPreferences: value },
    });
  }
  return { notificationPreferences: prefs };
}

/** Open invitations sent to the account's email (for someone not in a company yet). */
export async function myInvitations(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!user) return [];
  const rows = await prisma.employerTeamMember.findMany({
    where: {
      invitedEmail: user.email.trim().toLowerCase(),
      status: S.PENDING,
      inviteExpiresAt: { gt: new Date() },
      company: { userId: { not: null }, mergedIntoId: null },
    },
    orderBy: { invitedAt: 'desc' },
    take: 10,
    include: {
      company: {
        select: { id: true, companyName: true, slug: true, logo: true, isVerified: true },
      },
      invitedBy: { select: { firstName: true, lastName: true, email: true } },
    },
  });
  return rows.map((r) => {
    const role = r.role === TeamRole.OWNER ? TeamRole.ADMIN : r.role;
    return {
      id: r.id,
      company: r.company,
      role,
      roleLabel: ROLE_LABEL[role],
      title: r.title,
      message: r.inviteMessage,
      inviterName: displayName(r.invitedBy),
      permissions: labelsOf(effectivePermissions({ ...r, role })),
      invitedAt: r.invitedAt,
      expiresAt: r.inviteExpiresAt,
    };
  });
}

// ── Who acts on a team ──────────────────────────────────────────────────

/**
 * Someone changing a team: a person in the company (their workspace), or
 * Hire Adda's support team (`platform`): the owner's reach over members and
 * invitations, never their own seat or the owner's, recorded as the
 * platform's (the history says "Hire Adda's support team"; the audit entry
 * names the admin, as SUPER_ADMIN_TEAM_*).
 */
type TeamActor = EmployerContext & { platform?: boolean; request?: RequestMeta | null };

async function platformWorkspace(
  companyId: string,
  adminUserId: string,
  request?: RequestMeta | null
): Promise<TeamActor> {
  const company = await prisma.companyProfile.findUnique({
    where: { id: companyId },
    select: { id: true, companyName: true, slug: true, logo: true, isVerified: true, userId: true },
  });
  if (!company) throw new NotFoundError('Company not found');
  if (!company.userId) {
    throw new AppError('This company has no owner, so it has no team.', 409, 'NO_OWNER');
  }
  return {
    companyId: company.id,
    companyName: company.companyName,
    companySlug: company.slug,
    companyLogo: company.logo,
    companyVerified: company.isVerified,
    ownerUserId: company.userId,
    actorUserId: adminUserId,
    role: TeamRole.OWNER,
    isOwner: true,
    seatId: null,
    title: null,
    status: 'ACTIVE',
    permissions: [...ALL_TEAM_PERMISSIONS],
    seatPermissions: [...ALL_TEAM_PERMISSIONS],
    joinedAt: null,
    platform: true,
    request: request ?? null,
  };
}

/** A seat and its company's team, for Hire Adda's support team. */
async function platformSeat(adminUserId: string, seatId: string, request?: RequestMeta | null) {
  const seat = await prisma.employerTeamMember.findUnique({ where: { id: seatId } });
  if (!seat) throw new NotFoundError('Team member or invitation not found');
  return { ctx: await platformWorkspace(seat.companyId, adminUserId, request), seat };
}

/** A member's account, when it can still be told something. */
async function reachableUser(userId: string | null | undefined) {
  if (!userId) return null;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, firstName: true, lastName: true, isActive: true },
  });
  return user?.isActive ? user : null;
}

/** The company's owner hears about what Hire Adda's support team changed on its team. */
async function tellOwnerOfPlatformChange(
  ctx: TeamActor,
  change: {
    summary: string;
    reason: string | null;
    /** What it means for the company, when that isn't obvious */
    note?: string | null;
  }
): Promise<void> {
  const owner = await reachableUser(ctx.ownerUserId);
  if (!owner) return;
  const { teamPlatformChangeEmail } = await import('../templates/email/team');
  await sendTeamEmail(
    owner.email,
    teamPlatformChangeEmail({
      name: owner.firstName ?? 'there',
      companyName: ctx.companyName,
      summary: change.summary,
      reason: change.reason,
      note: change.note ?? null,
      teamUrl: appUrl('/employer/team'),
    })
  );
  await tellTeamUser({
    userId: owner.id,
    title: `${PLATFORM_NAME} changed your team`,
    message: [
      `It ${change.summary}.`,
      change.note ?? null,
      change.reason ? `Reason: ${change.reason}` : null,
    ]
      .filter(Boolean)
      .join(' '),
    link: '/employer/team/activity',
    type: 'WARNING',
    push: true,
  });
}

/**
 * Of these suspenders, the ones who are Hire Adda admins: suspensions from
 * before `suspendedByPlatform` was kept (that flag is what counts now).
 */
async function suspendedByPlatform(ids: Array<string | null>): Promise<Set<string>> {
  const wanted = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  if (!wanted.length) return new Set();
  const admins = await prisma.user.findMany({
    where: { id: { in: wanted }, role: { in: [Role.ADMIN, Role.SUPER_ADMIN] } },
    select: { id: true },
  });
  return new Set(admins.map((a) => a.id));
}

/** "Priya Verma (priya@acme.in)" for a seat, for summaries. */
function seatLabel(
  seat: EmployerTeamMember,
  user?: { firstName: string | null; lastName: string | null; email: string } | null
): string {
  return user ? `${displayName(user)} (${user.email})` : seat.invitedEmail;
}

// ── Members ─────────────────────────────────────────────────────────────

export interface SeatAccessInput {
  role?: TeamRole | null;
  permissions?: string[] | null;
  title?: string | null;
}

/**
 * Change a member's role, permissions or title (an open invitation's too,
 * before it is accepted). A new role without a permission list resets the
 * seat to that role's preset.
 */
export async function updateMember(userId: string, seatId: string, input: SeatAccessInput) {
  const head = await workspace(userId);
  const seat = await companySeat(head, seatId);
  const ctx = await workspace(userId, seat.status === S.PENDING ? 'team.invite' : 'team.manage');
  return changeSeatAccess(ctx, seat, input);
}

/** Hire Adda's support team changes a member's (or an open invitation's) access. */
export async function platformUpdateMember(
  adminUserId: string,
  seatId: string,
  input: SeatAccessInput & { reason: string },
  request?: RequestMeta | null
) {
  const { ctx, seat } = await platformSeat(adminUserId, seatId, request);
  return changeSeatAccess(ctx, seat, input, input.reason);
}

async function changeSeatAccess(
  ctx: TeamActor,
  seat: EmployerTeamMember,
  input: SeatAccessInput,
  reason?: string | null
) {
  const pending = seat.status === S.PENDING;
  if (!pending && seat.status !== S.ACTIVE && seat.status !== S.SUSPENDED) {
    throw new AppError('This person is no longer on the team.', 409, 'NOT_ON_TEAM');
  }
  assertCanManageSeat(ctx, seat);

  const currentRole = seat.role === TeamRole.OWNER ? TeamRole.ADMIN : seat.role;
  const current = effectivePermissions({ ...seat, role: currentRole });
  const role = input.role ?? currentRole;
  const roleChanged = role !== currentRole;
  const next =
    input.permissions !== undefined && input.permissions !== null
      ? permissionsFor(role, input.permissions)
      : roleChanged
        ? permissionsFor(role, null)
        : permissionsFor(role, current);
  assertCanGive(ctx, role, next.permissions, current);

  const title = input.title === undefined ? seat.title : input.title?.trim().slice(0, 80) || null;
  const added = next.permissions.filter((p) => !current.includes(p));
  const removed = current.filter((p) => !next.permissions.includes(p));
  if (!roleChanged && !added.length && !removed.length && title === seat.title) {
    return { changed: false };
  }
  await prisma.employerTeamMember.update({
    where: { id: seat.id },
    data: { role, ...next.overrides, title },
  });
  const note = reason?.trim().slice(0, 500) || null;
  await recordTeamActivity({
    companyId: ctx.companyId,
    actorUserId: ctx.actorUserId,
    action: pending ? 'INVITE_UPDATED' : 'MEMBER_ACCESS_CHANGED',
    seatId: seat.id,
    targetUserId: seat.userId,
    targetEmail: seat.invitedEmail,
    data: {
      previousRole: currentRole,
      role,
      added,
      removed,
      ...(title !== seat.title ? { previousTitle: seat.title, title } : {}),
      ...(ctx.platform ? { reason: note } : {}),
    },
    platform: ctx.platform,
    request: ctx.request,
  });
  const member = pending ? null : await reachableUser(seat.userId);
  if (member && (roleChanged || added.length || removed.length)) {
    const changedBy = ctx.platform
      ? PLATFORM_NAME
      : displayName(
          await prisma.user.findUnique({
            where: { id: ctx.actorUserId },
            select: { firstName: true, lastName: true, email: true },
          })
        );
    const { teamAccessChangedEmail } = await import('../templates/email/team');
    await sendTeamEmail(
      member.email,
      teamAccessChangedEmail({
        name: member.firstName ?? 'there',
        companyName: ctx.companyName,
        changedBy,
        previousRole: currentRole,
        role,
        permissionLabels: labelsOf(next.permissions),
        dashboardUrl: appUrl('/employer'),
      })
    );
    await tellTeamUser({
      userId: member.id,
      title: `Your access to ${ctx.companyName} changed`,
      message: roleChanged
        ? `You're now ${roleWithArticle(role)}.`
        : 'Your permissions were updated.',
      link: '/employer',
      push: true,
    });
  }
  if (ctx.platform) {
    await tellOwnerOfPlatformChange(ctx, {
      summary: `${pending ? 'changed the invitation for' : 'changed the access of'} ${seatLabel(seat, member)}${roleChanged ? ` (now ${roleWithArticle(role)})` : ''}`,
      reason: note,
    });
  }
  return { changed: true };
}

/** Older callers: change a member's role (resets their permissions to its preset). */
export async function changeRole(args: { ownerUserId: string; memberId: string; role: TeamRole }) {
  if (args.role === TeamRole.OWNER) {
    throw new BadRequestError('Hand the company over to make someone its owner.');
  }
  await updateMember(args.ownerUserId, args.memberId, { role: args.role });
  return prisma.employerTeamMember.findUniqueOrThrow({ where: { id: args.memberId } });
}

/** Block a member's access (the seat and its history stay; reactivate any time). */
export async function suspendMember(userId: string, seatId: string, reason?: string | null) {
  const ctx = await workspace(userId, 'team.manage');
  return suspendSeat(ctx, await companySeat(ctx, seatId), reason);
}

/** Hire Adda's support team suspends a member (abuse, a compliance hold). */
export async function platformSuspendMember(
  adminUserId: string,
  seatId: string,
  reason: string,
  request?: RequestMeta | null
) {
  const { ctx, seat } = await platformSeat(adminUserId, seatId, request);
  return suspendSeat(ctx, seat, reason);
}

async function suspendSeat(ctx: TeamActor, seat: EmployerTeamMember, reason?: string | null) {
  if (seat.status !== S.ACTIVE) {
    throw new AppError('Only an active member can be suspended.', 409, 'NOT_ACTIVE');
  }
  assertCanManageSeat(ctx, seat);
  const note = reason?.trim().slice(0, 500) || null;
  const res = await prisma.employerTeamMember.updateMany({
    where: { id: seat.id, status: S.ACTIVE },
    data: {
      status: S.SUSPENDED,
      suspendedAt: new Date(),
      suspendedById: ctx.actorUserId,
      suspendReason: note,
      suspendedByPlatform: Boolean(ctx.platform),
    },
  });
  if (res.count === 0) throw new AppError('This member changed a moment ago.', 409, 'CHANGED');
  await recordTeamActivity({
    companyId: ctx.companyId,
    actorUserId: ctx.actorUserId,
    action: 'MEMBER_SUSPENDED',
    seatId: seat.id,
    targetUserId: seat.userId,
    targetEmail: seat.invitedEmail,
    data: { reason: note },
    platform: ctx.platform,
    request: ctx.request,
  });
  if (seat.userId) {
    const { invalidateEntitlementCache } = await import('./entitlement.service');
    await invalidateEntitlementCache(seat.userId);
  }
  const member = await reachableUser(seat.userId);
  if (member) {
    const { teamMemberSuspendedEmail } = await import('../templates/email/team');
    await sendTeamEmail(
      member.email,
      teamMemberSuspendedEmail({
        name: member.firstName ?? 'there',
        companyName: ctx.companyName,
        reason: note,
        byPlatform: ctx.platform,
      })
    );
    await tellTeamUser({
      userId: member.id,
      title: `Your access to ${ctx.companyName} is suspended`,
      message:
        note ??
        (ctx.platform
          ? 'Write to support@hireadda.in about it.'
          : "Ask the company's owner or an admin about it."),
      link: '/employer',
      type: 'WARNING',
      push: true,
    });
  }
  if (ctx.platform) {
    await tellOwnerOfPlatformChange(ctx, {
      summary: `suspended ${seatLabel(seat, member)}`,
      reason: note,
    });
  }
  return { suspended: true };
}

/** Give a suspended member their access back. */
export async function reactivateMember(userId: string, seatId: string) {
  const ctx = await workspace(userId, 'team.manage');
  return reactivateSeat(ctx, await companySeat(ctx, seatId));
}

/** Hire Adda's support team lifts a suspension (theirs or the company's). */
export async function platformReactivateMember(
  adminUserId: string,
  seatId: string,
  reason: string,
  request?: RequestMeta | null
) {
  const { ctx, seat } = await platformSeat(adminUserId, seatId, request);
  return reactivateSeat(ctx, seat, reason);
}

async function reactivateSeat(ctx: TeamActor, seat: EmployerTeamMember, reason?: string | null) {
  if (seat.status !== S.SUSPENDED) {
    throw new AppError('Only a suspended member can be reactivated.', 409, 'NOT_SUSPENDED');
  }
  assertCanManageSeat(ctx, seat);
  if (
    !ctx.platform &&
    (seat.suspendedByPlatform || (await suspendedByPlatform([seat.suspendedById])).size > 0)
  ) {
    throw new AppError(
      "Hire Adda's support team suspended this seat, so only it can lift the suspension. Write to support@hireadda.in.",
      403,
      'TEAM_PLATFORM_HOLD'
    );
  }
  // The company's own people need team seats on the plan; the support team
  // can lift a suspension regardless (the seat then waits for the plan)
  if (!ctx.platform) assertMultiSeat(await seatSummary(ctx.companyId, ctx.ownerUserId));
  if (seat.userId) await assertCanTakeSeat(seat.userId, ctx.companyId, seat.id);
  const res = await prisma.employerTeamMember.updateMany({
    where: { id: seat.id, status: S.SUSPENDED },
    data: {
      status: S.ACTIVE,
      suspendedAt: null,
      suspendedById: null,
      suspendReason: null,
      suspendedByPlatform: false,
    },
  });
  if (res.count === 0) throw new AppError('This member changed a moment ago.', 409, 'CHANGED');
  const note = reason?.trim().slice(0, 500) || null;
  await recordTeamActivity({
    companyId: ctx.companyId,
    actorUserId: ctx.actorUserId,
    action: 'MEMBER_REACTIVATED',
    seatId: seat.id,
    targetUserId: seat.userId,
    targetEmail: seat.invitedEmail,
    data: ctx.platform ? { reason: note } : undefined,
    platform: ctx.platform,
    request: ctx.request,
  });
  if (seat.userId) {
    const { invalidateEntitlementCache } = await import('./entitlement.service');
    await invalidateEntitlementCache(seat.userId);
  }
  const member = await reachableUser(seat.userId);
  if (member) {
    const { teamMemberReactivatedEmail } = await import('../templates/email/team');
    await sendTeamEmail(
      member.email,
      teamMemberReactivatedEmail({
        name: member.firstName ?? 'there',
        companyName: ctx.companyName,
        dashboardUrl: appUrl('/employer'),
        byPlatform: ctx.platform,
      })
    );
    await tellTeamUser({
      userId: member.id,
      title: `Your access to ${ctx.companyName} is back`,
      message: 'You can work in the company again.',
      link: '/employer',
      type: 'SUCCESS',
      push: true,
    });
  }
  if (ctx.platform) {
    await tellOwnerOfPlatformChange(ctx, {
      summary: `reactivated ${seatLabel(seat, member)}`,
      reason: note,
    });
  }
  return { reactivated: true };
}

/** Take someone off the team (an open invitation is withdrawn instead). */
export async function removeMember(args: {
  ownerUserId: string;
  memberId: string;
  reason?: string | null;
}): Promise<void> {
  const head = await workspace(args.ownerUserId);
  const seat = await companySeat(head, args.memberId);
  if (seat.status === S.PENDING) {
    await revokeInvitation(args.ownerUserId, seat.id, args.reason);
    return;
  }
  const ctx = await workspace(args.ownerUserId, 'team.manage');
  await removeSeat(ctx, seat, args.reason);
}

const KEPT_OFF_NOTE = "Hire Adda's support team keeps this person off the team";

/**
 * Hire Adda's support team takes someone off a team (compliance, abuse, a
 * member who left the company and can't be removed by it). `keepOff`
 * (the default) keeps them off it until the support team lifts that; the
 * company may add them again otherwise. An open invitation is withdrawn
 * instead (nothing is kept off).
 */
export async function platformRemoveMember(
  adminUserId: string,
  seatId: string,
  reason: string,
  request?: RequestMeta | null,
  opts: { keepOff?: boolean } = {}
): Promise<void> {
  const { ctx, seat } = await platformSeat(adminUserId, seatId, request);
  if (seat.status === S.PENDING) {
    await revokeSeatInvitation(ctx, seat, reason);
    return;
  }
  await removeSeat(ctx, seat, reason, { keepOff: opts.keepOff ?? true });
}

async function removeSeat(
  ctx: TeamActor,
  seat: EmployerTeamMember,
  reason?: string | null,
  opts: { keepOff?: boolean } = {}
) {
  if (seat.status !== S.ACTIVE && seat.status !== S.SUSPENDED) {
    throw new AppError('This person is no longer on the team.', 409, 'NOT_ON_TEAM');
  }
  assertCanManageSeat(ctx, seat);
  const note = reason?.trim().slice(0, 500) || null;
  // Only Hire Adda's support team keeps someone off a team
  const keepOff = Boolean(ctx.platform && opts.keepOff);
  const withdrawn = await prisma.$transaction(async (tx) => {
    const res = await tx.employerTeamMember.updateMany({
      where: { id: seat.id, status: { in: [S.ACTIVE, S.SUSPENDED] } },
      data: {
        status: S.REVOKED,
        revokedAt: new Date(),
        revokedById: ctx.actorUserId,
        removeReason: note,
        inviteToken: null,
        inviteTokenHash: null,
      },
    });
    if (res.count === 0) throw new AppError('This member changed a moment ago.', 409, 'CHANGED');
    return keepOff ? keepOffTeam(tx, ctx, seat, note) : [];
  });
  await recordTeamActivity({
    companyId: ctx.companyId,
    actorUserId: ctx.actorUserId,
    action: 'MEMBER_REMOVED',
    seatId: seat.id,
    targetUserId: seat.userId,
    targetEmail: seat.invitedEmail,
    data: {
      previousRole: seat.role,
      reason: note,
      ...(ctx.platform ? { keptOff: keepOff } : {}),
    },
    platform: ctx.platform,
    request: ctx.request,
  });
  for (const invitation of withdrawn) {
    await recordTeamActivity({
      companyId: ctx.companyId,
      actorUserId: ctx.actorUserId,
      action: 'INVITE_REVOKED',
      seatId: invitation.id,
      targetEmail: invitation.invitedEmail,
      data: { reason: KEPT_OFF_NOTE },
      platform: true,
      request: ctx.request,
    });
  }
  if (seat.userId) {
    const { invalidateEntitlementCache } = await import('./entitlement.service');
    await invalidateEntitlementCache(seat.userId);
  }
  const member = await reachableUser(seat.userId);
  if (member) {
    const { teamMemberRemovedEmail } = await import('../templates/email/team');
    await sendTeamEmail(
      member.email,
      teamMemberRemovedEmail({
        name: member.firstName ?? 'there',
        companyName: ctx.companyName,
        reason: note,
        dashboardUrl: appUrl('/employer'),
        byPlatform: ctx.platform,
        keptOff: keepOff,
      })
    );
    await tellTeamUser({
      userId: member.id,
      title: `You were removed from ${ctx.companyName}'s team`,
      message: [
        note ?? 'You no longer have access to the company.',
        keepOff ? "You can't join its team again." : null,
      ]
        .filter(Boolean)
        .join(' '),
      link: '/employer',
      type: 'WARNING',
      push: true,
    });
  }
  if (ctx.platform) {
    await tellOwnerOfPlatformChange(ctx, {
      summary: `removed ${seatLabel(seat, member)} from the team`,
      reason: note,
      note: keepOff
        ? "It keeps them off the team: invitations to them, and requests to join from them, are refused until Hire Adda's support team lifts that."
        : 'You can invite them again if you need to.',
    });
  }
}

/**
 * Keep a removed member off the team (inside the removal's transaction): the
 * block on their account and every address they were on the team under,
 * and the invitations to them withdrawn. Returns those invitations.
 */
async function keepOffTeam(
  tx: Prisma.TransactionClient,
  ctx: TeamActor,
  seat: EmployerTeamMember,
  reason: string | null
): Promise<Array<{ id: string; invitedEmail: string }>> {
  const account = seat.userId
    ? await tx.user.findUnique({ where: { id: seat.userId }, select: { email: true } })
    : null;
  const emails = [
    ...new Set(
      [seat.invitedEmail, account?.email]
        .filter((e): e is string => Boolean(e))
        .map((e) => e.trim().toLowerCase())
    ),
  ];
  const data = {
    reason: reason ?? "Removed by Hire Adda's support team",
    seatId: seat.id,
    createdById: ctx.actorUserId,
  };
  const existing = await tx.companyTeamPlatformBlock.findFirst({
    where: {
      companyId: ctx.companyId,
      OR: [...(seat.userId ? [{ userId: seat.userId }] : []), { emails: { hasSome: emails } }],
    },
  });
  if (existing) {
    await tx.companyTeamPlatformBlock.update({
      where: { id: existing.id },
      data: {
        ...data,
        userId: seat.userId ?? existing.userId,
        emails: [...new Set([...existing.emails, ...emails])],
      },
    });
  } else {
    await tx.companyTeamPlatformBlock.create({
      data: { ...data, companyId: ctx.companyId, userId: seat.userId, emails },
    });
  }
  // Nothing waiting for them goes through
  const invitations = await tx.employerTeamMember.findMany({
    where: { companyId: ctx.companyId, status: S.PENDING, invitedEmail: { in: emails } },
    select: { id: true, invitedEmail: true },
  });
  if (invitations.length) {
    await tx.employerTeamMember.updateMany({
      where: { id: { in: invitations.map((i) => i.id) }, status: S.PENDING },
      data: {
        status: S.REVOKED,
        revokedAt: new Date(),
        revokedById: ctx.actorUserId,
        removeReason: KEPT_OFF_NOTE,
        inviteToken: null,
      },
    });
  }
  if (seat.userId) {
    await tx.companyJoinRequest.updateMany({
      where: {
        companyId: ctx.companyId,
        requesterUserId: seat.userId,
        status: CompanyJoinRequestStatus.PENDING,
      },
      data: {
        status: CompanyJoinRequestStatus.DECLINED,
        decidedBy: ctx.actorUserId,
        decidedAt: new Date(),
      },
    });
  }
  return invitations;
}

/** A member leaves the company's team (the owner hands the company over instead). */
export async function leaveTeam(userId: string, reason?: string | null) {
  const ctx = await getEmployerContext(userId);
  if (!ctx) throw new AppError("You're not on a company's team.", 400, 'NOT_ON_TEAM');
  if (ctx.isOwner || !ctx.seatId) {
    throw new AppError(
      'The owner can’t leave the company. Hand it over to a member first.',
      409,
      'OWNER_CANNOT_LEAVE'
    );
  }
  const note = reason?.trim().slice(0, 500) || null;
  const res = await prisma.employerTeamMember.updateMany({
    where: { id: ctx.seatId, status: { in: [S.ACTIVE, S.SUSPENDED] } },
    data: {
      status: S.REVOKED,
      revokedAt: new Date(),
      revokedById: userId,
      removeReason: note ?? 'Left the team',
    },
  });
  if (res.count === 0) throw new AppError("You're not on the team any more.", 409, 'NOT_ON_TEAM');
  await recordTeamActivity({
    companyId: ctx.companyId,
    actorUserId: userId,
    action: 'MEMBER_LEFT',
    seatId: ctx.seatId,
    targetUserId: userId,
    data: { reason: note },
  });
  const { invalidateEntitlementCache } = await import('./entitlement.service');
  await invalidateEntitlementCache(userId);
  const member = await prisma.user.findUnique({
    where: { id: userId },
    select: { firstName: true, lastName: true, email: true },
  });
  const memberName = displayName(member);
  const { teamMemberLeftEmail } = await import('../templates/email/team');
  for (const person of await teamManagers(ctx.companyId)) {
    await sendTeamEmail(
      person.email,
      teamMemberLeftEmail({
        name: person.firstName ?? 'there',
        companyName: ctx.companyName,
        memberName,
        memberEmail: member?.email ?? '',
        reason: note,
        teamUrl: appUrl('/employer/team'),
      })
    );
    await tellTeamUser({
      userId: person.id,
      title: `${memberName} left the team`,
      message: note ?? `They're no longer on ${ctx.companyName}'s team.`,
      link: '/employer/team',
    });
  }
  return { left: true };
}

// ── Handing the company over ────────────────────────────────────────────

/**
 * Move the company from its owner to an active member: the company, its
 * plan, credits, orders, invoices, billing details and quotes go with it.
 * Autopay that used the previous owner's payment method is switched off
 * (their cards and mandates stay theirs). The previous owner stays as an
 * Admin, or leaves the team (`keepPreviousOwner: false`, support only).
 */
async function handOver(args: {
  ctx: TeamActor;
  targetUserId: string;
  keepPreviousOwner: boolean;
  reason?: string | null;
}) {
  const { ctx } = args;
  const from = ctx.ownerUserId;
  const to = args.targetUserId;
  if (from === to) {
    throw new BadRequestError(
      ctx.platform ? 'This member already owns the company.' : 'You already own this company.'
    );
  }
  const targetSeat = await prisma.employerTeamMember.findFirst({
    where: { companyId: ctx.companyId, userId: to, status: S.ACTIVE },
  });
  if (!targetSeat) throw new NotFoundError('Pick an active member of the team.');
  const target = await prisma.user.findUnique({
    where: { id: to },
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      role: true,
      isActive: true,
      isSuspended: true,
      isEmailVerified: true,
      companyProfile: { select: { id: true } },
    },
  });
  if (!target || target.role !== Role.EMPLOYER || !target.isActive || target.isSuspended) {
    throw new AppError(
      'This member’s account can’t own a company right now.',
      409,
      'TARGET_INVALID'
    );
  }
  if (!target.isEmailVerified) {
    throw new AppError(
      'This member hasn’t confirmed their email address yet.',
      409,
      'TARGET_UNVERIFIED'
    );
  }
  if (target.companyProfile) {
    throw new AppError('This member already owns another company.', 409, 'TARGET_HAS_COMPANY');
  }
  const now = new Date();
  const note = args.reason?.trim().slice(0, 500) || null;
  let autopayStopped = false;

  await prisma.$transaction(async (tx) => {
    const previousOwnerEmail = (
      await tx.user.findUnique({ where: { id: from }, select: { email: true } })
    )?.email
      .trim()
      .toLowerCase();
    if (previousOwnerEmail) {
      // The previous owner's seat: an Admin, or a former member
      const seat = args.keepPreviousOwner
        ? {
            status: S.ACTIVE,
            revokedAt: null,
            revokedById: null,
            removeReason: null,
          }
        : {
            status: S.REVOKED,
            revokedAt: now,
            revokedById: ctx.actorUserId,
            removeReason: note ?? 'Ownership moved by Hire Adda support',
          };
      await tx.employerTeamMember.upsert({
        where: {
          companyId_invitedEmail: { companyId: ctx.companyId, invitedEmail: previousOwnerEmail },
        },
        update: {
          userId: from,
          role: TeamRole.ADMIN,
          ...seat,
          permissionGrants: [],
          permissionRevokes: [],
          suspendedAt: null,
          suspendedById: null,
          suspendReason: null,
          suspendedByPlatform: false,
          inviteToken: null,
          inviteTokenHash: null,
          inviteExpiresAt: null,
          joinedAt: now,
          source: TeamSeatSource.OWNERSHIP_TRANSFER,
        },
        create: {
          companyId: ctx.companyId,
          userId: from,
          invitedEmail: previousOwnerEmail,
          role: TeamRole.ADMIN,
          ...seat,
          invitedById: from,
          joinedAt: now,
          source: TeamSeatSource.OWNERSHIP_TRANSFER,
        },
      });
    }
    // The new owner's seat is kept (its history), marked OWNER
    await tx.employerTeamMember.update({
      where: { id: targetSeat.id },
      data: { role: TeamRole.OWNER, permissionGrants: [], permissionRevokes: [] },
    });
    const moved = await tx.companyProfile.updateMany({
      where: { id: ctx.companyId, userId: from },
      data: { userId: to },
    });
    if (moved.count === 0) {
      throw new AppError('The company changed a moment ago. Reload the page.', 409, 'CHANGED');
    }

    // The company's billing goes with it. Autopay on the previous owner's
    // payment method stops (their mandates and cards stay theirs).
    const autopay = await tx.subscription.updateMany({
      where: { userId: from, mandateId: { not: null } },
      data: { mandateId: null },
    });
    autopayStopped = autopay.count > 0;
    await tx.subscription.updateMany({ where: { userId: from }, data: { userId: to } });
    await tx.entitlement.updateMany({ where: { userId: from }, data: { userId: to } });
    await tx.order.updateMany({ where: { userId: from }, data: { userId: to } });
    await tx.invoice.updateMany({ where: { userId: from }, data: { userId: to } });
    await tx.billingAddress.updateMany({ where: { userId: from }, data: { userId: to } });
    await tx.refundRequest.updateMany({ where: { userId: from }, data: { userId: to } });
    await tx.billingLedger.updateMany({ where: { userId: from }, data: { userId: to } });
    await tx.payment.updateMany({ where: { userId: from }, data: { userId: to } });
    await tx.paymentAttempt.updateMany({ where: { userId: from }, data: { userId: to } });
    await tx.quoteRequest.updateMany({ where: { userId: from }, data: { userId: to } });
  });

  const { invalidateEntitlementCache } = await import('./entitlement.service');
  await Promise.all([invalidateEntitlementCache(from), invalidateEntitlementCache(to)]);

  await recordTeamActivity({
    companyId: ctx.companyId,
    actorUserId: ctx.actorUserId,
    action: 'OWNERSHIP_TRANSFERRED',
    seatId: targetSeat.id,
    targetUserId: to,
    targetEmail: target.email,
    data: {
      fromUserId: from,
      toUserId: to,
      autopayStopped,
      previousOwnerKept: args.keepPreviousOwner,
      ...(note ? { reason: note } : {}),
    },
    platform: ctx.platform,
    request: ctx.request,
  });

  const previous = await prisma.user.findUnique({
    where: { id: from },
    select: { id: true, email: true, firstName: true, lastName: true, isActive: true },
  });
  return { from, to, now, target, previous, autopayStopped };
}

/** Tell the new owner (email, in-app, WhatsApp as they allow). */
async function tellNewOwner(
  ctx: TeamActor,
  handed: Awaited<ReturnType<typeof handOver>>,
  keptPreviousOwner: boolean
): Promise<void> {
  const { teamOwnershipTransferredEmail } = await import('../templates/email/team');
  await sendTeamEmail(
    handed.target.email,
    teamOwnershipTransferredEmail({
      recipientName: handed.target.firstName ?? undefined,
      companyName: ctx.companyName,
      previousOwnerName: displayName(handed.previous),
      dashboardUrl: appUrl('/employer/team'),
      autopayStopped: handed.autopayStopped,
      byPlatform: ctx.platform,
      previousOwnerKept: keptPreviousOwner,
    })
  );
  await tellTeamUser({
    userId: handed.to,
    title: `You now own ${ctx.companyName}`,
    message: `${ctx.platform ? `${PLATFORM_NAME} made you the owner.` : `${displayName(handed.previous)} handed the company over to you.`}${handed.autopayStopped ? ' Autopay was switched off: set it up with your own payment method.' : ''}`,
    link: '/employer/team',
    type: 'SUCCESS',
    push: true,
  });
  await sendTeamWhatsapp(
    handed.to,
    async () => {
      const { teamOwnershipTransferredWhatsapp } = await import('../templates/whatsapp');
      return teamOwnershipTransferredWhatsapp(ctx.companyName, appUrl('/employer/team'));
    },
    'transferOwnership'
  );
}

/**
 * Hand the company to an active member (owner only, confirmed by typing the
 * company's name). The previous owner stays as an Admin.
 */
export async function transferOwnership(args: {
  currentOwnerUserId: string;
  targetUserId: string;
  confirmCompanyName?: string | null;
}): Promise<{ companyId: string; newOwnerUserId: string; autopayStopped: boolean }> {
  const ctx = await workspace(args.currentOwnerUserId);
  if (!ctx.isOwner) {
    throw new AppError('Only the company owner can hand it over.', 403, 'TEAM_OWNER_ONLY');
  }
  if (
    args.confirmCompanyName !== undefined &&
    (args.confirmCompanyName ?? '').trim().toLowerCase() !== ctx.companyName.trim().toLowerCase()
  ) {
    throw new BadRequestError("Type the company's name exactly as shown to confirm.");
  }
  const handed = await handOver({ ctx, targetUserId: args.targetUserId, keepPreviousOwner: true });
  await tellNewOwner(ctx, handed, true);
  if (handed.previous) {
    const { teamOwnershipHandedOverEmail } = await import('../templates/email/team');
    await sendTeamEmail(
      handed.previous.email,
      teamOwnershipHandedOverEmail({
        name: handed.previous.firstName ?? 'there',
        companyName: ctx.companyName,
        newOwnerName: displayName(handed.target),
        newOwnerEmail: handed.target.email,
        at: handed.now,
        dashboardUrl: appUrl('/employer'),
      })
    );
  }
  return {
    companyId: ctx.companyId,
    newOwnerUserId: handed.to,
    autopayStopped: handed.autopayStopped,
  };
}

/**
 * Hire Adda's support team moves a company to another active member: the
 * owner left the company or can't be reached, and the company asked (the
 * reason is required and recorded). Confirmed by typing the company's name.
 * The previous owner stays as an Admin unless `keepPreviousOwner` is false.
 */
export async function platformTransferOwnership(args: {
  adminUserId: string;
  companyId: string;
  targetUserId: string;
  reason: string;
  keepPreviousOwner: boolean;
  confirmCompanyName: string;
  request?: RequestMeta | null;
}): Promise<{ companyId: string; newOwnerUserId: string; autopayStopped: boolean }> {
  const ctx = await platformWorkspace(args.companyId, args.adminUserId, args.request);
  if (args.confirmCompanyName.trim().toLowerCase() !== ctx.companyName.trim().toLowerCase()) {
    throw new BadRequestError("Type the company's name exactly as shown to confirm.");
  }
  const reason = args.reason.trim();
  if (reason.length < 10) {
    throw new BadRequestError('Say why the company is changing hands (at least 10 characters).');
  }
  const handed = await handOver({
    ctx,
    targetUserId: args.targetUserId,
    keepPreviousOwner: args.keepPreviousOwner,
    reason,
  });
  await tellNewOwner(ctx, handed, args.keepPreviousOwner);
  if (handed.previous?.isActive) {
    const { teamOwnershipReassignedEmail } = await import('../templates/email/team');
    await sendTeamEmail(
      handed.previous.email,
      teamOwnershipReassignedEmail({
        name: handed.previous.firstName ?? 'there',
        companyName: ctx.companyName,
        newOwnerName: displayName(handed.target),
        newOwnerEmail: handed.target.email,
        reason,
        at: handed.now,
        kept: args.keepPreviousOwner,
        dashboardUrl: appUrl('/employer'),
      })
    );
    await tellTeamUser({
      userId: handed.previous.id,
      title: `${ctx.companyName} has a new owner`,
      message: `${PLATFORM_NAME} moved the company to ${displayName(handed.target)}. Reason: ${reason}`,
      link: '/employer',
      type: 'WARNING',
      push: true,
    });
  }
  return {
    companyId: ctx.companyId,
    newOwnerUserId: handed.to,
    autopayStopped: handed.autopayStopped,
  };
}

// ── Seats held by accounts that are going away ──────────────────────────

/**
 * Before an employer account is closed (deleted, or its deletion
 * requested): an owner with a team must hand the company over first; a
 * member's seats end (they'd otherwise linger with no one behind them), its
 * waiting requests to join are cancelled, and invitations it sent stay with
 * each company under its owner. Throws for an owner with members.
 */
export async function releaseSeatsForDeletedAccount(userId: string): Promise<void> {
  const owned = await prisma.companyProfile.findUnique({
    where: { userId },
    select: { id: true, companyName: true },
  });
  if (owned) {
    const members = await prisma.employerTeamMember.count({
      where: {
        companyId: owned.id,
        status: { in: [S.ACTIVE, S.SUSPENDED] },
        userId: { not: userId },
      },
    });
    if (members > 0) {
      throw new AppError(
        `${owned.companyName} has team members. Hand the company over to one of them (Team → Members) before closing the account.`,
        409,
        'OWNER_HAS_TEAM'
      );
    }
    // Nobody joins a company that is closing: open invitations are withdrawn
    // and waiting requests to join are answered
    const now = new Date();
    await prisma.employerTeamMember.updateMany({
      where: { companyId: owned.id, status: S.PENDING },
      data: {
        status: S.REVOKED,
        revokedAt: now,
        revokedById: userId,
        removeReason: "The company's owner closed the account",
        inviteToken: null,
      },
    });
    await prisma.companyJoinRequest
      .updateMany({
        where: { companyId: owned.id, status: CompanyJoinRequestStatus.PENDING },
        data: {
          status: CompanyJoinRequestStatus.DECLINED,
          decidedAt: now,
          decisionNote: "The company's owner closed the account.",
        },
      })
      .catch(() => {});
  }
  const seats = await prisma.employerTeamMember.findMany({
    where: { userId, status: { in: [S.ACTIVE, S.SUSPENDED, S.PENDING] } },
    select: { id: true, companyId: true },
  });
  if (seats.length) {
    await prisma.employerTeamMember.updateMany({
      where: { id: { in: seats.map((s) => s.id) } },
      data: {
        status: S.REVOKED,
        revokedAt: new Date(),
        revokedById: userId,
        removeReason: 'The account was closed',
        inviteToken: null,
        inviteTokenHash: null,
      },
    });
    for (const seat of seats) {
      await recordTeamActivity({
        companyId: seat.companyId,
        actorUserId: null,
        action: 'MEMBER_LEFT',
        seatId: seat.id,
        targetUserId: userId,
        data: { reason: 'The account was closed' },
      });
    }
  }
  await prisma.companyJoinRequest
    .updateMany({
      where: { requesterUserId: userId, status: CompanyJoinRequestStatus.PENDING },
      data: {
        status: CompanyJoinRequestStatus.CANCELLED,
        decidedAt: new Date(),
        decisionNote: 'The account was closed.',
      },
    })
    .catch(() => {});
  // Invitations they sent in other companies stay there, under each owner
  // (the seat's inviter must exist when the account is deleted)
  const invitedElsewhere = await prisma.employerTeamMember.findMany({
    where: { invitedById: userId, ...(owned ? { companyId: { not: owned.id } } : {}) },
    select: { companyId: true },
    distinct: ['companyId'],
  });
  for (const { companyId } of invitedElsewhere) {
    const company = await prisma.companyProfile.findUnique({
      where: { id: companyId },
      select: { userId: true },
    });
    if (!company?.userId || company.userId === userId) continue;
    await prisma.employerTeamMember.updateMany({
      where: { companyId, invitedById: userId },
      data: { invitedById: company.userId },
    });
  }
  const { invalidateEntitlementCache } = await import('./entitlement.service');
  await invalidateEntitlementCache(userId);
}

// ── Requests to join, for Hire Adda's support team ──────────────────────

/** Hire Adda's support team lifts a company's block on someone asking to join (an appeal). */
export async function platformUnblockRequester(args: {
  adminUserId: string;
  companyId: string;
  blockId: string;
  reason: string;
  request?: RequestMeta | null;
}) {
  const ctx = await platformWorkspace(args.companyId, args.adminUserId, args.request);
  const block = await prisma.companyTeamBlock.findFirst({
    where: { id: args.blockId, companyId: ctx.companyId },
  });
  if (!block) throw new NotFoundError('Block not found');
  await prisma.companyTeamBlock.delete({ where: { id: block.id } });
  const reason = args.reason.trim().slice(0, 500);
  await recordTeamActivity({
    companyId: ctx.companyId,
    actorUserId: ctx.actorUserId,
    action: 'REQUESTER_UNBLOCKED',
    targetUserId: block.userId,
    targetEmail: block.email,
    data: { reason },
    platform: true,
    request: ctx.request,
  });
  await tellOwnerOfPlatformChange(ctx, {
    summary: `lifted the block on ${block.email} asking to join`,
    reason,
  });
  return { unblocked: true };
}

/**
 * Hire Adda's support team lets someone it removed and kept off a team be
 * added again (an appeal, a mistake): the company may invite them, and
 * approve a request from them, once more.
 */
export async function platformLiftTeamBlock(args: {
  adminUserId: string;
  companyId: string;
  blockId: string;
  reason: string;
  request?: RequestMeta | null;
}) {
  const ctx = await platformWorkspace(args.companyId, args.adminUserId, args.request);
  const block = await prisma.companyTeamPlatformBlock.findFirst({
    where: { id: args.blockId, companyId: ctx.companyId },
  });
  if (!block) throw new NotFoundError('Block not found');
  const res = await prisma.companyTeamPlatformBlock.deleteMany({ where: { id: block.id } });
  if (res.count === 0) throw new AppError('This block was lifted a moment ago.', 409, 'CHANGED');
  const reason = args.reason.trim().slice(0, 500);
  const person = block.userId
    ? await prisma.user.findUnique({
        where: { id: block.userId },
        select: { firstName: true, lastName: true, email: true },
      })
    : null;
  await recordTeamActivity({
    companyId: ctx.companyId,
    actorUserId: ctx.actorUserId,
    action: 'PLATFORM_BLOCK_LIFTED',
    seatId: block.seatId,
    targetUserId: block.userId,
    targetEmail: person?.email ?? block.emails[0] ?? null,
    data: { reason, emails: block.emails },
    platform: true,
    request: ctx.request,
  });
  await tellOwnerOfPlatformChange(ctx, {
    summary: `lifted its block on ${person ? `${displayName(person)} (${person.email})` : (block.emails[0] ?? 'a former member')}`,
    reason,
    note: 'You can invite them to the team again, or approve a request from them.',
  });
  return { lifted: true };
}
