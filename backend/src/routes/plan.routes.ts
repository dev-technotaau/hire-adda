import { Router } from 'express';
import * as PlanController from '../controllers/plan.controller';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requirePermission } from '../middleware/require-permission';
import { trackAdminActivity } from '../middleware/admin-activity';
import { Role } from '@prisma/client';
import { cache } from '../middleware/cache';
import { PLANS_TAG } from '../services/cache-tags';
import { validate } from '../validators/validate';
import {
  createPlanSchema,
  updatePlanSchema,
  planCatalogQuerySchema,
} from '../validators/billing.validator';
import { audit } from '../middleware/audit';
import { richText } from '../middleware/rich-text';

const router = Router();

/**
 * Public plan catalog. Cached 5 min, and dropped at once when a plan is
 * created, edited, published or archived (the `plans` tag, which the
 * frontend's pricing pages share).
 *
 *   GET  /api/v1/plans
 *   GET  /api/v1/plans/code/:code
 *   GET  /api/v1/plans/slug/:slug
 *
 * Super-admin CRUD lives at /api/v1/super-admin/billing/plans (mounted in
 * super-admin.routes.ts) — but the controller is shared.
 */
const planCache = cache({ ttl: 300, tags: () => [PLANS_TAG] });

router.get(
  '/',
  planCache,
  validate({ query: planCatalogQuerySchema }),
  PlanController.listPublicPlans
);

router.get('/code/:code', planCache, PlanController.getPublicPlanByCode);
router.get('/slug/:slug', planCache, PlanController.getPublicPlanBySlug);

/**
 * Authenticated super-admin sub-router. Mounted under /super-admin/plans
 * to keep the public surface clean. The /super-admin route in super-admin.routes.ts
 * will mount this. For now we expose them at /admin/plans for direct access too.
 */
export const superAdminPlanRouter = Router();
superAdminPlanRouter.use(protect, restrictTo(Role.ADMIN, Role.SUPER_ADMIN));
superAdminPlanRouter.use(trackAdminActivity);

superAdminPlanRouter.get(
  '/',
  requirePermission('billing.plans.view'),
  validate({ query: planCatalogQuerySchema }),
  PlanController.listPlansAdmin
);
superAdminPlanRouter.get(
  '/:id',
  requirePermission('billing.plans.view'),
  PlanController.getPlanByIdAdmin
);
superAdminPlanRouter.post(
  '/',
  requirePermission('billing.plans.create'),
  // Shown on the pricing page as HTML
  richText('page', ['descriptionHtml']),
  validate({ body: createPlanSchema }),
  audit('CREATE_PLAN', 'Plan'),
  PlanController.createPlan
);
superAdminPlanRouter.patch(
  '/:id',
  requirePermission('billing.plans.edit'),
  richText('page', ['descriptionHtml']),
  validate({ body: updatePlanSchema }),
  audit('UPDATE_PLAN', 'Plan'),
  PlanController.updatePlan
);
superAdminPlanRouter.post(
  '/:id/publish',
  requirePermission('billing.plans.publish'),
  audit('PUBLISH_PLAN', 'Plan'),
  PlanController.publishPlan
);
superAdminPlanRouter.post(
  '/:id/archive',
  requirePermission('billing.plans.archive'),
  audit('ARCHIVE_PLAN', 'Plan'),
  PlanController.archivePlan
);

export default router;
