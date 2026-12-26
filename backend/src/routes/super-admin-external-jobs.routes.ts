import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { IngestOperation, Role } from '@prisma/client';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requireMfaEnabled } from '../middleware/require-mfa';
import { requirePermission, superAdminOnly } from '../middleware/require-permission';
import { trackAdminActivity } from '../middleware/admin-activity';
import { validate } from '../validators/validate';
import { audit } from '../middleware/audit';
import * as ctrl from '../controllers/external-jobs.controller';
import {
  credentialsSchema,
  fieldPolicyUpdateSchema,
  licenceUpdateSchema,
  manualJobsSchema,
  routeCreateSchema,
  routeUpdateSchema,
  sourceCreateSchema,
  sourceFilterSchema,
  sourceUpdateSchema,
} from '../ingest/admin/sources';
import {
  boardActionSchema,
  boardBulkSchema,
  boardCreateSchema,
  boardFilterSchema,
  boardUpdateSchema,
  seedCreateSchema,
  seedFilterSchema,
} from '../ingest/admin/boards';
import {
  connectApproveSchema,
  connectDeclineSchema,
  connectRequestFilterSchema,
} from '../ingest/admin/connect-requests';
import { connectionFilterSchema, staffDisconnectSchema } from '../ingest/admin/connections';
import { applicantFilterSchema } from '../ingest/admin/applicants';
import {
  operationUpdateSchema,
  scheduleFilterSchema,
  scheduledRunCreateSchema,
} from '../ingest/admin/schedules';
import {
  issueFilterSchema,
  rerunSchema,
  runFilterSchema,
  suspectBulkSchema,
  suspectDecisionSchema,
} from '../ingest/admin/runs';
import { crawlRequestFilterSchema } from '../ingest/admin/crawl-requests';
import {
  recordActionSchema,
  recordEditSchema,
  warehouseListSchema,
} from '../ingest/admin/warehouse';
import { warehouseFilterSchema } from '../ingest/warehouse/filters';
import { bulkRequestSchema } from '../ingest/warehouse/bulk';
import {
  companyDecisionSchema,
  quarantineDecisionSchema,
  reviewFilterSchema,
} from '../ingest/admin/review';
import {
  clusterFilterSchema,
  mergeSchema,
  notDuplicateSchema,
  splitSchema,
} from '../ingest/admin/duplicates';
import { liveBlocklistSchema, liveJobsFilterSchema } from '../ingest/admin/live-jobs';
import { changeActionSchema, changeFilterSchema } from '../ingest/admin/changes';
import {
  approveTemplateSchema,
  bulkResendSchema,
  manualDecisionSchema,
  noticeFilterSchema,
  periodSchema,
  requestDecisionSchema,
  requestFilterSchema,
  resendSchema,
} from '../ingest/admin/notices';
import {
  aliasCreateSchema,
  brandingPartParams,
  companyFilterSchema,
  companyVisibilitySchema,
  matchDecisionSchema,
  matchFilterSchema,
  mergeCompanySchema,
} from '../ingest/admin/companies';
import {
  blocklistCreateSchema,
  blocklistFilterSchema,
  reprocessUnmappedSchema,
  ruleCreateSchema,
  ruleFilterSchema,
  ruleTestSchema,
  ruleUpdateSchema,
} from '../ingest/admin/rules';
import { reportFilterSchema, reportResolveSchema } from '../ingest/admin/reports';
import { analyticsFilterSchema } from '../ingest/admin/analytics';
import { counselSchema, settingsPatchSchema } from '../ingest/admin/settings';
import { pageSchema } from '../ingest/admin/util';
import { flagFilterSchema, watchCreateSchema, watchUpdateSchema } from '../ingest/government/watch';
import { govNoticeSchema } from '../ingest/government/notices';

/**
 * /api/v1/super-admin/external-jobs — the External Jobs console
 * (external-jobs-free-routes-scope.md §3.10).
 *
 * Admins and super-admins with MFA; each route names its `external_jobs.*`
 * permission, so a page's calls work exactly for the admins who see the page.
 * The engine switch, hide-all, credentials, purge, the notice template and
 * settings edits are super-admin only (the registry marks those keys
 * ungrantable, and `superAdminOnly` is the second lock). Every change is
 * audited; credential values are redacted from the audit body.
 */

const router = Router();
router.use(protect);
router.use(restrictTo(Role.ADMIN, Role.SUPER_ADMIN));
router.use(requireMfaEnabled);
router.use(trackAdminActivity);

const P = (key: string) => requirePermission(`external_jobs.${key}`);
const idParams = { params: z.object({ id: z.string().uuid() }) };
const boardParams = { params: z.object({ boardId: z.string().uuid() }) };
const importUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024, files: 1 },
});
// A company's logo or cover (the bytes are checked again before upload)
const brandingUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) =>
    cb(null, /^image\/(png|jpe?g|webp|gif|svg\+xml)$/i.test(file.mimetype)),
});

// ── Overview and engine ─────────────────────────────────────────────────
router.get('/overview', P('overview.view'), ctrl.getOverview);
router.get('/health', P('overview.view'), ctrl.getHealth);
router.post(
  '/engine',
  superAdminOnly,
  P('engine'),
  validate({
    body: z.object({
      action: z.enum(['start', 'pause', 'resume', 'stop']),
      reason: z.string().trim().max(500).optional(),
    }),
  }),
  audit('EXTERNAL_JOBS_ENGINE_STATE', 'IngestEngine'),
  ctrl.engineAction
);
router.post(
  '/engine/hide-all',
  superAdminOnly,
  P('engine'),
  validate({ body: z.object({ active: z.boolean() }) }),
  audit('EXTERNAL_JOBS_HIDE_ALL', 'IngestEngine'),
  ctrl.hideAll
);

// ── Routes ──────────────────────────────────────────────────────────────
router.get('/routes', P('routes.view'), ctrl.listRoutes);
router.get('/routes/:id', P('routes.view'), validate(idParams), ctrl.getRoute);
router.post(
  '/routes',
  P('routes.create'),
  validate({ body: routeCreateSchema }),
  audit('JOB_ROUTE_CREATE', 'JobRoute'),
  ctrl.createRoute
);
router.patch(
  '/routes/:id',
  P('routes.edit'),
  validate({ ...idParams, body: routeUpdateSchema }),
  audit('JOB_ROUTE_UPDATE', 'JobRoute'),
  ctrl.updateRoute
);
router.delete(
  '/routes/:id',
  P('routes.delete'),
  validate(idParams),
  audit('JOB_ROUTE_DELETE', 'JobRoute'),
  ctrl.deleteRoute
);
router.post(
  '/routes/:id/pause',
  P('routes.pause'),
  validate({
    ...idParams,
    body: z.object({ paused: z.boolean(), reason: z.string().trim().max(500).optional() }),
  }),
  audit('JOB_ROUTE_PAUSE', 'JobRoute'),
  ctrl.pauseRoute
);
router.put(
  '/routes/:id/field-policy',
  P('routes.edit'),
  validate({ ...idParams, body: fieldPolicyUpdateSchema }),
  audit('JOB_ROUTE_FIELD_POLICY', 'JobRoute'),
  ctrl.setRouteFieldPolicy
);

// ── Sources ─────────────────────────────────────────────────────────────
router.get('/source-kinds', P('sources.view'), ctrl.sourceKinds);
router.get(
  '/sources',
  P('sources.view'),
  validate({ query: sourceFilterSchema }),
  ctrl.listSources
);
router.get('/sources/:id', P('sources.view'), validate(idParams), ctrl.getSource);
router.get('/sources/:id/history', P('sources.view'), validate(idParams), ctrl.sourceHistory);
router.post(
  '/sources',
  P('sources.create'),
  validate({ body: sourceCreateSchema }),
  audit('JOB_SOURCE_CREATE', 'JobSource'),
  ctrl.createSource
);
router.post(
  '/sources/activate-ready',
  P('sources.edit'),
  audit('JOB_SOURCE_ACTIVATE_READY', 'JobSource'),
  ctrl.activateReadySources
);
router.patch(
  '/sources/:id',
  P('sources.edit'),
  validate({ ...idParams, body: sourceUpdateSchema }),
  audit('JOB_SOURCE_UPDATE', 'JobSource'),
  ctrl.updateSource
);
router.patch(
  '/sources/:id/licence',
  P('sources.licence'),
  validate({ ...idParams, body: licenceUpdateSchema }),
  audit('JOB_SOURCE_LICENCE', 'JobSource'),
  ctrl.updateLicence
);
router.put(
  '/sources/:id/credentials',
  superAdminOnly,
  P('sources.credentials'),
  validate({ ...idParams, body: credentialsSchema }),
  audit('JOB_SOURCE_CREDENTIALS', 'JobSource'),
  ctrl.setCredentials
);
router.post(
  '/sources/:id/push-key',
  superAdminOnly,
  P('sources.credentials'),
  validate({
    ...idParams,
    body: z
      .object({
        ipAllowList: z.array(z.string().trim().max(64)).max(50).optional(),
        rateLimitPerMin: z.number().int().min(1).max(10_000).nullable().optional(),
      })
      .default({}),
  }),
  audit('JOB_SOURCE_PUSH_KEY', 'JobSource'),
  ctrl.issuePushKey
);
router.put(
  '/sources/:id/field-policy',
  P('sources.edit'),
  validate({ ...idParams, body: fieldPolicyUpdateSchema }),
  audit('JOB_SOURCE_FIELD_POLICY', 'JobSource'),
  ctrl.setSourceFieldPolicy
);
router.post(
  '/sources/:id/test',
  P('sources.run'),
  validate({
    ...idParams,
    body: z.object({ boardKey: z.string().trim().max(200).optional() }).default({}),
  }),
  audit('EXTERNAL_JOB_SOURCE_TEST', 'JobSource'),
  ctrl.testSource
);
router.post(
  '/sources/:id/run',
  P('sources.run'),
  validate({
    ...idParams,
    body: z.object({
      operation: z.nativeEnum(IngestOperation).optional(),
      boardId: z.string().uuid().nullable().optional(),
      dryRun: z.boolean().optional(),
      itemLimit: z.number().int().min(1).max(1_000_000).nullable().optional(),
      backfill: z.boolean().optional(),
    }),
  }),
  audit('JOB_SOURCE_RUN', 'JobSource'),
  ctrl.runSource
);
router.post(
  '/sources/:id/activate',
  P('sources.edit'),
  validate(idParams),
  audit('JOB_SOURCE_ACTIVATE', 'JobSource'),
  ctrl.activateSource
);
router.post(
  '/sources/:id/pause',
  P('sources.lifecycle.pause'),
  validate({
    ...idParams,
    body: z
      .object({
        until: z.string().datetime().nullable().optional(),
        reason: z.string().trim().max(500).optional(),
      })
      .default({}),
  }),
  audit('JOB_SOURCE_PAUSE', 'JobSource'),
  ctrl.pauseSource
);
router.post(
  '/sources/:id/resume',
  P('sources.lifecycle.pause'),
  validate(idParams),
  audit('JOB_SOURCE_RESUME', 'JobSource'),
  ctrl.resumeSource
);
router.post(
  '/sources/:id/hide',
  P('sources.lifecycle.hide'),
  validate(idParams),
  audit('JOB_SOURCE_HIDE', 'JobSource'),
  ctrl.hideSource
);
router.post(
  '/sources/:id/purge',
  superAdminOnly,
  P('sources.lifecycle.purge'),
  validate({
    ...idParams,
    body: z.object({ confirmKey: z.string().max(60), wipeCredentials: z.boolean().optional() }),
  }),
  audit('JOB_SOURCE_PURGE', 'JobSource'),
  ctrl.purgeSource
);
router.post(
  '/sources/:id/remove',
  P('sources.delete'),
  validate({ ...idParams, body: z.object({ purge: z.boolean() }) }),
  audit('JOB_SOURCE_REMOVE', 'JobSource'),
  ctrl.removeSource
);
router.post(
  '/sources/:id/import',
  P('sources.run'),
  validate(idParams),
  importUpload.single('file'),
  audit('JOB_SOURCE_IMPORT', 'JobSource'),
  ctrl.importFile
);
router.post(
  '/sources/:id/manual-jobs',
  P('sources.run'),
  validate({ ...idParams, body: manualJobsSchema }),
  audit('JOB_SOURCE_MANUAL_JOBS', 'JobSource'),
  ctrl.manualJobs
);

// ── Boards and discovery ────────────────────────────────────────────────
router.get('/boards', P('boards.view'), validate({ query: boardFilterSchema }), ctrl.listBoards);
// Before /boards/:id
router.get('/boards/ids', P('boards.view'), validate({ query: boardFilterSchema }), ctrl.boardIds);
router.post(
  '/boards/bulk',
  P('boards.view'),
  validate({ body: boardBulkSchema }),
  audit('JOB_BOARD_BULK', 'JobSourceBoard'),
  ctrl.bulkBoards
);
router.get('/boards/:id', P('boards.view'), validate(idParams), ctrl.getBoard);
router.post(
  '/boards',
  P('boards.edit'),
  validate({ body: boardCreateSchema }),
  audit('JOB_BOARD_CREATE', 'JobSourceBoard'),
  ctrl.createBoard
);
router.patch(
  '/boards/:id',
  P('boards.edit'),
  validate({ ...idParams, body: boardUpdateSchema }),
  audit('JOB_BOARD_UPDATE', 'JobSourceBoard'),
  ctrl.updateBoard
);
router.post(
  '/boards/:id/actions',
  P('boards.view'),
  validate({ ...idParams, body: boardActionSchema }),
  audit('JOB_BOARD_ACTION', 'JobSourceBoard'),
  ctrl.boardAction
);
// Connect your ATS requests that wait for a reviewer (ingest/connect-ownership.ts)
router.get(
  '/connect-requests',
  P('boards.view'),
  validate({ query: connectRequestFilterSchema }),
  ctrl.listConnectRequests
);
router.post(
  '/connect-requests/:id/approve',
  P('boards.approve'),
  validate({ ...idParams, body: connectApproveSchema }),
  audit('ATS_CONNECT_REQUEST_APPROVE', 'AtsConnectRequest'),
  ctrl.approveConnectRequest
);
router.post(
  '/connect-requests/:id/decline',
  P('boards.approve'),
  validate({ ...idParams, body: connectDeclineSchema }),
  audit('ATS_CONNECT_REQUEST_DECLINE', 'AtsConnectRequest'),
  ctrl.declineConnectRequest
);
// Every employer's ATS connections, and Hire Adda's Disconnect (ingest/admin/connections.ts)
router.get(
  '/connections',
  P('boards.view'),
  validate({ query: connectionFilterSchema }),
  ctrl.listEmployerConnections
);
router.post(
  '/connections/boards/:id/disconnect',
  P('boards.approve'),
  validate({ ...idParams, body: staffDisconnectSchema }),
  audit('ATS_CONNECTION_DISCONNECT', 'JobSourceBoard'),
  ctrl.staffDisconnectBoard
);
router.post(
  '/connections/feeds/:id/disconnect',
  P('boards.approve'),
  validate({ ...idParams, body: staffDisconnectSchema }),
  audit('ATS_CONNECTION_DISCONNECT', 'JobSource'),
  ctrl.staffDisconnectFeed
);
router.get(
  '/discovery/seeds',
  P('boards.view'),
  validate({ query: seedFilterSchema }),
  ctrl.listSeeds
);
router.post(
  '/discovery/seeds',
  P('boards.edit'),
  validate({ body: seedCreateSchema }),
  audit('INGEST_SEED_ADD', 'IngestDiscoverySeed'),
  ctrl.addSeeds
);
router.post(
  '/discovery/seeds/:id/reset',
  P('boards.edit'),
  validate(idParams),
  audit('DISCOVERY_SEED_RESET', 'DiscoverySeed'),
  ctrl.resetSeed
);
router.delete(
  '/discovery/seeds/:id',
  P('boards.edit'),
  validate(idParams),
  audit('INGEST_SEED_DELETE', 'IngestDiscoverySeed'),
  ctrl.deleteSeed
);

// ── Schedules ───────────────────────────────────────────────────────────
router.get(
  '/schedules',
  P('schedules.view'),
  validate({ query: scheduleFilterSchema }),
  ctrl.scheduleBoard
);
router.patch(
  '/operations/:id',
  P('schedules.edit'),
  validate({ ...idParams, body: operationUpdateSchema }),
  audit('JOB_SOURCE_OPERATION_UPDATE', 'JobSourceOperation'),
  ctrl.updateOperation
);
router.post(
  '/scheduled-runs',
  P('schedules.edit'),
  validate({ body: scheduledRunCreateSchema }),
  audit('JOB_SCHEDULED_RUN_CREATE', 'JobScheduledRun'),
  ctrl.createScheduledRun
);
router.delete(
  '/scheduled-runs/:id',
  P('schedules.edit'),
  validate(idParams),
  audit('JOB_SCHEDULED_RUN_CANCEL', 'JobScheduledRun'),
  ctrl.cancelScheduledRun
);

// ── Runs ────────────────────────────────────────────────────────────────
router.get('/runs', P('runs.view'), validate({ query: runFilterSchema }), ctrl.listRuns);
router.get('/runs/issue-codes', P('runs.view'), ctrl.issueCodes);
// Crawler Log: the requests made to other sites, by site and time
router.get(
  '/crawl-requests',
  P('runs.view'),
  validate({ query: crawlRequestFilterSchema }),
  ctrl.listCrawlRequests
);
router.get(
  '/runs/:id',
  P('runs.view'),
  validate({ ...idParams, query: issueFilterSchema }),
  ctrl.getRun
);
router.post(
  '/runs/:id/rerun',
  P('runs.retry'),
  validate({ ...idParams, body: rerunSchema.default({}) }),
  audit('JOB_INGEST_RERUN', 'JobIngestRun'),
  ctrl.rerun
);
router.post(
  '/runs/:id/cancel',
  P('runs.retry'),
  validate(idParams),
  audit('JOB_INGEST_CANCEL', 'JobIngestRun'),
  ctrl.cancelRun
);
router.post(
  '/runs/:id/decision',
  P('runs.decide'),
  validate({ ...idParams, body: suspectDecisionSchema }),
  audit('JOB_INGEST_SUSPECT_DECISION', 'JobIngestRun'),
  ctrl.decideSuspect
);
router.post(
  '/runs/decisions',
  P('runs.decide'),
  validate({ body: suspectBulkSchema }),
  audit('JOB_INGEST_SUSPECT_BULK_DECISION', 'JobIngestRun'),
  ctrl.decideSuspectBulk
);

// ── Warehouse ───────────────────────────────────────────────────────────
router.get(
  '/warehouse',
  P('warehouse.view'),
  validate({ query: warehouseListSchema }),
  ctrl.listRecords
);
router.get(
  '/warehouse/counts',
  P('warehouse.view'),
  validate({ query: warehouseFilterSchema }),
  ctrl.recordCounts
);
router.post(
  '/warehouse/bulk',
  P('warehouse.bulk'),
  validate({ body: bulkRequestSchema }),
  audit('EXTERNAL_JOB_BULK', 'ExternalJobLink'),
  ctrl.bulk
);
router.get('/warehouse/:id', P('warehouse.view'), validate(idParams), ctrl.getRecord);
// What live jobs' descriptions said (degrees, batches, notice, walk-ins, pay) and the night walk
router.get('/requirements', P('warehouse.view'), ctrl.requirementsCoverage);
router.get(
  '/warehouse/:id/versions',
  P('warehouse.view'),
  validate({ ...idParams, query: pageSchema }),
  ctrl.recordVersions
);
router.patch(
  '/warehouse/:id',
  P('warehouse.edit'),
  validate({ ...idParams, body: recordEditSchema }),
  audit('EXTERNAL_JOB_EDIT', 'ExternalJobLink'),
  ctrl.editRecord
);
router.post(
  '/warehouse/:id/actions',
  P('warehouse.view'),
  validate({ ...idParams, body: recordActionSchema }),
  audit('EXTERNAL_JOB_ACTION', 'ExternalJobLink'),
  ctrl.recordAction
);
router.get('/bulk-jobs', P('warehouse.view'), ctrl.listBulkJobs);
router.get('/bulk-jobs/:id', P('warehouse.view'), validate(idParams), ctrl.getBulkJob);
router.post(
  '/bulk-jobs/:id/cancel',
  P('warehouse.bulk'),
  validate(idParams),
  audit('EXTERNAL_JOB_BULK_CANCEL', 'IngestBulkJob'),
  ctrl.cancelBulkJob
);
router.get(
  '/bulk-jobs/:id/download',
  P('warehouse.export'),
  validate(idParams),
  audit('EXTERNAL_JOB_EXPORT', 'IngestBulkJob'),
  ctrl.downloadBulkJob
);

// ── Review ──────────────────────────────────────────────────────────────
router.get('/review', P('review.view'), validate({ query: reviewFilterSchema }), ctrl.reviewQueue);
router.get('/review/unmapped', P('review.view'), ctrl.unmapped);
router.post(
  '/review/:id/quarantine',
  P('review.decide'),
  validate({ ...idParams, body: quarantineDecisionSchema }),
  audit('EXTERNAL_JOB_QUARANTINE_DECISION', 'ExternalJobLink'),
  ctrl.decideQuarantine
);
router.post(
  '/review/:id/company',
  P('review.decide'),
  validate({ ...idParams, body: companyDecisionSchema }),
  audit('EXTERNAL_JOB_COMPANY_DECISION', 'ExternalJobLink'),
  ctrl.decideCompany
);

// ── Duplicates ──────────────────────────────────────────────────────────
router.get(
  '/duplicates',
  P('duplicates.view'),
  validate({ query: clusterFilterSchema }),
  ctrl.listClusters
);
router.get('/duplicates/:id', P('duplicates.view'), validate(idParams), ctrl.getCluster);
router.post(
  '/duplicates/:id/swap',
  P('duplicates.decide'),
  validate({ ...idParams, body: z.object({ linkId: z.string().uuid() }) }),
  audit('JOB_DUPLICATE_SWAP', 'JobDuplicateCluster'),
  ctrl.swapCanonical
);
router.post(
  '/duplicates/:id/split',
  P('duplicates.decide'),
  validate({ ...idParams, body: splitSchema }),
  audit('JOB_DUPLICATE_SPLIT', 'JobDuplicateCluster'),
  ctrl.splitCluster
);
router.post(
  '/duplicates/:id/merge',
  P('duplicates.decide'),
  validate({ ...idParams, body: mergeSchema }),
  audit('JOB_DUPLICATE_MERGE', 'JobDuplicateCluster'),
  ctrl.mergeClusters
);
router.post(
  '/duplicates/:id/not-duplicate',
  P('duplicates.decide'),
  validate({ ...idParams, body: notDuplicateSchema }),
  audit('JOB_DUPLICATE_NOT_DUPLICATE', 'JobDuplicateCluster'),
  ctrl.notDuplicate
);
router.post(
  '/duplicates/:id/confirm',
  P('duplicates.decide'),
  validate(idParams),
  audit('JOB_DUPLICATE_CONFIRM', 'JobDuplicateCluster'),
  ctrl.confirmCluster
);

// ── Live jobs ───────────────────────────────────────────────────────────
router.get('/jobs', P('jobs.view'), validate({ query: liveJobsFilterSchema }), ctrl.listLiveJobs);
router.post(
  '/jobs/bulk',
  P('jobs.bulk'),
  validate({ body: bulkRequestSchema }),
  audit('EXTERNAL_JOB_BULK', 'ExternalJobLink'),
  ctrl.bulkLive
);
router.post(
  '/jobs/:id/blocklist',
  P('jobs.hide'),
  validate({ ...idParams, body: liveBlocklistSchema }),
  audit('EXTERNAL_JOB_BLOCKLIST', 'ExternalJobLink'),
  ctrl.blocklistLiveJob
);

// ── Change feed ─────────────────────────────────────────────────────────
router.get(
  '/changes',
  P('changes.view'),
  validate({ query: changeFilterSchema }),
  ctrl.listChanges
);
router.post(
  '/changes/:id/actions',
  P('changes.view'),
  validate({ ...idParams, body: changeActionSchema }),
  audit('INGEST_CHANGE_ACTION', 'IngestChangeEvent'),
  ctrl.changeAction
);

// ── Employer notices ────────────────────────────────────────────────────
router.get(
  '/notices',
  P('notices.view'),
  validate({ query: noticeFilterSchema }),
  ctrl.listNotices
);
router.get(
  '/notices/export',
  P('notices.view'),
  validate({
    query: noticeFilterSchema.extend({ format: z.enum(['csv', 'xlsx']).default('csv') }),
  }),
  audit('EMPLOYER_NOTICE_EXPORT', 'EmployerNotice'),
  ctrl.exportNotices
);
router.get(
  '/notices/requests',
  P('notices.view'),
  validate({ query: requestFilterSchema }),
  ctrl.listRequests
);
router.post(
  '/notices/requests/:id/decision',
  P('notices.decide'),
  validate({ ...idParams, body: requestDecisionSchema }),
  audit('EMPLOYER_OPT_OUT_REQUEST_DECISION', 'EmployerOptOutRequest'),
  ctrl.decideRequest
);
router.get('/notices/template', P('notices.view'), ctrl.noticeTemplate);
router.post(
  '/notices/template/approve',
  superAdminOnly,
  P('notices.template'),
  validate({ body: approveTemplateSchema }),
  audit('EMPLOYER_NOTICE_TEMPLATE_APPROVE', 'EmailTemplate'),
  ctrl.approveNoticeTemplate
);
router.post(
  '/notices/bulk-resend',
  P('notices.send'),
  validate({ body: bulkResendSchema }),
  audit('EMPLOYER_NOTICE_BULK_RESEND', 'EmployerNotice'),
  ctrl.bulkResend
);
router.get(
  '/notices/sent/:noticeId/preview',
  P('notices.view'),
  validate({ params: z.object({ noticeId: z.string().uuid() }) }),
  ctrl.previewSentNotice
);
router.get(
  '/notices/boards/:boardId',
  P('notices.view'),
  validate(boardParams),
  ctrl.noticeHistory
);
router.get(
  '/notices/boards/:boardId/preview',
  P('notices.view'),
  validate(boardParams),
  ctrl.previewBoardNotice
);
router.post(
  '/notices/boards/:boardId/resend',
  P('notices.send'),
  validate({ ...boardParams, body: resendSchema.default({}) }),
  audit('EMPLOYER_NOTICE_RESEND', 'JobSourceBoard'),
  ctrl.resendNotice
);
router.post(
  '/notices/boards/:boardId/decision',
  P('notices.decide'),
  validate({ ...boardParams, body: manualDecisionSchema }),
  audit('EMPLOYER_NOTICE_MANUAL_DECISION', 'JobSourceBoard'),
  ctrl.noticeDecision
);
router.post(
  '/notices/boards/:boardId/period',
  P('notices.send'),
  validate({ ...boardParams, body: periodSchema }),
  audit('EMPLOYER_NOTICE_PERIOD', 'JobSourceBoard'),
  ctrl.noticePeriod
);

// ── Companies ───────────────────────────────────────────────────────────
router.get(
  '/companies',
  P('companies.view'),
  validate({ query: companyFilterSchema }),
  ctrl.listCompanies
);
router.get(
  '/companies/leads',
  P('companies.view'),
  validate({ query: pageSchema }),
  ctrl.salesLeads
);
router.get(
  '/companies/matches',
  P('companies.claims'),
  validate({ query: matchFilterSchema }),
  ctrl.listMatches
);
router.post(
  '/companies/matches/:id/decision',
  P('companies.claims'),
  validate({ ...idParams, body: matchDecisionSchema }),
  audit('COMPANY_REGISTRATION_MATCH_DECISION', 'CompanyRegistrationMatch'),
  ctrl.decideMatch
);
router.get('/companies/:id', P('companies.view'), validate(idParams), ctrl.getCompany);
router.post(
  '/companies/:id/aliases',
  P('companies.edit'),
  validate({ ...idParams, body: aliasCreateSchema }),
  audit('COMPANY_ALIAS_ADD', 'CompanyProfile'),
  ctrl.addAlias
);
router.delete(
  '/companies/:id/aliases/:aliasId',
  P('companies.edit'),
  validate({ params: z.object({ id: z.string().uuid(), aliasId: z.string().uuid() }) }),
  audit('COMPANY_ALIAS_REMOVE', 'CompanyProfile'),
  ctrl.removeAlias
);
router.patch(
  '/companies/:id/visibility',
  P('companies.edit'),
  validate({ ...idParams, body: companyVisibilitySchema }),
  audit('COMPANY_VISIBILITY', 'CompanyProfile'),
  ctrl.setCompanyVisibility
);
router.post(
  '/companies/:id/merge',
  P('companies.merge'),
  validate({ ...idParams, body: mergeCompanySchema }),
  audit('COMPANY_MERGE', 'CompanyProfile'),
  ctrl.mergeCompany
);
// Logo and cover (ingest/companies/branding.ts)
router.post(
  '/companies/:id/branding/refetch',
  P('companies.edit'),
  validate(idParams),
  audit('COMPANY_BRANDING_REFETCH', 'CompanyProfile'),
  ctrl.refetchCompanyBranding
);
router.post(
  '/companies/:id/branding/:part',
  P('companies.edit'),
  brandingUpload.single('file'),
  validate({ params: brandingPartParams }),
  audit('COMPANY_BRANDING_REPLACE', 'CompanyProfile'),
  ctrl.replaceCompanyBranding
);
router.delete(
  '/companies/:id/branding/:part',
  P('companies.edit'),
  validate({ params: brandingPartParams }),
  audit('COMPANY_BRANDING_REMOVE', 'CompanyProfile'),
  ctrl.removeCompanyBranding
);

// ── Rules ───────────────────────────────────────────────────────────────
router.get(
  '/rules/mapping',
  P('rules.view'),
  validate({ query: ruleFilterSchema }),
  ctrl.listRules
);
router.post(
  '/rules/mapping/test',
  P('rules.view'),
  validate({ body: ruleTestSchema }),
  ctrl.testRule
);
router.post(
  '/rules/mapping',
  P('rules.edit'),
  validate({ body: ruleCreateSchema }),
  audit('JOB_MAPPING_RULE_CREATE', 'JobMappingRule'),
  ctrl.createRule
);
router.patch(
  '/rules/mapping/:id',
  P('rules.edit'),
  validate({ ...idParams, body: ruleUpdateSchema }),
  audit('JOB_MAPPING_RULE_UPDATE', 'JobMappingRule'),
  ctrl.updateRule
);
router.delete(
  '/rules/mapping/:id',
  P('rules.edit'),
  validate(idParams),
  audit('JOB_MAPPING_RULE_DELETE', 'JobMappingRule'),
  ctrl.deleteRule
);
router.get('/rules/unmapped', P('rules.view'), ctrl.topUnmapped);
router.post(
  '/rules/unmapped/reprocess',
  P('rules.edit'),
  validate({ body: reprocessUnmappedSchema }),
  audit('JOB_MAPPING_REPROCESS', 'ExternalJobLink'),
  ctrl.reprocessUnmapped
);
router.get(
  '/rules/blocklist',
  P('rules.view'),
  validate({ query: blocklistFilterSchema }),
  ctrl.listBlocklist
);
router.post(
  '/rules/blocklist',
  P('rules.edit'),
  validate({ body: blocklistCreateSchema }),
  audit('INGEST_BLOCKLIST_ADD', 'IngestBlocklist'),
  ctrl.createBlocklistEntry
);
router.delete(
  '/rules/blocklist/:id',
  P('rules.edit'),
  validate(idParams),
  audit('INGEST_BLOCKLIST_REMOVE', 'IngestBlocklist'),
  ctrl.deleteBlocklistEntry
);

// ── Government notices (§8) ─────────────────────────────────────────────
router.get('/government/watches', P('government.view'), ctrl.listGovWatches);
router.post(
  '/government/watches',
  P('government.edit'),
  validate({ body: watchCreateSchema }),
  audit('GOV_NOTICE_WATCH_CREATE', 'GovNoticeWatch'),
  ctrl.createGovWatch
);
router.patch(
  '/government/watches/:id',
  P('government.edit'),
  validate({ ...idParams, body: watchUpdateSchema }),
  audit('GOV_NOTICE_WATCH_UPDATE', 'GovNoticeWatch'),
  ctrl.updateGovWatch
);
router.delete(
  '/government/watches/:id',
  P('government.edit'),
  validate(idParams),
  audit('GOV_NOTICE_WATCH_DELETE', 'GovNoticeWatch'),
  ctrl.deleteGovWatch
);
router.post(
  '/government/watches/:id/check',
  P('government.edit'),
  validate(idParams),
  audit('GOV_WATCH_CHECK', 'GovernmentWatch'),
  ctrl.checkGovWatch
);
router.get(
  '/government/flags',
  P('government.view'),
  validate({ query: flagFilterSchema }),
  ctrl.listGovFlags
);
router.post(
  '/government/flags/:id/dismiss',
  P('government.edit'),
  validate({
    ...idParams,
    body: z.object({ note: z.string().trim().max(500).optional() }).default({}),
  }),
  audit('GOV_NOTICE_FLAG_DISMISS', 'GovNoticeFlag'),
  ctrl.dismissGovFlag
);
router.post(
  '/government/notices',
  P('government.edit'),
  validate({ body: govNoticeSchema }),
  audit('GOV_NOTICE_ENTER', 'ExternalJobLink'),
  ctrl.enterGovNotice
);
router.get('/government/notices/:id', P('government.view'), validate(idParams), ctrl.govNoticeForm);

// ── Applicants: who went to apply on an employer's site through us ─────
// (ingest/admin/applicants.ts). Contact details: their own view and export keys.
router.get(
  '/applicants',
  P('applicants.view'),
  validate({ query: applicantFilterSchema }),
  ctrl.listApplicants
);
router.get(
  '/applicants/export',
  P('applicants.export'),
  validate({
    query: applicantFilterSchema.extend({ format: z.enum(['csv', 'xlsx']).default('csv') }),
  }),
  audit('EXTERNAL_JOBS_APPLICANTS_EXPORT', 'ExternalApplyLead'),
  ctrl.exportApplicants
);

// ── Reports and takedowns ───────────────────────────────────────────────
router.get(
  '/reports',
  P('reports.view'),
  validate({ query: reportFilterSchema }),
  ctrl.listReports
);
router.post(
  '/reports/:id/resolve',
  P('reports.resolve'),
  validate({ ...idParams, body: reportResolveSchema }),
  audit('JOB_REPORT_RESOLVE', 'JobReport'),
  ctrl.resolveReport
);

// ── Analytics ───────────────────────────────────────────────────────────
router.get(
  '/analytics',
  P('analytics.view'),
  validate({ query: analyticsFilterSchema }),
  ctrl.getAnalytics
);
router.get(
  '/analytics/export',
  P('analytics.export'),
  validate({
    query: analyticsFilterSchema.extend({ format: z.enum(['csv', 'xlsx']).default('csv') }),
  }),
  audit('EXTERNAL_JOBS_ANALYTICS_EXPORT', 'JobSourceDailyStat'),
  ctrl.exportAnalytics
);

// ── Settings ────────────────────────────────────────────────────────────
router.get('/settings', P('settings.view'), ctrl.getSettings);
router.patch(
  '/settings',
  superAdminOnly,
  P('settings.edit'),
  validate({ body: settingsPatchSchema }),
  audit('EXTERNAL_JOBS_SETTINGS', 'SystemConfig'),
  ctrl.updateSettings
);
router.post(
  '/settings/counsel',
  superAdminOnly,
  P('settings.edit'),
  validate({ body: counselSchema }),
  audit('EXTERNAL_JOBS_COUNSEL_GATE', 'SystemConfig'),
  ctrl.setCounsel
);
router.put(
  '/settings/notifications',
  P('settings.view'),
  audit('EXTERNAL_JOBS_NOTIFY_PREFS_UPDATE', 'SystemConfig'),
  ctrl.setNotifyPrefs
);

export default router;
