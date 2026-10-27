import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { Role } from '@prisma/client';
import { AppError } from './error';
import { TEAM_PERMISSIONS, type TeamPermission } from '../config/team-permissions';
import {
  getEmployerContext,
  inactiveSeatError,
  touchSeatActivity,
  type EmployerContext,
} from '../services/employer-context.service';

/**
 * Team permissions on employer routes
 * ═══════════════════════════════════════════════════════════════════════
 *
 *   router.post('/', protect, restrictTo(Role.EMPLOYER),
 *     requireTeamPermission('jobs.manage'), controller.create)
 *
 * The owner passes everything. A team member passes with every listed
 * permission (config/team-permissions.ts) and is refused with 403
 * TEAM_PERMISSION_DENIED otherwise, TEAM_ACCESS_SUSPENDED while the company
 * has their seat suspended, or 402 TEAM_SEAT_NOT_COVERED while its plan
 * doesn't cover the seat (employer-context.service seatCovered). An
 * employer in no company passes
 * through untouched: the handler answers as it always did (a 404 that sends
 * them to set up their company). Other roles pass through too.
 *
 * The workspace is looked up once per request (`req.employerContext`).
 */

const LABEL = new Map<string, string>(TEAM_PERMISSIONS.map((p) => [p.key, p.label]));

/** The request's employer workspace, looked up once. Null for none. */
export async function loadEmployerContext(req: Request): Promise<EmployerContext | null> {
  if (req.employerContext !== undefined) return req.employerContext;
  if (!req.user || req.user.role !== Role.EMPLOYER) {
    req.employerContext = null;
    return null;
  }
  req.employerContext = await getEmployerContext(req.user.id);
  return req.employerContext;
}

/** Refuse unless the employer's seat holds every permission (the owner always does). */
export function requireTeamPermission(...permissions: TeamPermission[]): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const ctx = await loadEmployerContext(req);
      if (!ctx) return next();
      if (ctx.status !== 'ACTIVE') throw inactiveSeatError(ctx);
      const missing = permissions.find((p) => !ctx.permissions.includes(p));
      if (missing) {
        const err = new AppError(
          `Your role at ${ctx.companyName} doesn't include "${LABEL.get(missing) ?? missing}". Ask the company's owner or an admin if you need it.`,
          403,
          'TEAM_PERMISSION_DENIED'
        ) as AppError & { details?: unknown };
        err.details = [{ code: 'team_permission', permission: missing }];
        throw err;
      }
      touchSeatActivity(ctx);
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** Refuse unless the seat holds at least one of the permissions (e.g. a profile seen from applicants or the CV database). */
export function requireAnyTeamPermission(...permissions: TeamPermission[]): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const ctx = await loadEmployerContext(req);
      if (!ctx) return next();
      if (ctx.status !== 'ACTIVE') throw inactiveSeatError(ctx);
      if (!permissions.some((p) => ctx.permissions.includes(p))) {
        const err = new AppError(
          `Your role at ${ctx.companyName} doesn't include ${permissions.map((p) => `"${LABEL.get(p) ?? p}"`).join(' or ')}. Ask the company's owner or an admin if you need it.`,
          403,
          'TEAM_PERMISSION_DENIED'
        ) as AppError & { details?: unknown };
        err.details = [{ code: 'team_permission', permission: permissions[0] }];
        throw err;
      }
      touchSeatActivity(ctx);
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** Anyone working in the company may: only a suspended seat is refused. */
export const requireTeamSeat: RequestHandler = requireTeamPermission();

/** Only the company's owner (handing the company over, saved payment methods, autopay). */
export function requireCompanyOwner(what: string): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const ctx = await loadEmployerContext(req);
      if (ctx && !ctx.isOwner) {
        if (ctx.status !== 'ACTIVE') throw inactiveSeatError(ctx);
        throw new AppError(
          `Only the owner of ${ctx.companyName} can ${what}.`,
          403,
          'TEAM_OWNER_ONLY'
        );
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}
