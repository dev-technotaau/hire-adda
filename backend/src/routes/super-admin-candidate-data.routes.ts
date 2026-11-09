import { Router } from 'express';
import { Role } from '@prisma/client';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requireMfaEnabled } from '../middleware/require-mfa';
import { requirePermission } from '../middleware/require-permission';
import { trackAdminActivity } from '../middleware/admin-activity';
import { candidateDataCvLimiter, candidateDataExportLimiter } from '../middleware/rate-limit';
import { validate } from '../validators/validate';
import { audit } from '../middleware/audit';
import * as ctrl from '../controllers/candidate-data.controller';
import { cvBundleBodySchema, exportBodySchema, searchQuerySchema } from '../candidate-data/schemas';

/**
 * /api/v1/super-admin/candidate-data: the candidate data desk
 * (candidate-data/desk.ts, 9 Nov 2026).
 *
 * Admins and super admins with MFA. Searching is `candidate_data.view` (a
 * staff read in the audit trail, audit/reads.ts); a data file is
 * `candidate_data.export` and a CV bundle `candidate_data.cvs`, each with its
 * own audit entry saying what it held. Private details in either need
 * `candidate_data.private` as well (checked in the service).
 */
const router = Router();
router.use(protect);
router.use(restrictTo(Role.ADMIN, Role.SUPER_ADMIN));
router.use(requireMfaEnabled);
router.use(trackAdminActivity);

router.get('/options', requirePermission('candidate_data.view'), ctrl.options);

router.get(
  '/',
  requirePermission('candidate_data.view'),
  validate({ query: searchQuerySchema }),
  ctrl.search
);

router.post(
  '/export',
  requirePermission('candidate_data.export'),
  candidateDataExportLimiter,
  validate({ body: exportBodySchema }),
  audit('CANDIDATE_DATA_EXPORTED', 'CandidateProfile'),
  ctrl.exportFile
);

router.post(
  '/cvs',
  requirePermission('candidate_data.cvs'),
  candidateDataCvLimiter,
  validate({ body: cvBundleBodySchema }),
  audit('CANDIDATE_DATA_CVS_EXPORTED', 'CandidateProfile'),
  ctrl.cvs
);

export default router;
