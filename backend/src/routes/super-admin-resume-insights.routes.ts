import { Router } from 'express';
import { Role } from '@prisma/client';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requireMfaEnabled } from '../middleware/require-mfa';
import { requirePermission } from '../middleware/require-permission';
import { trackAdminActivity } from '../middleware/admin-activity';
import { exportLimiter } from '../middleware/rate-limit';
import { validate } from '../validators/validate';
import { audit } from '../middleware/audit';
import * as ctrl from '../controllers/resume-admin.controller';
import {
  candidateFilterSchema,
  eventFilterSchema,
  exportQuerySchema,
  insightsRangeSchema,
  parseFilterSchema,
} from '../services/resume-insights.service';

/**
 * /api/v1/super-admin/resume-insights: what candidates do with the resume
 * builder and the resume parser (services/resume-insights.service.ts,
 * 9 Nov 2026).
 *
 * Admins and super admins with MFA. `resume_insights.view` reads the numbers
 * and the lists of who did what (each list a staff read in the audit trail,
 * audit/reads.ts); `resume_insights.export` downloads them, with an audit
 * entry of its own.
 */
const router = Router();
router.use(protect);
router.use(restrictTo(Role.ADMIN, Role.SUPER_ADMIN));
router.use(requireMfaEnabled);
router.use(trackAdminActivity);

const view = requirePermission('resume_insights.view');

router.get('/summary', view, validate({ query: insightsRangeSchema }), ctrl.summary);
router.get('/events', view, validate({ query: eventFilterSchema }), ctrl.events);
router.get('/candidates', view, validate({ query: candidateFilterSchema }), ctrl.candidates);
router.get('/parses', view, validate({ query: parseFilterSchema }), ctrl.parses);
router.get(
  '/export',
  requirePermission('resume_insights.export'),
  exportLimiter,
  validate({ query: exportQuerySchema }),
  audit('RESUME_INSIGHTS_EXPORTED', 'ResumeBuilderEvent'),
  ctrl.exportActivity
);

export default router;
