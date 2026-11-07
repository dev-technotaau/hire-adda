import { Router } from 'express';
import { Role } from '@prisma/client';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requireMfaForAdmins } from '../middleware/require-mfa';
import { requirePermission } from '../middleware/require-permission';
import { trackAdminActivity } from '../middleware/admin-activity';
import { audit } from '../middleware/audit';
import { validate } from '../validators/validate';
import { matchDecisionSchema } from '../ingest/admin/companies';
import { z } from 'zod';
import {
  addBlockBodySchema,
  blockFromCaseBodySchema,
  caseDecisionBodySchema,
  caseNoteBodySchema,
  caseSeverityBodySchema,
  createCaseBodySchema,
  idParamsSchema,
  listBlocksQuerySchema,
  listCasesQuerySchema,
  matchesQuerySchema,
  mergeCaseBodySchema,
  optionalNoteBodySchema,
  registryCheckBodySchema,
  restrictBodySchema,
  suspendOwnerBodySchema,
} from '../schemas/company-integrity.schema';
import * as controller from '../controllers/super-admin-company-integrity.controller';

/**
 * /api/v1/super-admin/company-integrity — duplicate and impersonation review
 *
 *   GET  /overview                      counts for the console header
 *   GET  /cases                         the queue (status, severity, kind, source, search)
 *   POST /cases                         open a case by hand
 *   GET  /cases/:id                     both companies, the evidence, the timeline
 *   POST /cases/:id/decision            dismiss (not a duplicate) or resolve
 *   POST /cases/:id/notes               an internal note
 *   POST /cases/:id/severity            change the severity
 *   POST /cases/:id/hold                hold the company for review (jobs paused, hidden)
 *   POST /cases/:id/clear-hold          clear that hold
 *   POST /cases/:id/restrict            restrict: jobs paused, hidden, nothing new live
 *   POST /cases/:id/lift                lift the restriction
 *   POST /cases/:id/suspend-owner       suspend the company's account (+ the suspend grant)
 *   POST /cases/:id/merge               merge an unclaimed page into the matched company
 *   POST /cases/:id/block               block the company's identifiers for new companies
 *   GET|POST|DELETE /blocklist[/:id]    identifiers no new company may use
 *   GET  /matches, POST /matches/:id/decision   unclaimed pages that match registrations
 *   GET|PUT /settings                   how strict the checks are
 *   POST /registry/gstin                ask the GST registry about a GSTIN
 *   POST /sweep                         run the nightly sweep now
 */

const router = Router();

router.use(protect);
router.use(restrictTo(Role.ADMIN, Role.SUPER_ADMIN));
router.use(requireMfaForAdmins);
router.use(trackAdminActivity);

const view = requirePermission('company_integrity.view');
const decide = requirePermission('company_integrity.decide');
const restrict = requirePermission('company_integrity.restrict');
const blocklist = requirePermission('company_integrity.blocklist');
const settings = requirePermission('company_integrity.settings');

router.get('/overview', view, controller.overview);
router.get('/cases', view, validate({ query: listCasesQuerySchema }), controller.cases);
router.post(
  '/cases',
  decide,
  validate({ body: createCaseBodySchema }),
  audit('COMPANY_INTEGRITY_CASE_CREATE', 'CompanyIdentityCase'),
  controller.createCase
);
router.get('/cases/:id', view, validate({ params: idParamsSchema }), controller.caseDetail);
router.post(
  '/cases/:id/decision',
  decide,
  validate({ params: idParamsSchema, body: caseDecisionBodySchema }),
  audit('COMPANY_INTEGRITY_CASE_DECISION', 'CompanyIdentityCase'),
  controller.decide
);
router.post(
  '/cases/:id/notes',
  decide,
  validate({ params: idParamsSchema, body: caseNoteBodySchema }),
  audit('COMPANY_INTEGRITY_NOTE', 'CompanyIdentityCase'),
  controller.note
);
router.post(
  '/cases/:id/severity',
  decide,
  validate({ params: idParamsSchema, body: caseSeverityBodySchema }),
  audit('COMPANY_INTEGRITY_SEVERITY', 'CompanyIdentityCase'),
  controller.severity
);
router.post(
  '/cases/:id/hold',
  restrict,
  validate({ params: idParamsSchema, body: optionalNoteBodySchema }),
  audit('COMPANY_INTEGRITY_HOLD', 'CompanyIdentityCase'),
  controller.hold
);
router.post(
  '/cases/:id/clear-hold',
  restrict,
  validate({ params: idParamsSchema, body: optionalNoteBodySchema }),
  audit('COMPANY_INTEGRITY_HOLD_CLEARED', 'CompanyIdentityCase'),
  controller.clearHold
);
router.post(
  '/cases/:id/restrict',
  restrict,
  validate({ params: idParamsSchema, body: restrictBodySchema }),
  audit('COMPANY_INTEGRITY_RESTRICT', 'CompanyIdentityCase'),
  controller.restrict
);
router.post(
  '/cases/:id/lift',
  restrict,
  validate({ params: idParamsSchema, body: optionalNoteBodySchema }),
  audit('COMPANY_INTEGRITY_LIFT', 'CompanyIdentityCase'),
  controller.lift
);
router.post(
  '/cases/:id/suspend-owner',
  restrict,
  validate({ params: idParamsSchema, body: suspendOwnerBodySchema }),
  audit('COMPANY_INTEGRITY_SUSPEND_OWNER', 'CompanyIdentityCase'),
  controller.suspendOwner
);
router.post(
  '/cases/:id/merge',
  decide,
  validate({ params: idParamsSchema, body: mergeCaseBodySchema }),
  audit('COMPANY_INTEGRITY_MERGE', 'CompanyIdentityCase'),
  controller.merge
);
router.post(
  '/cases/:id/block',
  blocklist,
  validate({ params: idParamsSchema, body: blockFromCaseBodySchema }),
  audit('COMPANY_IDENTITY_BLOCK_ADD', 'CompanyIdentityCase'),
  controller.block
);

router.get('/blocklist', view, validate({ query: listBlocksQuerySchema }), controller.blocks);
router.post(
  '/blocklist',
  blocklist,
  validate({ body: addBlockBodySchema }),
  audit('COMPANY_IDENTITY_BLOCK_ADD', 'CompanyIdentityBlock'),
  controller.createBlock
);
router.delete(
  '/blocklist/:id',
  blocklist,
  validate({ params: idParamsSchema }),
  audit('COMPANY_IDENTITY_BLOCK_REMOVE', 'CompanyIdentityBlock'),
  controller.deleteBlock
);

router.get('/matches', view, validate({ query: matchesQuerySchema }), controller.matches);
router.post(
  '/matches/:id/decision',
  decide,
  validate({ params: idParamsSchema, body: matchDecisionSchema }),
  audit('COMPANY_REGISTRATION_MATCH_DECISION', 'CompanyRegistrationMatch'),
  controller.decideMatch
);

router.get('/settings', view, controller.settings);
router.put(
  '/settings',
  settings,
  // Merged over the stored settings and checked whole by the service
  validate({ body: z.record(z.string(), z.unknown()) }),
  audit('COMPANY_INTEGRITY_SETTINGS_UPDATE', 'SystemConfig'),
  controller.updateSettings
);

router.post(
  '/registry/gstin',
  decide,
  validate({ body: registryCheckBodySchema }),
  audit('GST_REGISTRY_LOOKUP', 'CompanyProfile'),
  controller.registry
);
router.post(
  '/sweep',
  settings,
  audit('COMPANY_INTEGRITY_SWEEP_RUN', 'SystemConfig'),
  controller.sweep
);

export default router;
