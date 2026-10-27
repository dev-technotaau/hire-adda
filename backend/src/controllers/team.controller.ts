import type { Request, Response, NextFunction } from 'express';
import { TeamRole } from '@prisma/client';
import * as teamService from '../services/team.service';
import {
  blockPerson,
  decideJoinRequest,
  incomingJoinRequests,
  listRequesterBlocks,
  unblockRequester,
} from '../services/company-join-request.service';
import { AppError } from '../exceptions';

/** /api/v1/employer/team: the company's team, invitations and requests to join. */

type Handler = (req: Request, res: Response) => Promise<void>;
const wrap =
  (fn: Handler) =>
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await fn(req, res);
    } catch (err) {
      next(err);
    }
  };

const me = (req: Request): string => {
  if (!req.user) throw new AppError('Not authorized', 401);
  return req.user.id;
};
const param = (req: Request, key: 'id' | 'token') => String(req.params[key] ?? '');
const ok = (res: Response, data: unknown, status = 200) =>
  res.status(status).json({ status: 'success', data });

// ── The caller's own place ──────────────────────────────────────────────

export const myTeam = wrap(async (req, res) => {
  ok(res, await teamService.getMyTeam(me(req)));
});

export const catalog = wrap(async (_req, res) => {
  ok(res, teamService.getTeamCatalog());
});

export const myPreferences = wrap(async (req, res) => {
  ok(res, await teamService.getMyPreferences(me(req)));
});

export const saveMyPreferences = wrap(async (req, res) => {
  ok(res, await teamService.saveMyPreferences(me(req), req.body.notificationPreferences));
});

export const leave = wrap(async (req, res) => {
  ok(res, await teamService.leaveTeam(me(req), req.body?.reason ?? null));
});

// ── Members ─────────────────────────────────────────────────────────────

export const list = wrap(async (req, res) => {
  const former = (req.query as { former?: boolean }).former === true;
  ok(res, await teamService.listTeamMembers(me(req), { includeFormer: former }));
});

export const usage = wrap(async (req, res) => {
  const days = (req.query as { days?: number }).days ?? 30;
  ok(res, await teamService.getTeamUsage(me(req), days));
});

export const activity = wrap(async (req, res) => {
  const q = req.query as { before?: string; limit?: number; action?: string; seat?: string };
  ok(
    res,
    await teamService.listTeamActivity(me(req), {
      before: q.before ?? null,
      limit: q.limit,
      action: q.action ?? null,
      seatId: q.seat ?? null,
    })
  );
});

export const updateMember = wrap(async (req, res) => {
  ok(
    res,
    await teamService.updateMember(me(req), param(req, 'id'), {
      role: req.body.role,
      permissions: req.body.permissions,
      title: req.body.title,
    })
  );
});

export const suspend = wrap(async (req, res) => {
  ok(res, await teamService.suspendMember(me(req), param(req, 'id'), req.body?.reason ?? null));
});

export const reactivate = wrap(async (req, res) => {
  ok(res, await teamService.reactivateMember(me(req), param(req, 'id')));
});

export const remove = wrap(async (req, res) => {
  await teamService.removeMember({
    ownerUserId: me(req),
    memberId: param(req, 'id'),
    reason: req.body?.reason ?? null,
  });
  ok(res, { removed: true });
});

/** Older clients: { role } only (resets permissions to the role's preset). */
export const changeRole = wrap(async (req, res) => {
  const role = String(req.body?.role ?? '').toUpperCase() as TeamRole;
  if (!Object.values(TeamRole).includes(role)) {
    throw new AppError('Pick one of the team roles.', 400, 'VALIDATION_ERROR');
  }
  ok(res, await teamService.changeRole({ ownerUserId: me(req), memberId: param(req, 'id'), role }));
});

export const transferOwnership = wrap(async (req, res) => {
  ok(
    res,
    await teamService.transferOwnership({
      currentOwnerUserId: me(req),
      targetUserId: req.body.targetUserId,
      confirmCompanyName: req.body.confirmCompanyName,
    })
  );
});

// ── Invitations: the company's side ─────────────────────────────────────

export const invitations = wrap(async (req, res) => {
  const status = (
    req.query as { status?: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | 'REVOKED' }
  ).status;
  ok(res, await teamService.listInvitations(me(req), { status }));
});

export const invite = wrap(async (req, res) => {
  ok(
    res,
    await teamService.inviteMembers({
      userId: me(req),
      invites: req.body.invites,
      message: req.body.message ?? null,
    }),
    201
  );
});

/** Older clients: one { email, role }. */
export const inviteOne = wrap(async (req, res) => {
  ok(
    res,
    await teamService.inviteMember({
      ownerUserId: me(req),
      email: req.body.email,
      role: (req.body.role as TeamRole | undefined) ?? TeamRole.RECRUITER,
    }),
    201
  );
});

export const resend = wrap(async (req, res) => {
  ok(res, await teamService.resendInvitation(me(req), param(req, 'id')));
});

export const revoke = wrap(async (req, res) => {
  ok(res, await teamService.revokeInvitation(me(req), param(req, 'id'), req.body?.reason ?? null));
});

// ── Requests to join ────────────────────────────────────────────────────

export const joinRequests = wrap(async (req, res) => {
  ok(res, await incomingJoinRequests(me(req)));
});

export const decideJoin = wrap(async (req, res) => {
  ok(
    res,
    await decideJoinRequest({
      userId: me(req),
      requestId: param(req, 'id'),
      decision: req.body.decision,
      role: req.body.role,
      permissions: req.body.permissions ?? null,
      title: req.body.title ?? null,
      note: req.body.note ?? null,
    })
  );
});

export const blocks = wrap(async (req, res) => {
  ok(res, await listRequesterBlocks(me(req)));
});

export const block = wrap(async (req, res) => {
  ok(
    res,
    await blockPerson({ userId: me(req), email: req.body.email, reason: req.body.reason ?? null }),
    201
  );
});

export const unblock = wrap(async (req, res) => {
  ok(res, await unblockRequester(me(req), param(req, 'id')));
});

// ── Invitations: the invitee's side ─────────────────────────────────────

export const previewInvitation = wrap(async (req, res) => {
  ok(res, await teamService.previewInvitation(param(req, 'token'), req.user?.id ?? null));
});

export const acceptInvitation = wrap(async (req, res) => {
  ok(res, await teamService.acceptInvitation({ userId: me(req), token: param(req, 'token') }));
});

export const declineInvitation = wrap(async (req, res) => {
  ok(
    res,
    await teamService.declineInvitation({
      token: param(req, 'token'),
      userId: req.user?.id ?? null,
      reason: req.body?.reason ?? null,
    })
  );
});

export const myInvitations = wrap(async (req, res) => {
  ok(res, await teamService.myInvitations(me(req)));
});

export const acceptMine = wrap(async (req, res) => {
  ok(res, await teamService.acceptInvitation({ userId: me(req), seatId: param(req, 'id') }));
});

export const declineMine = wrap(async (req, res) => {
  ok(
    res,
    await teamService.declineInvitation({
      seatId: param(req, 'id'),
      userId: me(req),
      reason: req.body?.reason ?? null,
    })
  );
});
