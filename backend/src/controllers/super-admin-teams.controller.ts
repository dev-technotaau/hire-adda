import type { Request, Response, NextFunction } from 'express';
import * as svc from '../services/super-admin-teams.service';
import * as teamService from '../services/team.service';
import { AppError } from '../exceptions';
import type { TeamListFilter, TeamListSort } from '../services/super-admin-teams.service';
import { readListSort } from '../utils/list-sort';

/** The admin and where the request came from, for the audit entry. */
function actor(req: Request): { adminUserId: string; request: teamService.RequestMeta } {
  if (!req.user) throw new AppError('Not authorized', 401);
  return {
    adminUserId: req.user.id,
    request: { ip: req.ip ?? null, userAgent: req.get('User-Agent') ?? null },
  };
}

export const list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const result = await svc.listTeams({
      query: typeof req.query.query === 'string' ? req.query.query : undefined,
      filter: req.query.filter as TeamListFilter | undefined,
      sort: req.query.sort as TeamListSort | undefined,
      columnSort: readListSort(req.query),
      page: req.query.page ? Number(req.query.page) : 1,
      limit: req.query.limit ? Number(req.query.limit) : 25,
    });
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
};

export const stats = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    res.status(200).json({ status: 'success', data: await svc.getTeamStats() });
  } catch (err) {
    next(err);
  }
};

export const detail = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const result = await svc.getTeamDetail(String(req.params.companyId));
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
};

export const activity = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const result = await svc.listCompanyTeamActivity(String(req.params.companyId), {
      before: typeof req.query.before === 'string' ? req.query.before : null,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
    });
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
};

export const updateMember = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { adminUserId, request } = actor(req);
    const result = await teamService.platformUpdateMember(
      adminUserId,
      String(req.params.memberId),
      req.body,
      request
    );
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
};

export const suspend = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { adminUserId, request } = actor(req);
    const result = await teamService.platformSuspendMember(
      adminUserId,
      String(req.params.memberId),
      req.body.reason,
      request
    );
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
};

export const reactivate = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { adminUserId, request } = actor(req);
    const result = await teamService.platformReactivateMember(
      adminUserId,
      String(req.params.memberId),
      req.body.reason,
      request
    );
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
};

/**
 * Take someone off a team, kept off it unless `keepOff` is false (an open
 * invitation is withdrawn instead).
 */
export const forceRevoke = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { adminUserId, request } = actor(req);
    await teamService.platformRemoveMember(
      adminUserId,
      String(req.params.memberId),
      req.body.reason,
      request,
      { keepOff: req.body.keepOff }
    );
    res.status(200).json({ status: 'success' });
  } catch (err) {
    next(err);
  }
};

export const revokeInvitation = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { adminUserId, request } = actor(req);
    const result = await teamService.platformRevokeInvitation(
      adminUserId,
      String(req.params.memberId),
      req.body.reason,
      request
    );
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
};

export const transferOwnership = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { adminUserId, request } = actor(req);
    const result = await teamService.platformTransferOwnership({
      adminUserId,
      companyId: String(req.params.companyId),
      targetUserId: req.body.targetUserId,
      reason: req.body.reason,
      keepPreviousOwner: req.body.keepPreviousOwner,
      confirmCompanyName: req.body.confirmCompanyName,
      request,
    });
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
};

export const unblock = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { adminUserId, request } = actor(req);
    const result = await teamService.platformUnblockRequester({
      adminUserId,
      companyId: String(req.params.companyId),
      blockId: String(req.params.blockId),
      reason: req.body.reason,
      request,
    });
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
};

/** Let someone the support team kept off a team be added to it again. */
export const liftPlatformBlock = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { adminUserId, request } = actor(req);
    const result = await teamService.platformLiftTeamBlock({
      adminUserId,
      companyId: String(req.params.companyId),
      blockId: String(req.params.blockId),
      reason: req.body.reason,
      request,
    });
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
};
