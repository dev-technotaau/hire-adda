import { Router } from 'express';
import { Role } from '@prisma/client';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requireMfaForAdmins } from '../middleware/require-mfa';
import { requirePermission } from '../middleware/require-permission';
import { trackAdminActivity } from '../middleware/admin-activity';
import { audit } from '../middleware/audit';
import { validate } from '../validators/validate';
import {
  claimDocumentParamsSchema,
  claimIdParamsSchema,
  claimNoteBodySchema,
  decideClaimBodySchema,
  listClaimsQuerySchema,
} from '../schemas/company-claim.schema';
import * as controller from '../controllers/super-admin-company-claims.controller';

/**
 * /api/v1/super-admin/company-claims — reviewers' side of company claims
 *
 *   GET  /                              the queue (status, subject, search)
 *   GET  /:id                           a claim with its company, documents and timeline
 *   GET  /:id/documents/:documentId     one document, sent by the API (logged)
 *   POST /:id/decision                  approve, reject, or ask for more information
 *   POST /:id/notes                     an internal note on the timeline
 *   POST /:id/resend-link               the claimant's current link again (a fresh token)
 *   POST /:id/registry                  the GST registry's answer for the claim's GSTIN
 */

const router = Router();

router.use(protect);
router.use(restrictTo(Role.ADMIN, Role.SUPER_ADMIN));
router.use(requireMfaForAdmins);
router.use(trackAdminActivity);

router.get(
  '/',
  requirePermission('company_claims.view'),
  validate({ query: listClaimsQuerySchema }),
  controller.list
);
router.get(
  '/:id',
  requirePermission('company_claims.view'),
  validate({ params: claimIdParamsSchema }),
  controller.detail
);
router.get(
  '/:id/documents/:documentId',
  requirePermission('company_claims.documents'),
  validate({ params: claimDocumentParamsSchema }),
  controller.document
);
router.post(
  '/:id/decision',
  requirePermission('company_claims.decide'),
  validate({ params: claimIdParamsSchema, body: decideClaimBodySchema }),
  audit('COMPANY_CLAIM_DECISION', 'CompanyClaim'),
  controller.decide
);
router.post(
  '/:id/notes',
  requirePermission('company_claims.decide'),
  validate({ params: claimIdParamsSchema, body: claimNoteBodySchema }),
  audit('COMPANY_CLAIM_NOTE', 'CompanyClaim'),
  controller.note
);
router.post(
  '/:id/registry',
  requirePermission('company_claims.view'),
  validate({ params: claimIdParamsSchema }),
  audit('COMPANY_CLAIM_REGISTRY_LOOKUP', 'CompanyClaim'),
  controller.registry
);
router.post(
  '/:id/resend-link',
  requirePermission('company_claims.decide'),
  validate({ params: claimIdParamsSchema }),
  audit('COMPANY_CLAIM_LINK_RESENT', 'CompanyClaim'),
  controller.resend
);

export default router;
