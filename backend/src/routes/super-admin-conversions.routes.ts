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
import { z } from 'zod';
import * as ctrl from '../controllers/tracking.controller';
import * as visitsCtrl from '../controllers/visits.controller';
import { conversionsQuerySchema } from '../tracking/scope';
import { trackingSettingsUpdateSchema } from '../tracking/settings';
import { visitsQuerySchema } from '../tracking/visits/sql';
import { campaignLinkInputSchema, campaignLinkUpdateSchema } from '../tracking/visits/campaigns';

/**
 * /api/v1/super-admin/conversions: conversions, funnels and where people
 * leave them, forms, events, attribution and tag health, from Hire Adda's own
 * events (src/tracking, 12 Nov 2026); and the tag settings.
 *
 * Admins and super admins with MFA. Reading: `analytics.conversions`
 * (aggregates only, never who did what; the same for every viewer, so cached
 * briefly). The tag settings: `platform.tracking.view` / `.edit`; every
 * change is audited, the Meta access token never shown or logged.
 *
 * The visitor analytics (/visits/…, 16 Nov 2026): the reports with
 * `analytics.conversions`; single visits with `analytics.journeys`; acting
 * on alerts and campaign links with `analytics.manage`, every change audited.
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

// ── Visitor analytics (16 Nov 2026; src/tracking/visits) ──
// The reports: aggregates, the same for every viewer, so cached briefly.
const visits = [
  requirePermission('analytics.conversions'),
  validate({ query: visitsQuerySchema }),
  cache({ ttl: 60 }),
];
router.get('/visits/period', ...visits, visitsCtrl.period);
router.get('/visits/traffic', ...visits, visitsCtrl.traffic);
router.get('/visits/pages', ...visits, visitsCtrl.pages);
router.get('/visits/page', ...visits, visitsCtrl.page);
router.get('/visits/landing', ...visits, visitsCtrl.landing);
router.get('/visits/landing-page', ...visits, visitsCtrl.landingPage);
router.get('/visits/journeys', ...visits, visitsCtrl.journeys);
router.get('/visits/entry-points', ...visits, visitsCtrl.entryPoints);
router.get('/visits/geo', ...visits, visitsCtrl.geo);
router.get('/visits/heatmap', ...visits, visitsCtrl.heatmap);
router.get('/visits/problems', ...visits, visitsCtrl.problems);

// Single visits, page by page (never who): their own permission, never cached
router.get(
  '/visits/sessions',
  requirePermission('analytics.journeys'),
  validate({ query: visitsQuerySchema }),
  visitsCtrl.sessions
);
router.get('/visits/sessions/:id', requirePermission('analytics.journeys'), visitsCtrl.session);

// What needs attention: read with the reports, acted on with `analytics.manage`
router.get(
  '/visits/attention',
  requirePermission('analytics.conversions'),
  validate({ query: visitsCtrl.attentionQuerySchema }),
  visitsCtrl.attention
);
router.post(
  '/visits/attention/check',
  requirePermission('analytics.manage'),
  audit('ANALYTICS_CHECK_RUN', 'AnalyticsAlert'),
  visitsCtrl.attentionCheck
);
router.post(
  '/visits/attention/:id',
  requirePermission('analytics.manage'),
  validate({ body: visitsCtrl.alertActionSchema }),
  audit('ANALYTICS_ALERT_UPDATED', 'AnalyticsAlert'),
  visitsCtrl.alertAction
);

// Campaign links (the link builder)
router.get(
  '/visits/campaign-links',
  requirePermission('analytics.conversions'),
  validate({ query: visitsQuerySchema.extend({ archived: z.enum(['yes', 'no']).optional() }) }),
  visitsCtrl.campaignLinks
);
router.post(
  '/visits/campaign-links',
  requirePermission('analytics.manage'),
  validate({ body: campaignLinkInputSchema }),
  audit('CAMPAIGN_LINK_CREATED', 'TrackingCampaignLink'),
  visitsCtrl.createLink
);
router.patch(
  '/visits/campaign-links/:id',
  requirePermission('analytics.manage'),
  validate({ body: campaignLinkUpdateSchema }),
  audit('CAMPAIGN_LINK_UPDATED', 'TrackingCampaignLink'),
  visitsCtrl.updateLink
);
router.delete(
  '/visits/campaign-links/:id',
  requirePermission('analytics.manage'),
  audit('CAMPAIGN_LINK_DELETED', 'TrackingCampaignLink'),
  visitsCtrl.deleteLink
);

router.get('/settings', requirePermission('platform.tracking.view'), ctrl.getSettings);
router.put(
  '/settings',
  requirePermission('platform.tracking.edit'),
  validate({ body: trackingSettingsUpdateSchema }),
  audit('TRACKING_SETTINGS_UPDATED', 'TrackingSetting', { redact: ['metaAccessToken'] }),
  ctrl.putSettings
);

export default router;
