import { Router } from 'express';
import { Role } from '@prisma/client';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requireMfaEnabled } from '../middleware/require-mfa';
import { requirePermission } from '../middleware/require-permission';
import { trackAdminActivity } from '../middleware/admin-activity';
import { cache } from '../middleware/cache';
import { validate } from '../validators/validate';
import * as ctrl from '../controllers/job-shares.controller';
import { jobShareListQuerySchema, jobSharesQuerySchema } from '../services/job-share.service';

/**
 * /api/v1/super-admin/job-shares: every shared job link and what followed
 * (services/job-share.service.ts, 10 Nov 2026).
 *
 * Admins and super admins with MFA and `analytics.shares`. The overview and
 * the top lists are the same for every viewer, so cached briefly; the list
 * of links and one link's story name people, so they are read fresh.
 */
const router = Router();
router.use(protect);
router.use(restrictTo(Role.ADMIN, Role.SUPER_ADMIN));
router.use(requireMfaEnabled);
router.use(trackAdminActivity);
router.use(requirePermission('analytics.shares'));

router.get('/summary', validate({ query: jobSharesQuerySchema }), cache({ ttl: 60 }), ctrl.summary);
router.get('/lists', validate({ query: jobSharesQuerySchema }), cache({ ttl: 60 }), ctrl.lists);
router.get('/shares', validate({ query: jobShareListQuerySchema }), ctrl.list);
router.get('/shares/:id', ctrl.detail);
router.get('/jobs/:jobId', ctrl.forJob);

export default router;
