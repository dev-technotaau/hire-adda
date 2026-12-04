import { Router } from 'express';
import { Role } from '@prisma/client';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requireMfaEnabled } from '../middleware/require-mfa';
import { requirePermission } from '../middleware/require-permission';
import { trackAdminActivity } from '../middleware/admin-activity';
import { cache } from '../middleware/cache';
import { validate } from '../validators/validate';
import * as ctrl from '../controllers/search-events.controller';
import { searchInsightsQuerySchema } from '../services/search-events.service';

/**
 * /api/v1/super-admin/search-insights: what people search for, what they
 * open and apply to, what finds nothing and where they struggle, and the
 * engine's slowest searches (services/search-events.service.ts, 10 Nov 2026).
 *
 * Admins and super admins with MFA and `analytics.search`. Aggregates only:
 * no list says who searched. The same for every viewer, so cached briefly.
 */
const router = Router();
router.use(protect);
router.use(restrictTo(Role.ADMIN, Role.SUPER_ADMIN));
router.use(requireMfaEnabled);
router.use(trackAdminActivity);
router.use(requirePermission('analytics.search'));

router.get(
  '/summary',
  validate({ query: searchInsightsQuerySchema }),
  cache({ ttl: 120 }),
  ctrl.summary
);
router.get(
  '/lists',
  validate({ query: searchInsightsQuerySchema }),
  cache({ ttl: 120 }),
  ctrl.lists
);
// How relevant the results felt: the answers to the job search's question (12 Nov 2026)
router.get(
  '/relevance',
  validate({ query: searchInsightsQuerySchema }),
  cache({ ttl: 120 }),
  ctrl.relevance
);
// When, how and with what people search, against the period before (16 Nov 2026)
router.get(
  '/patterns',
  validate({ query: searchInsightsQuerySchema }),
  cache({ ttl: 120 }),
  ctrl.patterns
);
// How well the place search reads places (3 Dec 2026, services/places)
router.get(
  '/places',
  validate({ query: searchInsightsQuerySchema }),
  cache({ ttl: 300 }),
  ctrl.places
);
router.get('/engine', cache({ ttl: 60 }), ctrl.engine);

export default router;
