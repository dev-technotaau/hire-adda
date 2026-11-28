import type { Request, Response, NextFunction } from 'express';
import * as svc from '../services/assisted-hiring.service';
import { AppError } from '../exceptions';
import { loadEmployerContext } from '../middleware/team-permission';
import { sendDocument } from '../utils/send-document';

/**
 * Assisted Hiring, the employer's side (/api/v1/assisted-hiring). The
 * company's requests: anyone on its team with hiring services
 * (`services.manage`, checked by the router) sees and works them.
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

const ok = (res: Response, data: unknown, status = 200) =>
  res.status(status).json({ status: 'success', data });

function me(req: Request): string {
  if (!req.user) throw new AppError('Not authorized', 401);
  return req.user.id;
}

const id = (req: Request) => String(req.params.id);

export const list = wrap(async (req, res) => {
  ok(res, await svc.listEmployerRequests(me(req), await loadEmployerContext(req)));
});

export const summary = wrap(async (req, res) => {
  ok(res, await svc.employerSummary(me(req), await loadEmployerContext(req)));
});

/** Older clients: the latest request (or null). */
export const getMine = wrap(async (req, res) => {
  ok(res, await svc.getMyRequest(me(req), await loadEmployerContext(req)));
});

export const getOne = wrap(async (req, res) => {
  ok(res, await svc.getEmployerRequest(me(req), await loadEmployerContext(req), id(req)));
});

export const updateRequirement = wrap(async (req, res) => {
  ok(
    res,
    await svc.updateRequirement({
      userId: me(req),
      ctx: await loadEmployerContext(req),
      requestId: id(req),
      input: req.body,
    })
  );
});

/** One role's brief (27 Nov 2026) */
export const updateRoleBrief = wrap(async (req, res) => {
  ok(
    res,
    await svc.updateRoleBrief({
      userId: me(req),
      ctx: await loadEmployerContext(req),
      requestId: id(req),
      roleId: String(req.params.roleId),
      input: req.body,
    })
  );
});

export const setCallPreferences = wrap(async (req, res) => {
  ok(
    res,
    await svc.setCallPreferences({
      userId: me(req),
      ctx: await loadEmployerContext(req),
      requestId: id(req),
      times: req.body.times,
      note: req.body.note ?? null,
    })
  );
});

export const postMessage = wrap(async (req, res) => {
  ok(
    res,
    await svc.postEmployerMessage({
      userId: me(req),
      ctx: await loadEmployerContext(req),
      requestId: id(req),
      body: req.body.body,
    }),
    201
  );
});

export const setFeedback = wrap(async (req, res) => {
  ok(
    res,
    await svc.setProfileFeedback({
      userId: me(req),
      ctx: await loadEmployerContext(req),
      requestId: id(req),
      profileId: String(req.params.profileId),
      status: req.body.status,
      note: req.body.note ?? null,
    })
  );
});

export const requestMore = wrap(async (req, res) => {
  ok(
    res,
    await svc.requestMoreProfiles({
      userId: me(req),
      ctx: await loadEmployerContext(req),
      requestId: id(req),
      roleId: req.body.roleId ?? null,
      note: req.body.note ?? null,
    })
  );
});

export const close = wrap(async (req, res) => {
  ok(
    res,
    await svc.closeByEmployer({
      userId: me(req),
      ctx: await loadEmployerContext(req),
      requestId: id(req),
      rating: req.body.rating ?? null,
      feedback: req.body.feedback ?? null,
    })
  );
});

export const rate = wrap(async (req, res) => {
  ok(
    res,
    await svc.rateRequest({
      userId: me(req),
      ctx: await loadEmployerContext(req),
      requestId: id(req),
      rating: req.body.rating,
      feedback: req.body.feedback ?? null,
    })
  );
});

/** A delivered profile's CV (stamped for the company), streamed. */
export const downloadCv = wrap(async (req, res) => {
  const file = await svc.getEmployerProfileCv({
    userId: me(req),
    ctx: await loadEmployerContext(req),
    requestId: id(req),
    profileId: String(req.params.profileId),
  });
  sendDocument(res, file);
});

/** The delivered candidates as CSV (27 Nov 2026; one role's with ?roleId=) */
export const exportCandidates = wrap(async (req, res) => {
  const { deliveredCandidatesCsv } = await import('../services/assisted-hiring-export');
  const file = await deliveredCandidatesCsv({
    userId: me(req),
    ctx: await loadEmployerContext(req),
    requestId: id(req),
    roleId: typeof req.query.roleId === 'string' ? req.query.roleId : null,
  });
  sendDocument(
    res,
    {
      buffer: Buffer.from(file.body, 'utf8'),
      fileName: file.fileName,
      mimeType: 'text/csv; charset=utf-8',
    },
    'attachment'
  );
});

/** Their CVs as a ZIP, stamped (27 Nov 2026; one role's with ?roleId=), streamed */
export const exportCvs = wrap(async (req, res) => {
  const { streamDeliveredCvs } = await import('../services/assisted-hiring-export');
  await streamDeliveredCvs(
    {
      userId: me(req),
      ctx: await loadEmployerContext(req),
      requestId: id(req),
      roleId: typeof req.query.roleId === 'string' ? req.query.roleId : null,
      part: typeof req.query.part === 'number' ? req.query.part : Number(req.query.part) || null,
    },
    res
  );
});

/** The booked call as an .ics file. */
export const calendar = wrap(async (req, res) => {
  const file = await svc.getCallCalendar({
    userId: me(req),
    ctx: await loadEmployerContext(req),
    requestId: id(req),
  });
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.status(200).send(file.body);
});
