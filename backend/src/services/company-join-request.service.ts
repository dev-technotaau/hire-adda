import type { Prisma, TeamRole } from '@prisma/client';
import {
  CompanyIntegrityStatus,
  CompanyJoinRequestStatus,
  Role,
  TeamMemberStatus,
  TeamSeatSource,
} from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import {
  joinRequestApprovedEmail,
  joinRequestDeclinedEmail,
  joinRequestReceivedEmail,
} from '../templates/email/company-integrity';
import { frontendUrl } from './company-claim-notify';
import { sendIntegrityEmail } from './company-integrity-notify';
import { getIntegritySettings } from './company-integrity-settings.service';

/**
 * Requests to join a company's team
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The answer to "my company is already on Hire Adda": instead of a second
 * profile, the person asks the company to add them. The owner and the
 * members who may invite (team.invite) see the request once the requester
 * has confirmed their email, and approve it with a role, permissions and
 * title (an active seat on the team), decline it, or block the requester
 * (CompanyTeamBlock: their requests are refused from then on). Someone Hire
 * Adda's support team removed and keeps off the team
 * (CompanyTeamPlatformBlock) can't ask either, nor be approved.
 *
 * A requester has no company of their own and no seat elsewhere, and has one
 * request open at a time. Seats are a paid feature (`feature.multi_seat`, as
 * inviting is): an owner without it is asked to upgrade before approving.
 * Requests lapse after `joinRequests.expiryDays` (the integrity sweep).
 */

const S = CompanyJoinRequestStatus;

const REQUEST_SELECT = {
  id: true,
  status: true,
  message: true,
  title: true,
  role: true,
  decisionNote: true,
  createdAt: true,
  expiresAt: true,
  decidedAt: true,
  notifiedAt: true,
  companyId: true,
  requesterUserId: true,
} satisfies Prisma.CompanyJoinRequestSelect;

/** Whether the person can ask to join a company (no company, no seat, nothing pending). */
async function assertCanRequest(userId: string): Promise<{
  email: string;
  firstName: string | null;
  lastName: string | null;
  isEmailVerified: boolean;
}> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      role: true,
      email: true,
      firstName: true,
      lastName: true,
      isEmailVerified: true,
      companyProfile: { select: { id: true } },
    },
  });
  if (!user || user.role !== Role.EMPLOYER) {
    throw new AppError('Only an employer account can join a company team.', 403, 'NOT_EMPLOYER');
  }
  if (user.companyProfile) {
    throw new AppError(
      'Your account already has its own company. One account holds one company: use another account to join a different company.',
      409,
      'HAS_OWN_COMPANY'
    );
  }
  // A suspended seat still ties the account to its company
  const seat = await prisma.employerTeamMember.findFirst({
    where: {
      userId,
      status: { in: [TeamMemberStatus.ACTIVE, TeamMemberStatus.SUSPENDED] },
    },
    select: { id: true, company: { select: { companyName: true } } },
  });
  if (seat) {
    throw new AppError(
      `You're on ${seat.company.companyName}'s team. Leave it first: one account works in one company.`,
      409,
      'ALREADY_ON_TEAM'
    );
  }
  return user;
}

/** The company and its owner, if a request may go to it. */
async function joinableCompany(companyId: string) {
  const company = await prisma.companyProfile.findUnique({
    where: { id: companyId },
    select: {
      id: true,
      companyName: true,
      slug: true,
      mergedIntoId: true,
      integrityStatus: true,
      userId: true,
      user: { select: { id: true, role: true, isActive: true, isSuspended: true } },
    },
  });
  const owner = company?.user;
  if (
    !company ||
    company.mergedIntoId ||
    !owner ||
    owner.role !== Role.EMPLOYER ||
    !owner.isActive ||
    owner.isSuspended ||
    company.integrityStatus === CompanyIntegrityStatus.RESTRICTED
  ) {
    throw new AppError(
      "This company can't take requests to join right now. Write to support@hireadda.in if you need help.",
      409,
      'JOIN_TARGET_INVALID'
    );
  }
  return company;
}

/**
 * Refuse a request from someone the company blocked, or whom Hire Adda's
 * support team removed from its team and keeps off it. `unconfirmed`: the
 * address isn't proven theirs yet (registration), so neither is named.
 */
async function assertNotBlocked(
  company: { id: string; companyName: string },
  who: { userId?: string | null; email: string },
  opts: { unconfirmed?: boolean } = {}
): Promise<void> {
  const email = who.email.trim().toLowerCase();
  const { platformBlockFor } = await import('./team.service');
  if (await platformBlockFor(company.id, { userId: who.userId, email })) {
    throw opts.unconfirmed
      ? new AppError(
          "This company isn't taking requests to join from this email address.",
          403,
          'JOIN_REQUEST_BLOCKED'
        )
      : new AppError(
          `Hire Adda's support team removed you from ${company.companyName}'s team, so you can't ask to join it again. Write to support@hireadda.in if you think that's a mistake.`,
          403,
          'TEAM_PLATFORM_BLOCK'
        );
  }
  // A company that blocked this person doesn't hear from them again
  const blocked = await prisma.companyTeamBlock.findFirst({
    where: {
      companyId: company.id,
      OR: [...(who.userId ? [{ userId: who.userId }] : []), { email }],
    },
    select: { id: true },
  });
  if (blocked) {
    throw new AppError(
      opts.unconfirmed
        ? "This company isn't taking requests to join from this email address."
        : "This company isn't taking requests to join from your account.",
      403,
      'JOIN_REQUEST_BLOCKED'
    );
  }
}

/** Validate a join target at registration, before the account exists. */
export async function assertJoinTarget(companyId: string, email?: string | null): Promise<void> {
  const company = await joinableCompany(companyId);
  if (email) await assertNotBlocked(company, { email }, { unconfirmed: true });
}

/**
 * Ask to join a company. The company hears now if the requester's email is
 * confirmed; else when it is (company-integrity.service).
 */
export async function createJoinRequest(args: {
  userId: string;
  companyId: string;
  message?: string | null;
  /** Their job title at the company */
  title?: string | null;
}) {
  const user = await assertCanRequest(args.userId);
  const company = await joinableCompany(args.companyId);
  await assertNotBlocked(company, { userId: args.userId, email: user.email });
  const open = await prisma.companyJoinRequest.findFirst({
    where: { requesterUserId: args.userId, status: S.PENDING },
    select: { id: true, companyId: true },
  });
  if (open) {
    throw new AppError(
      open.companyId === args.companyId
        ? 'You already asked to join this company. We let you know when it answers.'
        : 'You already have a request to join a company waiting. Cancel it first to ask another.',
      409,
      'JOIN_REQUEST_OPEN'
    );
  }
  const settings = await getIntegritySettings();
  const request = await prisma.companyJoinRequest.create({
    data: {
      companyId: args.companyId,
      requesterUserId: args.userId,
      message: args.message?.trim().slice(0, 500) || null,
      title: args.title?.trim().slice(0, 80) || null,
      expiresAt: new Date(Date.now() + settings.joinRequests.expiryDays * 86_400_000),
    },
    select: REQUEST_SELECT,
  });
  if (user.isEmailVerified) await notifyJoinRequestPending(request.id);
  return request;
}

/** Who answers requests: the owner and every member who may invite (team.invite). */
async function deciders(
  companyId: string
): Promise<Array<{ id: string; email: string; firstName: string | null }>> {
  const { teamManagers } = await import('./team-notify');
  return teamManagers(companyId, 'team.invite');
}

/** Tell the company about a pending request (once). */
export async function notifyJoinRequestPending(requestId: string): Promise<void> {
  try {
    const claimed = await prisma.companyJoinRequest.updateMany({
      where: { id: requestId, status: S.PENDING, notifiedAt: null },
      data: { notifiedAt: new Date() },
    });
    if (claimed.count === 0) return;
    const request = await prisma.companyJoinRequest.findUniqueOrThrow({
      where: { id: requestId },
      select: {
        message: true,
        expiresAt: true,
        companyId: true,
        company: { select: { companyName: true } },
        requester: { select: { email: true, firstName: true, lastName: true } },
      },
    });
    const requesterName =
      `${request.requester.firstName ?? ''} ${request.requester.lastName ?? ''}`.trim() ||
      request.requester.email;
    const link = '/employer/team/requests?tab=join-requests';
    const { sendTeamWhatsapp, tellTeamUser } = await import('./team-notify');
    for (const person of await deciders(request.companyId)) {
      await sendIntegrityEmail(
        person.email,
        joinRequestReceivedEmail({
          name: person.firstName ?? 'there',
          companyName: request.company.companyName,
          requesterName,
          requesterEmail: request.requester.email,
          message: request.message,
          link: frontendUrl(link),
          expiresAt: request.expiresAt,
        })
      );
      // A team note (it was filed under company integrity until 11 Nov
      // 2026), pushed: someone waits on the answer
      await tellTeamUser({
        userId: person.id,
        title: `${requesterName} asked to join your team`,
        message: `Approve the request if they work with you at ${request.company.companyName}.`,
        link,
        metadata: { joinRequestId: requestId },
        push: true,
      });
      // Someone waits on the answer: WhatsApp too (11 Nov 2026)
      await sendTeamWhatsapp(
        person.id,
        async () => {
          const { teamJoinRequestWhatsapp } = await import('../templates/whatsapp');
          return teamJoinRequestWhatsapp(
            request.company.companyName,
            requesterName,
            frontendUrl(link)
          );
        },
        'teamJoinRequest'
      );
    }
  } catch (err) {
    logger.warn('Join request not announced', {
      requestId,
      err: err instanceof Error ? err.message : err,
    });
  }
}

export async function myJoinRequests(userId: string) {
  return prisma.companyJoinRequest.findMany({
    where: { requesterUserId: userId },
    orderBy: { createdAt: 'desc' },
    take: 20,
    select: {
      ...REQUEST_SELECT,
      company: {
        select: { id: true, companyName: true, slug: true, logo: true, isVerified: true },
      },
    },
  });
}

export async function cancelJoinRequest(userId: string, requestId: string) {
  const res = await prisma.companyJoinRequest.updateMany({
    where: { id: requestId, requesterUserId: userId, status: S.PENDING },
    data: { status: S.CANCELLED, decidedAt: new Date() },
  });
  if (res.count === 0) throw new AppError('No pending request to cancel.', 404, 'NOT_PENDING');
  return { cancelled: true };
}

/** The company this user answers requests for (team.invite). */
async function decidingCompany(
  userId: string
): Promise<{ id: string; companyName: string; ownerId: string }> {
  const { invitingWorkspace } = await import('./team.service');
  const ctx = await invitingWorkspace(userId);
  return { id: ctx.companyId, companyName: ctx.companyName, ownerId: ctx.ownerUserId };
}

/** Requests to join the company (announced ones: the requester confirmed their email). */
export async function incomingJoinRequests(userId: string) {
  const company = await decidingCompany(userId);
  // Lapsed ones first, so they read as such
  await expireJoinRequests();
  const rows = await prisma.companyJoinRequest.findMany({
    where: {
      companyId: company.id,
      // Never announced: the requester hasn't confirmed their email yet
      notifiedAt: { not: null },
    },
    orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    take: 200,
    select: {
      ...REQUEST_SELECT,
      decidedBy: true,
      requester: {
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          avatar: true,
          createdAt: true,
        },
      },
    },
  });
  const deciderIds = [
    ...new Set(rows.map((r) => r.decidedBy).filter((x): x is string => Boolean(x))),
  ];
  const [deciderRows, blocks, platformBlocks] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: deciderIds } },
      select: { id: true, firstName: true, lastName: true, email: true },
    }),
    prisma.companyTeamBlock.findMany({
      where: { companyId: company.id },
      select: { userId: true, email: true },
    }),
    // Hire Adda's support team's: the requester is kept off the team too
    prisma.companyTeamPlatformBlock.findMany({
      where: { companyId: company.id },
      select: { userId: true, emails: true },
    }),
  ]);
  const deciderName = new Map(
    deciderRows.map((u) => [
      u.id,
      [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || u.email,
    ])
  );
  const { keptOffMatcher } = await import('./team.service');
  const blocked = keptOffMatcher([
    ...blocks.map((b) => ({ userId: b.userId, emails: [b.email] })),
    ...platformBlocks,
  ]);
  return rows.map((r) => ({
    ...r,
    decidedByName: r.decidedBy ? (deciderName.get(r.decidedBy) ?? null) : null,
    blocked: blocked(r.requester.id, r.requester.email),
  }));
}

/**
 * Answer a request: approve (an active seat with the role, permissions and
 * title chosen), decline, or block (decline, and refuse their requests from
 * now on).
 */
export async function decideJoinRequest(args: {
  userId: string;
  requestId: string;
  decision: 'APPROVE' | 'DECLINE' | 'BLOCK';
  role?: TeamRole;
  /** The exact permissions for the seat; the role's preset when absent */
  permissions?: string[] | null;
  title?: string | null;
  note?: string | null;
}) {
  const company = await decidingCompany(args.userId);
  const request = await prisma.companyJoinRequest.findUnique({
    where: { id: args.requestId },
    select: {
      ...REQUEST_SELECT,
      requester: {
        select: {
          id: true,
          email: true,
          firstName: true,
          companyProfile: { select: { id: true } },
        },
      },
    },
  });
  if (!request || request.companyId !== company.id || !request.notifiedAt) {
    throw new AppError('Request not found', 404);
  }
  if (request.status !== S.PENDING) {
    throw new AppError('This request was already answered.', 409, 'ALREADY_DECIDED');
  }
  if (request.expiresAt.getTime() < Date.now()) {
    await prisma.companyJoinRequest.updateMany({
      where: { id: request.id, status: S.PENDING },
      data: { status: S.EXPIRED },
    });
    throw new AppError('This request has expired.', 410, 'JOIN_REQUEST_EXPIRED');
  }
  const note = args.note?.trim().slice(0, 500) || null;
  const now = new Date();
  const { recordTeamActivity, prepareSeat } = await import('./team.service');

  if (args.decision === 'DECLINE' || args.decision === 'BLOCK') {
    const won = await prisma.companyJoinRequest.updateMany({
      where: { id: request.id, status: S.PENDING },
      data: {
        status: S.DECLINED,
        decidedBy: args.userId,
        decidedAt: now,
        // The requester sees this note; a block's reason stays with the block
        decisionNote: args.decision === 'BLOCK' ? null : note,
      },
    });
    if (won.count === 0) {
      throw new AppError('This request was already answered.', 409, 'ALREADY_DECIDED');
    }
    await recordTeamActivity({
      companyId: company.id,
      actorUserId: args.userId,
      action: 'JOIN_REQUEST_DECLINED',
      targetUserId: request.requester.id,
      targetEmail: request.requester.email,
      data: { requestId: request.id, note, blocked: args.decision === 'BLOCK' },
    });
    if (args.decision === 'BLOCK') {
      await blockRequester({
        userId: args.userId,
        email: request.requester.email,
        requesterUserId: request.requester.id,
        reason: note,
      });
    }
    await sendIntegrityEmail(
      request.requester.email,
      joinRequestDeclinedEmail({
        name: request.requester.firstName ?? 'there',
        companyName: company.companyName,
        // A block isn't announced as one
        note: args.decision === 'BLOCK' ? null : note,
        link: frontendUrl('/employer/join-request'),
      })
    );
    const { tellTeamUser } = await import('./team-notify');
    await tellTeamUser({
      userId: request.requester.id,
      title: 'Request declined',
      message: `${company.companyName} didn't add you to its team.`,
      link: '/employer/join-request',
      push: true,
    });
    return { status: S.DECLINED, blocked: args.decision === 'BLOCK' };
  }

  if (request.requester.companyProfile) {
    throw new AppError(
      'This person has since created their own company, so they can’t join yours with this account.',
      409,
      'REQUESTER_HAS_COMPANY'
    );
  }
  // The role, permissions, plan, a free seat and the requester's account
  const seat = await prepareSeat({
    actorUserId: args.userId,
    role: args.role,
    permissions: args.permissions,
    joinerUserId: request.requester.id,
  });
  const email = request.requester.email.trim().toLowerCase();
  const title = args.title?.trim().slice(0, 80) || request.title || null;
  const seatRow = await prisma.$transaction(async (tx) => {
    const won = await tx.companyJoinRequest.updateMany({
      where: { id: request.id, status: S.PENDING },
      data: {
        status: S.APPROVED,
        role: seat.role,
        decidedBy: args.userId,
        decidedAt: now,
        decisionNote: note,
      },
    });
    if (won.count === 0) {
      throw new AppError('This request was already answered.', 409, 'ALREADY_DECIDED');
    }
    return tx.employerTeamMember.upsert({
      where: { companyId_invitedEmail: { companyId: company.id, invitedEmail: email } },
      create: {
        companyId: company.id,
        userId: request.requester.id,
        invitedEmail: email,
        role: seat.role,
        ...seat.overrides,
        title,
        status: TeamMemberStatus.ACTIVE,
        invitedById: args.userId,
        joinedAt: now,
        respondedAt: now,
        source: TeamSeatSource.JOIN_REQUEST,
      },
      update: {
        userId: request.requester.id,
        role: seat.role,
        ...seat.overrides,
        title,
        status: TeamMemberStatus.ACTIVE,
        invitedById: args.userId,
        joinedAt: now,
        respondedAt: now,
        revokedAt: null,
        revokedById: null,
        removeReason: null,
        suspendedAt: null,
        suspendedById: null,
        suspendReason: null,
        inviteToken: null,
        inviteTokenHash: null,
        inviteExpiresAt: null,
        source: TeamSeatSource.JOIN_REQUEST,
      },
      select: { id: true },
    });
  });
  await recordTeamActivity({
    companyId: company.id,
    actorUserId: args.userId,
    action: 'JOIN_REQUEST_APPROVED',
    seatId: seatRow.id,
    targetUserId: request.requester.id,
    targetEmail: email,
    data: { requestId: request.id, role: seat.role, permissions: seat.permissions, title, note },
  });
  const { invalidateEntitlementCache } = await import('./entitlement.service');
  await invalidateEntitlementCache(request.requester.id);
  await sendIntegrityEmail(
    request.requester.email,
    joinRequestApprovedEmail({
      name: request.requester.firstName ?? 'there',
      companyName: company.companyName,
      role: seat.role,
      note,
      dashboardUrl: frontendUrl('/employer'),
    })
  );
  const { tellTeamUser } = await import('./team-notify');
  await tellTeamUser({
    userId: request.requester.id,
    title: `You joined ${company.companyName}`,
    message: 'Your request was approved.',
    link: '/employer',
    type: 'SUCCESS',
    push: true,
  });
  return { status: S.APPROVED, role: seat.role };
}

// ── Blocked requesters ──────────────────────────────────────────────────

/** Refuse someone's requests to join from now on (by account and email). */
export async function blockRequester(args: {
  userId: string;
  email: string;
  requesterUserId?: string | null;
  reason?: string | null;
}) {
  const company = await decidingCompany(args.userId);
  const email = args.email.trim().toLowerCase();
  const block = await prisma.companyTeamBlock.upsert({
    where: { companyId_email: { companyId: company.id, email } },
    create: {
      companyId: company.id,
      email,
      userId: args.requesterUserId ?? null,
      reason: args.reason?.trim().slice(0, 500) || null,
      createdById: args.userId,
    },
    update: {
      userId: args.requesterUserId ?? undefined,
      reason: args.reason?.trim().slice(0, 500) || undefined,
    },
  });
  // Anything they have waiting goes too
  await prisma.companyJoinRequest.updateMany({
    where: {
      companyId: company.id,
      status: S.PENDING,
      OR: [
        ...(args.requesterUserId ? [{ requesterUserId: args.requesterUserId }] : []),
        { requester: { email } },
      ],
    },
    data: { status: S.DECLINED, decidedBy: args.userId, decidedAt: new Date() },
  });
  const { recordTeamActivity } = await import('./team.service');
  await recordTeamActivity({
    companyId: company.id,
    actorUserId: args.userId,
    action: 'REQUESTER_BLOCKED',
    targetUserId: args.requesterUserId ?? null,
    targetEmail: email,
    data: { reason: args.reason ?? null },
  });
  return block;
}

/**
 * Block someone by email from asking to join, before they ever ask (a
 * former employee, say). Someone on the team is suspended or removed
 * instead; the owner can't be blocked.
 */
export async function blockPerson(args: { userId: string; email: string; reason?: string | null }) {
  const company = await decidingCompany(args.userId);
  const email = args.email.trim().toLowerCase();
  const account = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (account) {
    if (account.id === company.ownerId) {
      throw new AppError("That's the company's owner.", 400, 'IS_OWNER');
    }
    const onTeam = await prisma.employerTeamMember.count({
      where: {
        companyId: company.id,
        userId: account.id,
        status: { in: [TeamMemberStatus.ACTIVE, TeamMemberStatus.SUSPENDED] },
      },
    });
    if (onTeam > 0) {
      throw new AppError(
        "They're on the team: suspend or remove them instead.",
        409,
        'ALREADY_MEMBER'
      );
    }
  }
  return blockRequester({
    userId: args.userId,
    email,
    requesterUserId: account?.id ?? null,
    reason: args.reason ?? null,
  });
}

/**
 * The company's blocks, and the people Hire Adda's support team removed and
 * keeps off its team (`byPlatform`: only the support team lifts those).
 */
export async function listRequesterBlocks(userId: string) {
  const company = await decidingCompany(userId);
  const [rows, platformRows] = await Promise.all([
    prisma.companyTeamBlock.findMany({
      where: { companyId: company.id },
      orderBy: { createdAt: 'desc' },
      take: 200,
    }),
    prisma.companyTeamPlatformBlock.findMany({
      where: { companyId: company.id },
      orderBy: { createdAt: 'desc' },
      take: 200,
    }),
  ]);
  const people = await prisma.user.findMany({
    where: {
      id: {
        in: [
          ...rows.map((r) => r.createdById),
          ...rows.map((r) => r.userId).filter((x): x is string => Boolean(x)),
          ...platformRows.map((r) => r.userId).filter((x): x is string => Boolean(x)),
        ],
      },
    },
    select: { id: true, firstName: true, lastName: true, email: true },
  });
  const name = new Map(
    people.map((u) => [u.id, [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || u.email])
  );
  return [
    ...platformRows.map((r) => ({
      id: r.id,
      email: r.emails[0] ?? '',
      emails: r.emails,
      name: r.userId ? (name.get(r.userId) ?? null) : null,
      reason: r.reason,
      createdAt: r.createdAt,
      // The admin isn't named to the company
      createdBy: "Hire Adda's support team",
      byPlatform: true,
    })),
    ...rows.map((r) => ({
      id: r.id,
      email: r.email,
      emails: [r.email],
      name: r.userId ? (name.get(r.userId) ?? null) : null,
      reason: r.reason,
      createdAt: r.createdAt,
      createdBy: name.get(r.createdById) ?? null,
      byPlatform: false,
    })),
  ];
}

export async function unblockRequester(userId: string, blockId: string) {
  const company = await decidingCompany(userId);
  const block = await prisma.companyTeamBlock.findFirst({
    where: { id: blockId, companyId: company.id },
  });
  if (!block) {
    const platformBlock = await prisma.companyTeamPlatformBlock.findFirst({
      where: { id: blockId, companyId: company.id },
      select: { id: true },
    });
    if (platformBlock) {
      throw new AppError(
        "Hire Adda's support team removed this person from your team and keeps them off it, so only it can lift this. Write to support@hireadda.in.",
        403,
        'TEAM_PLATFORM_HOLD'
      );
    }
    throw new AppError('Block not found', 404);
  }
  await prisma.companyTeamBlock.delete({ where: { id: block.id } });
  const { recordTeamActivity } = await import('./team.service');
  await recordTeamActivity({
    companyId: company.id,
    actorUserId: userId,
    action: 'REQUESTER_UNBLOCKED',
    targetUserId: block.userId,
    targetEmail: block.email,
  });
  return { unblocked: true };
}

/** Requests past their date lapse (the integrity sweep). */
export async function expireJoinRequests(): Promise<number> {
  // Read first, so each request closed has its own entry (audit/system-changes.ts)
  const due = await prisma.companyJoinRequest.findMany({
    where: { status: S.PENDING, expiresAt: { lt: new Date() } },
    select: { id: true, requesterUserId: true, companyId: true },
    take: 5000,
  });
  if (due.length === 0) return 0;
  const ids = due.map((r) => r.id);
  const res = await prisma.companyJoinRequest.updateMany({
    where: { id: { in: ids }, status: S.PENDING },
    data: { status: S.EXPIRED },
  });
  if (res.count > 0) {
    // Not one answered while this ran
    const ended = new Set(
      (
        await prisma.companyJoinRequest.findMany({
          where: { id: { in: ids }, status: S.EXPIRED },
          select: { id: true },
        })
      ).map((r) => r.id)
    );
    const { recordSystemChanges, changed } = await import('../audit/system-changes');
    await recordSystemChanges(
      'COMPANY_JOIN_REQUEST_EXPIRED',
      'CompanyJoinRequest',
      due
        .filter((r) => ended.has(r.id))
        .map((r) => ({
          entityId: r.id,
          subjectId: r.requesterUserId,
          changes: changed('status', S.PENDING, S.EXPIRED),
          details: { companyId: r.companyId },
        })),
      'No one answered it in time'
    );
  }
  return res.count;
}

/** A requester who sets up their own company gives up waiting. */
export async function cancelPendingForRequester(userId: string): Promise<void> {
  await prisma.companyJoinRequest
    .updateMany({
      where: { requesterUserId: userId, status: S.PENDING },
      data: {
        status: S.CANCELLED,
        decidedAt: new Date(),
        decisionNote: 'The requester created their own company.',
      },
    })
    .catch(() => {});
}
