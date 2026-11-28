import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../exceptions';
import {
  anonymousState,
  candidateConnectRequests,
  requestConnect,
  respondToConnect,
  setAnonymous,
  withdrawConnect,
} from '../services/anonymous-profile.service';

/**
 * The anonymous profile (STAGE-FEATURES.md EP4, §9.4): the candidate's
 * switch and their requests to connect, an employer's request, and the
 * staff editor's switch (services/anonymous-profile.service.ts).
 */

const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

const me = (req: Request) => {
  if (!req.user) throw new AppError('Not authorized', 401);
  return req.user.id;
};

const ok = (res: Response, data: unknown) => res.status(200).json({ status: 'success', data });

// ── The candidate ─────────────────────────────────────────────────────
export const getMyAnonymous = wrap(async (req, res) => ok(res, await anonymousState(me(req))));

export const setMyAnonymous = wrap(async (req, res) =>
  ok(res, await setAnonymous(me(req), req.body.on === true))
);

export const getMyConnectRequests = wrap(async (req, res) =>
  ok(res, await candidateConnectRequests(me(req)))
);

export const answerConnectRequest = wrap(async (req, res) =>
  ok(res, await respondToConnect(me(req), String(req.params.id), req.body.accept === true))
);

// ── An employer ───────────────────────────────────────────────────────
export const askToConnect = wrap(async (req, res) => {
  const result = await requestConnect(me(req), String(req.params.candidateId), {
    message: typeof req.body?.message === 'string' ? req.body.message : null,
    jobId: typeof req.body?.jobId === 'string' ? req.body.jobId : null,
  });
  // The audit entry names the request, not the candidate (middleware/audit.ts)
  res.locals.auditEntityId = result.id;
  ok(res, result);
});

export const withdrawConnectRequest = wrap(async (req, res) => {
  await withdrawConnect(me(req), String(req.params.candidateId));
  ok(res, { withdrawn: true });
});

// ── Staff (the candidate profile editor) ──────────────────────────────
export const staffSetAnonymous = wrap(async (req, res) =>
  ok(res, await setAnonymous(String(req.params.id), req.body.on === true, { staff: true }))
);

export const staffGetAnonymous = wrap(async (req, res) =>
  ok(res, await anonymousState(String(req.params.id)))
);
