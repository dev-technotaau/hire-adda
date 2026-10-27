import type { NextFunction, Request, Response } from 'express';
import { Role } from '@prisma/client';
import { evaluateIdentity, publicMatches } from '../services/company-identity.service';
import {
  confirmUnclaimedMatch,
  employerIntegrityStatus,
  listOwnerAlerts,
  reportCompany,
  respondToOwnerAlert,
} from '../services/company-integrity.service';
import {
  cancelJoinRequest,
  createJoinRequest,
  decideJoinRequest,
  incomingJoinRequests,
  myJoinRequests,
} from '../services/company-join-request.service';
import { fieldError } from '../services/company-claim.service';

/**
 * /api/v1/company-identity: duplicate checks, reports and team joining for
 * the people involved (company integrity). The check and the report are open
 * to anyone; the rest is for employers.
 */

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

const id = (req: Request) => String(req.params.id);

/**
 * Is this company already on Hire Adda? Registration's first step asks
 * before the account exists; a signed-in employer's own company is left out.
 */
export const check = wrap(async (req, res) => {
  let excludeCompanyId: string | null = null;
  if (req.user?.role === Role.EMPLOYER) {
    // The company they work in (theirs, or their team's) doesn't collide with itself
    const { findAccessibleCompany } = await import('../services/employer-context.service');
    const own = await findAccessibleCompany(req.user.id, { id: true });
    excludeCompanyId = own?.id ?? null;
  }
  const verdict = await evaluateIdentity(
    { companyName: req.body.companyName, website: req.body.website, email: req.body.email },
    { excludeCompanyId, checkEmailDomain: !excludeCompanyId && Boolean(req.body.email) }
  );
  res.json({
    success: true,
    data: {
      decision: verdict.decision,
      field: verdict.field,
      message: verdict.message,
      confirmKeys: verdict.confirmKeys,
      matches: publicMatches(verdict),
    },
  });
});

export const report = wrap(async (req, res) => {
  if (!req.user && !req.body.email) {
    throw fieldError('email', 'Enter your email so we can tell you we received the report');
  }
  const result = await reportCompany({
    companyId: req.body.companyId,
    reason: req.body.reason,
    message: req.body.message ?? null,
    reporterUserId: req.user?.id ?? null,
    reporterEmail: req.user ? null : req.body.email,
    reporterName: req.body.name ?? null,
  });
  res.status(201).json({ success: true, data: result });
});

export const me = wrap(async (req, res) => {
  res.json({ success: true, data: await employerIntegrityStatus(req.user!.id) });
});

export const createJoin = wrap(async (req, res) => {
  const result = await createJoinRequest({
    userId: req.user!.id,
    companyId: req.body.companyId,
    message: req.body.message ?? null,
    title: req.body.title ?? null,
  });
  res.status(201).json({ success: true, data: result });
});

export const mineJoin = wrap(async (req, res) => {
  res.json({ success: true, data: await myJoinRequests(req.user!.id) });
});

export const cancelJoin = wrap(async (req, res) => {
  res.json({ success: true, data: await cancelJoinRequest(req.user!.id, id(req)) });
});

export const incomingJoin = wrap(async (req, res) => {
  res.json({ success: true, data: await incomingJoinRequests(req.user!.id) });
});

export const decideJoin = wrap(async (req, res) => {
  const result = await decideJoinRequest({
    userId: req.user!.id,
    requestId: id(req),
    decision: req.body.decision,
    role: req.body.role,
    permissions: req.body.permissions ?? null,
    title: req.body.title ?? null,
    note: req.body.note ?? null,
  });
  res.json({ success: true, data: result });
});

export const confirmMatch = wrap(async (req, res) => {
  res.json({ success: true, data: await confirmUnclaimedMatch(req.user!.id, id(req)) });
});

export const alerts = wrap(async (req, res) => {
  res.json({ success: true, data: await listOwnerAlerts(req.user!.id) });
});

export const respondAlert = wrap(async (req, res) => {
  const result = await respondToOwnerAlert({
    userId: req.user!.id,
    caseId: id(req),
    response: req.body.response,
    message: req.body.message ?? null,
  });
  res.json({ success: true, data: result });
});
