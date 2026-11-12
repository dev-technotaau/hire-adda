import { Router } from 'express';
import { Role } from '@prisma/client';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requireMfaEnabled } from '../middleware/require-mfa';
import { requirePermission } from '../middleware/require-permission';
import { trackAdminActivity } from '../middleware/admin-activity';
import { audit } from '../middleware/audit';
import { cache } from '../middleware/cache';
import { validate } from '../validators/validate';
import * as ctrl from '../controllers/tracking.controller';
import { conversionsQuerySchema } from '../tracking/reports';
import { trackingSettingsUpdateSchema } from '../tracking/settings';

/**
 * /api/v1/super-admin/conversions: conversions, funnels and where people
 * leave them, forms, events, attribution and tag health, from Hire Adda's own
 * events (src/tracking, 12 Nov 2026); and the tag settings.
 *
 * Admins and super admins with MFA. Reading: `analytics.conversions`
 * (aggregates only, never who did what; the same for every viewer, so cached
 * briefly). The tag settings: `platform.tracking.view` / `.edit`; every
 * change is audited, the Meta access token never shown or logged.
 */
const router = Router();
router.use(protect);
router.use(restrictTo(Role.ADMIN, Role.SUPER_ADMIN));
router.use(requireMfaEnabled);
router.use(trackAdminActivity);

const reading = [
  requirePermission('analytics.conversions'),
  validate({ query: conversionsQuerySchema }),
  cache({ ttl: 60 }),
];

router.get('/overview', ...reading, ctrl.overview);
router.get('/funnels', ...reading, ctrl.funnels);
router.get('/funnels/:id', ...reading, ctrl.funnel);
router.get('/forms', ...reading, ctrl.forms);
router.get('/events', ...reading, ctrl.events);
router.get('/attribution', ...reading, ctrl.attribution);
router.get('/tag-health', ...reading, ctrl.tagHealth);
router.get('/activation', ...reading, ctrl.activation);
router.get('/plan', requirePermission('analytics.conversions'), ctrl.plan);

router.get('/settings', requirePermission('platform.tracking.view'), ctrl.getSettings);
router.put(
  '/settings',
  requirePermission('platform.tracking.edit'),
  validate({ body: trackingSettingsUpdateSchema }),
  audit('TRACKING_SETTINGS_UPDATED', 'TrackingSetting', { redact: ['metaAccessToken'] }),
  ctrl.putSettings
);

export default router;
