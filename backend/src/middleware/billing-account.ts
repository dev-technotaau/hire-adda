import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { AppError } from './error';
import { loadEmployerContext } from './team-permission';
import { inactiveSeatError } from '../services/employer-context.service';

/**
 * The account a billing request works on
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Plans, credits, orders, invoices, billing addresses, refunds and quotes
 * are the company's, kept under its owner's account (team members draw on
 * the same plan: entitlement.service resolveBillingUserId). On a billing
 * router, `billingAccount()` points the request at that account
 * (`req.billingUserId`) and checks the team member may: `billing.view` to
 * read, `billing.manage` to buy or change anything. Anyone not on a team
 * works on their own account, as before. Controllers read it through
 * `billingUserIdOf(req)`; the person (`req.user.id`) stays the actor in
 * audit trails and order notes. A member whose seat the plan doesn't cover
 * (NO_SEAT) keeps billing, so they can renew the plan that covers it.
 *
 * Saved cards and autopay mandates stay personal (no billingAccount).
 */

export function billingAccount(mode: 'auto' | 'view' | 'manage' = 'auto'): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      if (!req.user) return next();
      const ctx = await loadEmployerContext(req);
      if (!ctx) {
        req.billingUserId = req.user.id;
        return next();
      }
      if (ctx.status === 'SUSPENDED') throw inactiveSeatError(ctx);
      const reading = req.method === 'GET' || req.method === 'HEAD';
      const need =
        mode === 'view' || (mode === 'auto' && reading) ? 'billing.view' : 'billing.manage';
      if (!ctx.permissions.includes(need)) {
        const err = new AppError(
          need === 'billing.view'
            ? `Your role at ${ctx.companyName} doesn't include seeing billing. Ask the company's owner or an admin if you need it.`
            : `Your role at ${ctx.companyName} doesn't include buying or managing plans. Ask the company's owner or an admin if you need it.`,
          403,
          'TEAM_PERMISSION_DENIED'
        ) as AppError & { details?: unknown };
        err.details = [{ code: 'team_permission', permission: need }];
        throw err;
      }
      req.billingUserId = ctx.ownerUserId;
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** The account to bill or read: the company's (set by `billingAccount`), else the caller's own. */
export function billingUserIdOf(req: Pick<Request, 'billingUserId' | 'user'>): string {
  return req.billingUserId ?? req.user!.id;
}
