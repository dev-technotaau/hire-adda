import type { Request, Response, NextFunction } from 'express';
import * as staff from '../services/assisted-hiring-staff.service';
import { superAdminJobsService } from '../services/super-admin-jobs.service';
import { AppError } from '../exceptions';
import { sendDocument } from '../utils/send-document';
import { readListSort } from '../utils/list-sort';
import type { RequestMeta } from '../services/assisted-hiring.service';

/**
 * Assisted Hiring, Hire Adda's team (/api/v1/super-admin/assisted-hiring).
 * The router holds the permissions; the service checks the request's state
 * and audits each action with the admin's IP and browser.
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

/** The admin and where the request came from, for the audit entry. */
function actor(req: Request): { adminUserId: string; request: RequestMeta } {
  if (!req.user) throw new AppError('Not authorized', 401);
  return {
    adminUserId: req.user.id,
    request: { ip: req.ip ?? null, userAgent: req.get('User-Agent') ?? null },
  };
}

const id = (req: Request) => String(req.params.id);
const profileId = (req: Request) => String(req.params.profileId);

// ── The queue ──

export const list = wrap(async (req, res) => {
  const q = req.query as Record<string, string | undefined>;
  ok(
    res,
    await staff.listQueue({
      viewerId: actor(req).adminUserId,
      status: q.status as staff.ListQueueArgs['status'],
      view: q.view as staff.QueueView | undefined,
      assigneeId: q.assignee,
      q: q.q,
      sort: q.sort as staff.QueueSort | undefined,
      columnSort: readListSort(q),
      page: q.page ? Number(q.page) : undefined,
      limit: q.limit ? Number(q.limit) : undefined,
    })
  );
});

export const stats = wrap(async (req, res) => {
  ok(res, await staff.getQueueStats(actor(req).adminUserId));
});

export const specialists = wrap(async (_req, res) => {
  ok(res, await staff.listSpecialists());
});

export const getSettings = wrap(async (_req, res) => {
  ok(res, await staff.getSettings());
});

export const saveSettings = wrap(async (req, res) => {
  ok(res, await staff.saveSettings({ ...actor(req), patch: req.body }));
});

export const create = wrap(async (req, res) => {
  ok(
    res,
    await staff.createManualRequest({
      ...actor(req),
      companyId: req.body.companyId,
      reason: req.body.reason,
      roleTitle: req.body.roleTitle ?? null,
      requirementText: req.body.requirementText ?? null,
      // The roles (27 Nov 2026), and the settings' days when left out
      roles: req.body.roles,
      validityDays: req.body.validityDays,
      assignToMe: req.body.assignToMe,
    }),
    201
  );
});

/** Companies to open a request for (the job poster's picker, without needing job rights). */
export const companies = wrap(async (req, res) => {
  const q = (req.query.q as string | undefined) ?? undefined;
  ok(res, await superAdminJobsService.listCompanies({ q, page: 1, limit: 20 }));
});

export const libraryCandidates = wrap(async (req, res) => {
  ok(res, await staff.searchLibrary({ q: (req.query.q as string | undefined) ?? undefined }));
});

// ── One request ──

export const detail = wrap(async (req, res) => {
  ok(res, await staff.getRequestDetail(id(req)));
});

export const claim = wrap(async (req, res) => {
  ok(res, await staff.claimRequest({ ...actor(req), requestId: id(req) }));
});

export const assign = wrap(async (req, res) => {
  ok(
    res,
    await staff.assignRequest({
      ...actor(req),
      requestId: id(req),
      assigneeId: req.body.assigneeId,
      note: req.body.note ?? null,
    })
  );
});

export const updateBrief = wrap(async (req, res) => {
  ok(res, await staff.updateBriefAsStaff({ ...actor(req), requestId: id(req), input: req.body }));
});

// ── Roles (27 Nov 2026) ──

const roleId = (req: Request) => String(req.params.roleId);

export const addRole = wrap(async (req, res) => {
  ok(res, await staff.addRole({ ...actor(req), requestId: id(req), input: req.body }), 201);
});

export const updateRole = wrap(async (req, res) => {
  ok(
    res,
    await staff.updateRole({
      ...actor(req),
      requestId: id(req),
      roleId: roleId(req),
      input: req.body,
    })
  );
});

export const removeRole = wrap(async (req, res) => {
  ok(res, await staff.removeRole({ ...actor(req), requestId: id(req), roleId: roleId(req) }));
});

export const scheduleCall = wrap(async (req, res) => {
  ok(
    res,
    await staff.scheduleCall({
      ...actor(req),
      requestId: id(req),
      callAt: req.body.callAt,
      durationMinutes: req.body.durationMinutes,
      meetingLink: req.body.meetingLink ?? null,
      note: req.body.note ?? null,
    })
  );
});

export const callOutcome = wrap(async (req, res) => {
  ok(
    res,
    await staff.recordCallOutcome({
      ...actor(req),
      requestId: id(req),
      outcome: req.body.outcome,
      summary: req.body.summary ?? null,
    })
  );
});

export const startSourcing = wrap(async (req, res) => {
  ok(res, await staff.startSourcing({ ...actor(req), requestId: id(req) }));
});

export const candidates = wrap(async (req, res) => {
  ok(
    res,
    await staff.searchCandidates({
      requestId: id(req),
      q: (req.query.q as string | undefined) ?? undefined,
      suggest: req.query.suggest === 'true',
      roleId: (req.query.roleId as string | undefined) ?? undefined,
    })
  );
});

export const addProfile = wrap(async (req, res) => {
  ok(
    res,
    await staff.addMatchedProfile({ ...actor(req), requestId: id(req), input: req.body }),
    201
  );
});

export const reorderProfiles = wrap(async (req, res) => {
  ok(res, await staff.reorderProfiles({ ...actor(req), requestId: id(req), ids: req.body.ids }));
});

export const previewDelivery = wrap(async (req, res) => {
  ok(
    res,
    await staff.previewDelivery({
      requestId: id(req),
      profileIds: req.body.profileIds,
      message: req.body.message ?? null,
    })
  );
});

export const deliver = wrap(async (req, res) => {
  ok(
    res,
    await staff.deliverMatches({
      ...actor(req),
      requestId: id(req),
      profileIds: req.body.profileIds,
      customMessage: req.body.message ?? null,
    })
  );
});

export const complete = wrap(async (req, res) => {
  ok(
    res,
    await staff.markCompleted({ ...actor(req), requestId: id(req), note: req.body?.note ?? null })
  );
});

export const cancel = wrap(async (req, res) => {
  ok(
    res,
    await staff.cancelRequest({ ...actor(req), requestId: id(req), reason: req.body.reason })
  );
});

export const extend = wrap(async (req, res) => {
  ok(
    res,
    await staff.extendValidity({
      ...actor(req),
      requestId: id(req),
      days: req.body.days,
      reason: req.body.reason,
    })
  );
});

export const addNote = wrap(async (req, res) => {
  ok(res, await staff.addNote({ ...actor(req), requestId: id(req), body: req.body.body }), 201);
});

export const postMessage = wrap(async (req, res) => {
  ok(
    res,
    await staff.postStaffMessage({ ...actor(req), requestId: id(req), body: req.body.body }),
    201
  );
});

export const linkJobPost = wrap(async (req, res) => {
  ok(
    res,
    await staff.linkJobPost({
      ...actor(req),
      requestId: id(req),
      jobPostId: req.body.jobPostId,
      roleId: req.body.roleId ?? null,
    })
  );
});

export const companyJobs = wrap(async (req, res) => {
  ok(res, await staff.listCompanyJobs(id(req)));
});

// ── Profiles ──

export const updateProfile = wrap(async (req, res) => {
  ok(
    res,
    await staff.updateMatchedProfile({ ...actor(req), profileId: profileId(req), input: req.body })
  );
});

export const uploadCv = wrap(async (req, res) => {
  ok(
    res,
    await staff.uploadProfileCv({
      ...actor(req),
      profileId: profileId(req),
      file: (req as Request & { file?: Express.Multer.File }).file,
    }),
    201
  );
});

export const removeProfile = wrap(async (req, res) => {
  await staff.removeMatchedProfile({ ...actor(req), profileId: profileId(req) });
  ok(res, { removed: true });
});

export const downloadCv = wrap(async (req, res) => {
  sendDocument(res, await staff.getStaffProfileCv(profileId(req)));
});
