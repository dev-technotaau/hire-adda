import type { Request, Response, NextFunction } from 'express';
import { ExternalJobState } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import { assertPermission } from '../middleware/require-permission';
import * as overview from '../ingest/admin/overview';
import * as sources from '../ingest/admin/sources';
import * as boards from '../ingest/admin/boards';
import * as connectRequests from '../ingest/admin/connect-requests';
import * as connections from '../ingest/admin/connections';
import * as schedules from '../ingest/admin/schedules';
import * as runs from '../ingest/admin/runs';
import * as crawlRequests from '../ingest/admin/crawl-requests';
import * as warehouse from '../ingest/admin/warehouse';
import * as review from '../ingest/admin/review';
import * as duplicates from '../ingest/admin/duplicates';
import * as liveJobs from '../ingest/admin/live-jobs';
import * as changes from '../ingest/admin/changes';
import * as notices from '../ingest/admin/notices';
import * as companies from '../ingest/admin/companies';
import * as rules from '../ingest/admin/rules';
import * as reports from '../ingest/admin/reports';
import * as applicants from '../ingest/admin/applicants';
import * as analytics from '../ingest/admin/analytics';
import * as settings from '../ingest/admin/settings';
import { startBulk, type BulkRequest } from '../ingest/warehouse/bulk';
import { notifyPrefsSchema } from '../ingest/policy/global-settings';
import * as govWatch from '../ingest/government/watch';
import * as govNotices from '../ingest/government/notices';
import { crawlAs } from '../ingest/http/crawl-context';
import { isHeld } from '../ingest/http/held';

/**
 * The External Jobs console (free-routes §3.10): thin handlers over the
 * engine's admin services (backend/src/ingest/admin). Validation, the
 * permission per route, MFA and the audit trail are on the router.
 */

type H = (req: Request, res: Response, next: NextFunction) => Promise<void>;
const ok = (res: Response, data: unknown, status = 200) =>
  res.status(status).json({ success: true, data });
const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>): H =>
  async (req, res, next) => {
    try {
      await fn(req, res);
    } catch (e) {
      // A request the crawler held back (a daily limit, its proxy): say why
      next(isHeld(e) ? new AppError(e.message, 409, 'CRAWL_HELD') : e);
    }
  };
const id = (req: Request, name = 'id') => String(req.params[name]);
const actor = (req: Request) => req.user!.id;
// The query was validated (and coerced) by the router's schema.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const q = <T>(req: Request): T => req.query as any as T;

function sendFile(
  res: Response,
  file: { buffer: Buffer; mime: string; ext: string },
  name: string
) {
  res.setHeader('Content-Type', file.mime);
  res.setHeader('Content-Disposition', `attachment; filename="${name}.${file.ext}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(file.buffer);
}

// ── Overview and engine ─────────────────────────────────────────────────
export const getOverview = wrap(async (_req, res) => ok(res, await overview.overview()));
export const getHealth = wrap(async (_req, res) => ok(res, await overview.healthBoard()));
export const engineAction = wrap(async (req, res) =>
  ok(res, await overview.engineAction(req.body.action, actor(req), req.body.reason))
);
export const hideAll = wrap(async (req, res) =>
  ok(res, await overview.setHideAll(req.body.active, actor(req)))
);

// ── Routes ──────────────────────────────────────────────────────────────
export const listRoutes = wrap(async (_req, res) => ok(res, await sources.listRoutes()));
export const getRoute = wrap(async (req, res) => ok(res, await sources.routeDetail(id(req))));
export const createRoute = wrap(async (req, res) =>
  ok(res, await sources.createRoute(req.body, actor(req)), 201)
);
export const updateRoute = wrap(async (req, res) =>
  ok(res, await sources.updateRoute(id(req), req.body, actor(req)))
);
export const deleteRoute = wrap(async (req, res) => {
  await sources.deleteRoute(id(req));
  ok(res, { deleted: true });
});
export const pauseRoute = wrap(async (req, res) =>
  ok(res, await sources.setRoutePaused(id(req), req.body.paused, actor(req), req.body.reason))
);
export const setRouteFieldPolicy = wrap(async (req, res) =>
  ok(res, await sources.setFieldPolicy({ routeId: id(req) }, req.body.fields, actor(req)))
);

// ── Sources ─────────────────────────────────────────────────────────────
export const sourceKinds = wrap(async (_req, res) => ok(res, sources.connectorCatalogue()));
export const listSources = wrap(async (req, res) => ok(res, await sources.listSources(q(req))));
export const getSource = wrap(async (req, res) => ok(res, await sources.sourceDetail(id(req))));
export const createSource = wrap(async (req, res) => {
  const {
    credentialsEnc: _c,
    pushKeyHash: _p,
    ...source
  } = await sources.createSource(req.body, actor(req));
  ok(res, source, 201);
});
export const updateSource = wrap(async (req, res) => {
  const {
    credentialsEnc: _c,
    pushKeyHash: _p,
    ...source
  } = await sources.updateSource(id(req), req.body, actor(req));
  ok(res, source);
});
export const updateLicence = wrap(async (req, res) => {
  const {
    credentialsEnc: _c,
    pushKeyHash: _p,
    ...source
  } = await sources.updateLicence(id(req), req.body, actor(req));
  ok(res, source);
});
export const setCredentials = wrap(async (req, res) =>
  ok(res, await sources.setCredentials(id(req), req.body.credentials, actor(req)))
);
export const issuePushKey = wrap(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  ok(res, await sources.issuePushKey(id(req), actor(req), req.body ?? {}));
});
export const setSourceFieldPolicy = wrap(async (req, res) =>
  ok(res, await sources.setFieldPolicy({ sourceId: id(req) }, req.body.fields, actor(req)))
);
export const testSource = wrap(async (req, res) =>
  ok(res, await sources.testConnection(id(req), req.body?.boardKey))
);
export const runSource = wrap(async (req, res) =>
  ok(res, await sources.runSource(id(req), req.body, actor(req)), 202)
);
export const activateSource = wrap(async (req, res) => {
  const {
    credentialsEnc: _c,
    pushKeyHash: _p,
    ...source
  } = await sources.activateSource(id(req), actor(req));
  ok(res, source);
});
export const activateReadySources = wrap(async (req, res) => {
  // It starts dry runs as well
  await assertPermission(req, 'external_jobs.sources.run');
  ok(res, await sources.activateReadySources(actor(req)));
});
export const pauseSource = wrap(async (req, res) => {
  const {
    credentialsEnc: _c,
    pushKeyHash: _p,
    ...source
  } = await sources.pauseSource(id(req), actor(req), {
    until: req.body?.until ? new Date(req.body.until) : null,
    reason: req.body?.reason ?? null,
  });
  ok(res, source);
});
export const resumeSource = wrap(async (req, res) => {
  const {
    credentialsEnc: _c,
    pushKeyHash: _p,
    ...source
  } = await sources.resumeSource(id(req), actor(req));
  ok(res, source);
});
export const hideSource = wrap(async (req, res) =>
  ok(res, await sources.hideSource(id(req), actor(req)))
);
export const purgeSource = wrap(async (req, res) =>
  ok(
    res,
    await sources.purgeSource(id(req), req.body.confirmKey, actor(req), {
      wipeCredentials: req.body.wipeCredentials,
    })
  )
);
export const removeSource = wrap(async (req, res) => {
  const {
    credentialsEnc: _c,
    pushKeyHash: _p,
    ...source
  } = await sources.removeSource(id(req), actor(req), req.body.purge);
  ok(res, source);
});
export const sourceHistory = wrap(async (req, res) =>
  ok(res, await sources.sourceHistory(id(req)))
);
export const importFile = wrap(async (req, res) => {
  if (!req.file) throw new AppError('Attach the file', 400);
  ok(
    res,
    await sources.importFile(id(req), req.file, actor(req), {
      run: req.body?.run !== 'false',
      dryRun: req.body?.dryRun === 'true' ? true : req.body?.dryRun === 'false' ? false : undefined,
    }),
    202
  );
});
export const manualJobs = wrap(async (req, res) =>
  ok(res, await sources.manualJobs(id(req), req.body, actor(req)))
);

// ── Boards and discovery seeds ──────────────────────────────────────────
const BOARD_ACTION_PERMISSION: Record<string, string> = {
  approve: 'external_jobs.boards.approve',
  reject: 'external_jobs.boards.approve',
  pause: 'external_jobs.boards.edit',
  resume: 'external_jobs.boards.edit',
  run: 'external_jobs.sources.run',
  purge: 'external_jobs.sources.lifecycle.purge',
};
export const listBoards = wrap(async (req, res) => ok(res, await boards.listBoards(q(req))));
export const boardIds = wrap(async (req, res) => ok(res, await boards.boardIds(q(req))));
export const getBoard = wrap(async (req, res) => ok(res, await boards.boardDetail(id(req))));
export const createBoard = wrap(async (req, res) =>
  ok(res, await boards.createBoard(req.body, actor(req)), 201)
);
export const updateBoard = wrap(async (req, res) =>
  ok(res, await boards.updateBoard(id(req), req.body))
);
export const boardAction = wrap(async (req, res) => {
  await assertPermission(req, BOARD_ACTION_PERMISSION[req.body.action]);
  ok(res, await boards.boardAction(id(req), req.body, actor(req)));
});
export const bulkBoards = wrap(async (req, res) => {
  await assertPermission(req, BOARD_ACTION_PERMISSION[req.body.action]);
  ok(res, await boards.bulkBoards(req.body, actor(req)));
});
// ── Connect your ATS: connection requests that wait for a reviewer ──────
export const listConnectRequests = wrap(async (req, res) =>
  ok(res, await connectRequests.listConnectRequests(q(req)))
);
export const approveConnectRequest = wrap(async (req, res) =>
  ok(res, await connectRequests.approveRequest(id(req), req.body, actor(req)))
);
export const declineConnectRequest = wrap(async (req, res) =>
  ok(res, await connectRequests.declineRequest(id(req), req.body, actor(req)))
);
// ── Connect your ATS: every employer's connections, and Hire Adda's Disconnect ──
export const listEmployerConnections = wrap(async (req, res) =>
  ok(res, await connections.listEmployerConnections(q(req)))
);
export const staffDisconnectBoard = wrap(async (req, res) =>
  ok(res, await connections.staffDisconnectBoard(id(req), actor(req), req.body.reason))
);
export const staffDisconnectFeed = wrap(async (req, res) =>
  ok(res, await connections.staffDisconnectFeed(id(req), actor(req), req.body.reason))
);
export const listSeeds = wrap(async (req, res) => ok(res, await boards.listSeeds(q(req))));
export const addSeeds = wrap(async (req, res) =>
  ok(res, await boards.addSeeds(req.body, actor(req)), 201)
);
export const resetSeed = wrap(async (req, res) => ok(res, await boards.resetSeed(id(req))));
export const deleteSeed = wrap(async (req, res) => {
  await boards.deleteSeed(id(req));
  ok(res, { deleted: true });
});

// ── Schedules ───────────────────────────────────────────────────────────
export const scheduleBoard = wrap(async (req, res) =>
  ok(res, await schedules.scheduleBoard(q(req)))
);
export const updateOperation = wrap(async (req, res) =>
  ok(res, await schedules.updateOperation(id(req), req.body, actor(req)))
);
export const createScheduledRun = wrap(async (req, res) =>
  ok(res, await schedules.createScheduledRun(req.body, actor(req)), 201)
);
export const cancelScheduledRun = wrap(async (req, res) =>
  ok(res, await schedules.cancelScheduledRun(id(req)))
);

// ── Runs ────────────────────────────────────────────────────────────────
export const listRuns = wrap(async (req, res) => ok(res, await runs.listRuns(q(req))));
export const issueCodes = wrap(async (req, res) => {
  const query = q<{ sourceId?: string; days?: string }>(req);
  ok(
    res,
    await runs.issueCodes({
      sourceId: query.sourceId,
      days: query.days ? Number(query.days) : undefined,
    })
  );
});
export const getRun = wrap(async (req, res) => ok(res, await runs.runDetail(id(req), q(req))));
export const rerun = wrap(async (req, res) =>
  ok(res, await runs.rerun(id(req), req.body ?? {}, actor(req)), 202)
);
export const cancelRun = wrap(async (req, res) =>
  ok(res, await runs.cancelRun(id(req), actor(req)))
);
export const decideSuspect = wrap(async (req, res) =>
  ok(res, await runs.decideSuspect(id(req), req.body.decision, actor(req)))
);
export const decideSuspectBulk = wrap(async (req, res) =>
  ok(res, await runs.decideSuspectBulk(req.body, actor(req)))
);

// ── Warehouse ───────────────────────────────────────────────────────────
const RECORD_ACTION_PERMISSION: Record<string, string> = {
  publish: 'external_jobs.warehouse.publish',
  hold: 'external_jobs.warehouse.publish',
  reject: 'external_jobs.warehouse.publish',
  restore: 'external_jobs.warehouse.publish',
  close: 'external_jobs.jobs.hide',
  purge: 'external_jobs.sources.lifecycle.purge',
  recheck: 'external_jobs.jobs.recheck',
  remoderate: 'external_jobs.warehouse.edit',
  pin: 'external_jobs.jobs.pin',
  unpin: 'external_jobs.jobs.pin',
  lock: 'external_jobs.jobs.override',
  unlock: 'external_jobs.jobs.override',
  'move-company': 'external_jobs.warehouse.edit',
  reread: 'external_jobs.warehouse.edit',
};
/** A bulk action needs what the same action on one record needs. */
const BULK_ACTION_PERMISSION: Record<string, string> = {
  ...RECORD_ACTION_PERMISSION,
  edit: 'external_jobs.warehouse.edit',
  export: 'external_jobs.warehouse.export',
};
export const listRecords = wrap(async (req, res) => ok(res, await warehouse.listRecords(q(req))));
/** What live jobs' descriptions said, and the night walk's progress (admin/requirements.ts). */
export const requirementsCoverage = wrap(async (req, res) => {
  const { requirementsCoverage: coverage } = await import('../ingest/admin/requirements');
  ok(res, await coverage({ fresh: req.query.fresh === '1' }));
});
export const recordCounts = wrap(async (req, res) => ok(res, await warehouse.recordCounts(q(req))));
export const getRecord = wrap(async (req, res) => ok(res, await warehouse.recordDetail(id(req))));
export const recordVersions = wrap(async (req, res) =>
  ok(res, await warehouse.recordVersions(id(req), q(req)))
);
export const editRecord = wrap(async (req, res) =>
  ok(res, await warehouse.editRecordValues(id(req), req.body, actor(req)))
);
export const recordAction = wrap(async (req, res) => {
  await assertPermission(req, RECORD_ACTION_PERMISSION[req.body.action]);
  ok(res, await warehouse.recordAction(id(req), req.body, actor(req)));
});
export const bulk = wrap(async (req, res) => {
  const body = req.body as BulkRequest;
  await assertPermission(req, BULK_ACTION_PERMISSION[body.action]);
  ok(res, await startBulk(body, actor(req)), 202);
});
/** Bulk work from the Live jobs page: live records only, and only what that page offers. */
const LIVE_BULK_ACTIONS = new Set<string>([
  'close',
  'pin',
  'unpin',
  'recheck',
  'edit',
  'move-company',
  'remoderate',
  'export',
  'purge',
]);
const LIVE_STATES: ExternalJobState[] = [ExternalJobState.ACTIVE, ExternalJobState.HIDDEN_TEMP];
export const bulkLive = wrap(async (req, res) => {
  const body = req.body as BulkRequest;
  if (!LIVE_BULK_ACTIONS.has(body.action)) {
    throw new AppError('That action is not available for live jobs', 400);
  }
  await assertPermission(req, BULK_ACTION_PERMISSION[body.action]);
  let selection: BulkRequest['selection'];
  if ('ids' in body.selection) {
    const ids = (
      await prisma.externalJobLink.findMany({
        where: { id: { in: body.selection.ids }, state: { in: LIVE_STATES } },
        select: { id: true },
      })
    ).map((r) => r.id);
    if (ids.length === 0) throw new AppError('None of the selected jobs is live', 400);
    selection = { ids };
  } else {
    const wanted = (body.selection.filter.state ?? LIVE_STATES).filter((s) =>
      LIVE_STATES.includes(s)
    );
    selection = {
      ...body.selection,
      filter: { ...body.selection.filter, state: wanted.length ? wanted : LIVE_STATES },
    };
  }
  ok(res, await startBulk({ ...body, selection }, actor(req)), 202);
});
export const listBulkJobs = wrap(async (req, res) =>
  ok(res, await warehouse.listBulkJobs(actor(req), req.user!.role === 'SUPER_ADMIN'))
);
export const getBulkJob = wrap(async (req, res) => ok(res, await warehouse.bulkJob(id(req))));
export const cancelBulkJob = wrap(async (req, res) =>
  ok(res, await warehouse.cancelBulkJob(id(req)))
);
export const downloadBulkJob = wrap(async (req, res) =>
  ok(res, await warehouse.bulkDownloadUrl(id(req)))
);

// ── Review ──────────────────────────────────────────────────────────────
export const reviewQueue = wrap(async (req, res) => ok(res, await review.reviewQueue(q(req))));
export const unmapped = wrap(async (req, res) => {
  const query = q<{ field?: string; sourceId?: string; days?: string }>(req);
  ok(
    res,
    await review.unmappedValues({
      field: query.field,
      sourceId: query.sourceId,
      days: query.days ? Number(query.days) : undefined,
    })
  );
});
export const decideQuarantine = wrap(async (req, res) =>
  ok(res, await review.decideQuarantine(id(req), req.body, actor(req)))
);
export const decideCompany = wrap(async (req, res) =>
  ok(res, await review.decideCompany(id(req), req.body, actor(req)))
);

// ── Duplicates ──────────────────────────────────────────────────────────
export const listClusters = wrap(async (req, res) =>
  ok(res, await duplicates.listClusters(q(req)))
);
export const getCluster = wrap(async (req, res) =>
  ok(res, await duplicates.clusterDetail(id(req)))
);
export const swapCanonical = wrap(async (req, res) =>
  ok(res, await duplicates.swapCanonical(id(req), req.body.linkId, actor(req)))
);
export const splitCluster = wrap(async (req, res) =>
  ok(res, await duplicates.splitCluster(id(req), req.body, actor(req)))
);
export const mergeClusters = wrap(async (req, res) =>
  ok(res, await duplicates.mergeClusters(id(req), req.body.otherClusterId, actor(req)))
);
export const notDuplicate = wrap(async (req, res) =>
  ok(res, await duplicates.markNotDuplicate(id(req), req.body, actor(req)))
);
export const confirmCluster = wrap(async (req, res) =>
  ok(res, await duplicates.confirmCluster(id(req), actor(req)))
);

// ── Live jobs ───────────────────────────────────────────────────────────
export const listLiveJobs = wrap(async (req, res) => ok(res, await liveJobs.listLiveJobs(q(req))));
export const blocklistLiveJob = wrap(async (req, res) =>
  ok(res, await liveJobs.blocklistLiveJob(id(req), req.body, actor(req)))
);

// ── Change feed ─────────────────────────────────────────────────────────
export const listChanges = wrap(async (req, res) => ok(res, await changes.listChanges(q(req))));
export const changeAction = wrap(async (req, res) => {
  await assertPermission(
    req,
    req.body.action === 'hide' ? 'external_jobs.jobs.hide' : 'external_jobs.changes.revert'
  );
  ok(res, await changes.changeAction(id(req), req.body, actor(req)));
});

// ── Employer notices ────────────────────────────────────────────────────
export const listNotices = wrap(async (req, res) => ok(res, await notices.listNotices(q(req))));
export const exportNotices = wrap(async (req, res) => {
  const format = (req.query.format === 'xlsx' ? 'xlsx' : 'csv') as 'csv' | 'xlsx';
  sendFile(
    res,
    await notices.exportNotices(q(req), format),
    `employer-notices-${new Date().toISOString().slice(0, 10)}`
  );
});
export const noticeHistory = wrap(async (req, res) =>
  ok(res, await notices.noticeHistory(id(req, 'boardId')))
);
export const previewBoardNotice = wrap(async (req, res) =>
  ok(res, await notices.previewForBoard(id(req, 'boardId')))
);
export const previewSentNotice = wrap(async (req, res) =>
  ok(res, await notices.previewSentNotice(id(req, 'noticeId')))
);
export const resendNotice = wrap(async (req, res) =>
  ok(res, await notices.resendNotice(id(req, 'boardId'), req.body?.contact, actor(req)))
);
export const noticeDecision = wrap(async (req, res) =>
  ok(res, await notices.recordManualDecision(id(req, 'boardId'), req.body, actor(req)))
);
export const noticePeriod = wrap(async (req, res) =>
  ok(res, await notices.changePeriod(id(req, 'boardId'), req.body, actor(req)))
);
export const bulkResend = wrap(async (req, res) =>
  ok(res, await notices.bulkResend(req.body.boardIds, actor(req)))
);
export const listRequests = wrap(async (req, res) => ok(res, await notices.listRequests(q(req))));
export const decideRequest = wrap(async (req, res) =>
  ok(res, await notices.decideRequest(id(req), req.body, actor(req)))
);
export const noticeTemplate = wrap(async (_req, res) => ok(res, await notices.templateState()));
export const approveNoticeTemplate = wrap(async (req, res) =>
  ok(res, await notices.approveTemplate(actor(req), req.body?.counselRef ?? null))
);

// ── Companies ───────────────────────────────────────────────────────────
export const listCompanies = wrap(async (req, res) =>
  ok(res, await companies.listCompanies(q(req)))
);
export const getCompany = wrap(async (req, res) => ok(res, await companies.companyDetail(id(req))));
export const addAlias = wrap(async (req, res) =>
  ok(res, await companies.addAlias(id(req), req.body, actor(req)), 201)
);
export const removeAlias = wrap(async (req, res) =>
  ok(res, await companies.removeAlias(id(req), id(req, 'aliasId')))
);
export const setCompanyVisibility = wrap(async (req, res) =>
  ok(res, await companies.setCompanyHidden(id(req), req.body.hidden))
);
export const mergeCompany = wrap(async (req, res) =>
  ok(res, await companies.mergeCompany(id(req), req.body, actor(req)))
);
export const refetchCompanyBranding = wrap(async (req, res) =>
  ok(res, await companies.refetchCompanyBranding(id(req)))
);
export const removeCompanyBranding = wrap(async (req, res) =>
  ok(
    res,
    await companies.removeCompanyBranding(id(req), id(req, 'part') as 'logo' | 'cover', actor(req))
  )
);
export const replaceCompanyBranding = wrap(async (req, res) => {
  if (!req.file) throw new AppError('Attach the image', 400);
  ok(
    res,
    await companies.replaceCompanyBranding(
      id(req),
      id(req, 'part') as 'logo' | 'cover',
      req.file,
      actor(req)
    )
  );
});
export const listMatches = wrap(async (req, res) =>
  ok(res, await companies.listRegistrationMatches(q(req)))
);
export const decideMatch = wrap(async (req, res) =>
  ok(res, await companies.decideRegistrationMatch(id(req), req.body, actor(req)))
);
export const salesLeads = wrap(async (req, res) => ok(res, await companies.salesLeads(q(req))));

// ── Rules ───────────────────────────────────────────────────────────────
export const listRules = wrap(async (req, res) => ok(res, await rules.listRules(q(req))));
export const createRule = wrap(async (req, res) =>
  ok(res, await rules.createRule(req.body, actor(req)), 201)
);
export const updateRule = wrap(async (req, res) =>
  ok(res, await rules.updateRule(id(req), req.body))
);
export const deleteRule = wrap(async (req, res) => ok(res, await rules.deleteRule(id(req))));
export const testRule = wrap(async (req, res) => ok(res, await rules.testRule(req.body)));
export const topUnmapped = wrap(async (req, res) => {
  const query = q<{ field?: string; sourceId?: string; days?: string }>(req);
  ok(
    res,
    await rules.topUnmapped({
      field: query.field,
      sourceId: query.sourceId,
      days: query.days ? Number(query.days) : undefined,
    })
  );
});
export const reprocessUnmapped = wrap(async (req, res) =>
  ok(res, await rules.reprocessUnmapped(req.body, actor(req)), 202)
);
export const listBlocklist = wrap(async (req, res) => ok(res, await rules.listBlocklist(q(req))));
export const createBlocklistEntry = wrap(async (req, res) =>
  ok(res, await rules.createBlocklistEntry(req.body, actor(req)), 201)
);
export const deleteBlocklistEntry = wrap(async (req, res) =>
  ok(res, await rules.deleteBlocklistEntry(id(req)))
);

// ── Reports ─────────────────────────────────────────────────────────────
export const listReports = wrap(async (req, res) => ok(res, await reports.listReports(q(req))));
export const resolveReport = wrap(async (req, res) =>
  ok(res, await reports.resolveReport(id(req), req.body, actor(req)))
);

// ── Applicants: who went to apply through us (ingest/admin/applicants.ts) ──
export const listApplicants = wrap(async (req, res) =>
  ok(res, await applicants.listApplicants(q(req)))
);
export const exportApplicants = wrap(async (req, res) => {
  const format = (req.query.format === 'xlsx' ? 'xlsx' : 'csv') as 'csv' | 'xlsx';
  sendFile(
    res,
    await applicants.exportApplicants(q(req), format),
    `external-job-applicants-${new Date().toISOString().slice(0, 10)}`
  );
});

// ── Analytics ───────────────────────────────────────────────────────────
export const getAnalytics = wrap(async (req, res) => ok(res, await analytics.analytics(q(req))));
export const exportAnalytics = wrap(async (req, res) => {
  const format = (req.query.format === 'xlsx' ? 'xlsx' : 'csv') as 'csv' | 'xlsx';
  sendFile(
    res,
    await analytics.exportAnalytics(q(req), format),
    `external-jobs-analytics-${new Date().toISOString().slice(0, 10)}`
  );
});

// ── Settings ────────────────────────────────────────────────────────────
export const getSettings = wrap(async (req, res) =>
  ok(res, await settings.getSettings(actor(req)))
);
export const updateSettings = wrap(async (req, res) =>
  ok(res, await settings.updateSettings(req.body, actor(req)))
);
export const setCounsel = wrap(async (req, res) =>
  ok(res, await settings.setCounsel(req.body, actor(req)))
);
export const setNotifyPrefs = wrap(async (req, res) =>
  ok(res, await settings.setMyNotifyPrefs(actor(req), notifyPrefsSchema.parse(req.body)))
);

// ── Government notices (§8) ─────────────────────────────────────────────
export const listGovWatches = wrap(async (req, res) =>
  ok(
    res,
    await govWatch.listWatches(
      typeof req.query.sourceId === 'string' ? req.query.sourceId : undefined
    )
  )
);
export const createGovWatch = wrap(async (req, res) =>
  ok(res, await govWatch.createWatch(req.body, actor(req)), 201)
);
export const updateGovWatch = wrap(async (req, res) =>
  ok(res, await govWatch.updateWatch(id(req), req.body))
);
export const deleteGovWatch = wrap(async (req, res) =>
  ok(res, await govWatch.deleteWatch(id(req)))
);
export const listCrawlRequests = wrap(async (req, res) =>
  ok(res, await crawlRequests.listCrawlRequests(q(req)))
);
export const checkGovWatch = wrap(async (req, res) =>
  ok(
    res,
    await crawlAs({ purpose: 'government', person: true }, () => govWatch.checkWatch(id(req)))
  )
);
export const listGovFlags = wrap(async (req, res) => ok(res, await govWatch.listFlags(q(req))));
export const dismissGovFlag = wrap(async (req, res) =>
  ok(res, await govWatch.dismissFlag(id(req), actor(req), req.body?.note))
);
export const enterGovNotice = wrap(async (req, res) =>
  ok(res, await govNotices.enterGovNotice(req.body, actor(req)), 201)
);
export const govNoticeForm = wrap(async (req, res) =>
  ok(res, await govNotices.govNoticeForm(id(req)))
);
