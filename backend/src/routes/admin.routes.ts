import { Role } from '@prisma/client';
import { Router } from 'express';
import { createBullBoard } from '@bull-board/api';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { ExpressAdapter } from '@bull-board/express';
import * as adminController from '../controllers/admin.controller';
import * as analyticsPage from '../controllers/analytics-page.controller';
import * as resumeAdmin from '../controllers/resume-admin.controller';
import * as emailPreviewController from '../controllers/email-preview.controller';
import * as permissionController from '../controllers/admin-permission.controller';
import * as lockController from '../controllers/resource-lock.controller';
import { audit } from '../middleware/audit';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { exportLimiter } from '../middleware/rate-limit';
import { requireMfaEnabled } from '../middleware/require-mfa';
import {
  requireAnyPermission,
  requirePermission,
  requireSubjectPermission,
  superAdminOnly,
} from '../middleware/require-permission';
import { trackAdminActivity } from '../middleware/admin-activity';
import {
  lockAcquireSchema,
  lockBatchSchema,
  lockBodySchema,
  lockQuerySchema,
} from '../schemas/admin-permission.schema';
import {
  approveJobReviewSchema,
  auditLogQuerySchema,
  flagJobSchema,
  jobReviewQueueSchema,
  rejectJobReviewSchema,
  suspendUserSchema,
  updateUserRoleSchema,
} from '../schemas/admin.schema';
import * as staffDashboard from '../controllers/staff-dashboard.controller';
import { kafkaEventsService } from '../services/kafka-events.service';
import { validate } from '../validators/validate';
import { z } from 'zod';

// Import all BullMQ queues for Bull Board monitoring
import { ALL_INGEST_QUEUES } from '../ingest/queues';
import { emailQueue } from '../jobs/email.queue';
import { smsQueue } from '../jobs/sms.queue';
import { fcmQueue } from '../jobs/fcm.queue';
import { webPushQueue } from '../jobs/web-push.queue';
import { inAppQueue } from '../jobs/in-app.queue';
import { whatsappQueue } from '../jobs/whatsapp.queue';
import { whatsappInboundQueue } from '../jobs/whatsapp-inbound.queue';
import { whatsappMediaQueue } from '../jobs/whatsapp-media.queue';
import { whatsappCampaignQueue } from '../jobs/whatsapp-campaign.queue';
import { webhookQueue } from '../jobs/webhook.queue';
import { matchingQueue } from '../jobs/matching.queue';
import { geocodingQueue } from '../jobs/geocoding.queue';
import { resumeParseQueue } from '../jobs/resume-parse.queue';
import { schedulerQueue } from '../jobs/scheduler.queue';
import { onboardingDripQueue } from '../jobs/onboarding-drip.queue';
import { imageProcessingQueue } from '../jobs/image-processing.queue';

// Bull Board setup
const serverAdapter = new ExpressAdapter();
serverAdapter.setBasePath('/api/v1/admin/queues');

createBullBoard({
  queues: [
    new BullMQAdapter(emailQueue),
    new BullMQAdapter(smsQueue),
    new BullMQAdapter(fcmQueue),
    new BullMQAdapter(webPushQueue),
    new BullMQAdapter(inAppQueue),
    new BullMQAdapter(whatsappQueue),
    new BullMQAdapter(whatsappInboundQueue),
    new BullMQAdapter(whatsappMediaQueue),
    new BullMQAdapter(whatsappCampaignQueue),
    new BullMQAdapter(webhookQueue),
    new BullMQAdapter(matchingQueue),
    new BullMQAdapter(geocodingQueue),
    new BullMQAdapter(resumeParseQueue),
    new BullMQAdapter(schedulerQueue),
    new BullMQAdapter(onboardingDripQueue),
    new BullMQAdapter(imageProcessingQueue),
    // The external jobs engine's queues (run by the ingest worker).
    ...ALL_INGEST_QUEUES.map((q) => new BullMQAdapter(q)),
  ],
  serverAdapter,
});

/**
 * The time a replay covers. With the zone in it: the page sent India's clock
 * without one, and the server read it as UTC, 5½ hours later.
 */
const replaySchema = z
  .object({
    startTime: z.string().datetime({ offset: true }).pipe(z.coerce.date()),
    endTime: z.string().datetime({ offset: true }).pipe(z.coerce.date()),
    eventTypes: z.array(z.string().min(1).max(80)).max(100).optional(),
  })
  .refine((q) => q.startTime < q.endTime, {
    message: 'The end must be after the start',
    path: ['endTime'],
  });

const router = Router();

// Protect all admin routes
router.use(protect);
router.use(restrictTo(Role.ADMIN, Role.SUPER_ADMIN));
router.use(requireMfaEnabled);
// Passive activity capture — must sit after `protect` (needs req.user) and
// before the handlers (hooks the response lifecycle).
router.use(trackAdminActivity);

// ── Self-service: the caller's own effective permissions ───────────────
// Deliberately ungated beyond "is an admin": reading your OWN permission
// set leaks nothing, and the frontend needs it before it can render any
// permission-aware chrome at all.
router.get('/me/permissions', permissionController.getMyPermissions);

// ── Soft locks / presence ──────────────────────────────────────────────
// Open to every admin. Holding a lock grants no access to the underlying
// record — see resource-lock.controller.ts for why these carry no
// permission gate.
router.get('/locks', validate(lockQuerySchema), lockController.getLockState);
router.post('/locks', validate(lockAcquireSchema), lockController.acquireLock);
router.post('/locks/heartbeat', validate(lockBodySchema), lockController.heartbeatLock);
router.post('/locks/release', validate(lockBodySchema), lockController.releaseLock);
router.post('/locks/batch', validate(lockBatchSchema), lockController.getLockStates);

// Bull Board queue monitor dashboard. SUPER_ADMIN only and NOT grantable —
// the queue UI can drain, retry and delete live jobs across every system,
// so `platform.queues` is marked superAdminOnly in the registry.
router.use('/queues', superAdminOnly, serverAdapter.getRouter());

// The dashboard both roles land on. Open to every admin: each part of the
// answer checks the permission of the page it opens (src/staff-dashboard).
router.get(
  '/dashboard',
  validate({ query: staffDashboard.staffDashboardQuery }),
  staffDashboard.dashboard
);
router.get('/dashboard/latest', staffDashboard.latest);
// The systems, the job queues and the events consumer (the System page)
router.get('/system', superAdminOnly, staffDashboard.system);
router.get('/system/queues/:name/failed', superAdminOnly, staffDashboard.queueFailures);
router.post(
  '/system/queues/:name/failed/:jobId/retry',
  superAdminOnly,
  audit('QUEUE_JOB_RETRY', 'QueueJob', { idParam: 'jobId' }),
  staffDashboard.retryQueueJob
);

// ── User management ────────────────────────────────────────────────────
// The LIST legitimately serves both subjects, so it admits either view
// permission and `adminController.getUsers` narrows the result set to the
// subjects the caller actually holds (a candidates-only admin never sees an
// employer row).
//
// The per-record routes use `requireSubjectPermission`, which picks
// `users.candidates.*` or `users.employers.*` from the TARGET's role. A
// plain `requireAnyPermission` here would let a candidates-only admin
// suspend an employer — collapsing the subject split the registry exists to
// express. It also folds in the admin-target refusal, so none of these can
// be pointed at a peer admin.
router.get(
  '/users',
  requireAnyPermission('users.candidates.account.view', 'users.employers.account.view'),
  adminController.getUsers
);
router.get('/users/:id', requireSubjectPermission('account.view'), adminController.getUserDetails);
// A candidate's resume files (the profile resume, others they keep, the one
// generated), read through the server to view or download, and what they did
// with the resume tools (services/candidate-resume-files.service.ts)
router.get(
  '/users/:id/resumes',
  requirePermission('users.candidates.profile.resume'),
  validate({ params: z.object({ id: z.string().uuid() }) }),
  resumeAdmin.candidateResumes
);
router.get(
  '/users/:id/resumes/:fileId/download',
  requirePermission('users.candidates.profile.resume'),
  validate({
    params: z.object({ id: z.string().uuid(), fileId: z.string().regex(/^[a-f0-9]{16}$/) }),
  }),
  resumeAdmin.candidateResumeFile
);
router.delete(
  '/users/:id',
  requireSubjectPermission('account.delete'),
  audit('DELETE_USER', 'User'),
  adminController.deleteUser
);
router.patch(
  '/users/:id/suspend',
  requireSubjectPermission('account.suspend'),
  validate(suspendUserSchema),
  audit('SUSPEND_USER', 'User', { failuresOnly: true }),
  adminController.suspendUser
);
router.patch(
  '/users/:id/activate',
  requireSubjectPermission('account.activate'),
  audit('ACTIVATE_USER', 'User', { failuresOnly: true }),
  adminController.activateUser
);
// Changing a role can mint an admin, so this stays super-admin-only
// regardless of any grant.
router.patch(
  '/users/:id/role',
  superAdminOnly,
  validate(updateUserRoleSchema),
  audit('UPDATE_USER_ROLE', 'User', { failuresOnly: true }),
  adminController.updateUserRole
);

router.get('/jobs', requirePermission('jobs.listing.view'), adminController.getAllJobs);
// Jobs from companies that aren't verified, waiting for review before going
// live (job-review.service.ts): the queue, and the two decisions
router.get(
  '/jobs/review-queue',
  requirePermission('jobs.listing.view'),
  validate(jobReviewQueueSchema),
  adminController.getJobReviewQueue
);
router.post(
  '/jobs/:id/review/approve',
  requirePermission('jobs.moderation.approve'),
  validate(approveJobReviewSchema),
  audit('JOB_REVIEW_APPROVE', 'JobPost'),
  adminController.approveJobReview
);
router.post(
  '/jobs/:id/review/reject',
  requirePermission('jobs.moderation.reject'),
  validate(rejectJobReviewSchema),
  audit('JOB_REVIEW_REJECT', 'JobPost'),
  adminController.rejectJobReview
);
router.delete(
  '/jobs/:id',
  requirePermission('jobs.moderation.delete'),
  audit('DELETE_JOB', 'Job', { failuresOnly: true }),
  adminController.deleteJob
);
router.patch(
  '/jobs/:id/status',
  requirePermission('jobs.moderation.approve'),
  audit('MODERATE_JOB', 'Job'),
  adminController.moderateJob
);
router.patch(
  '/jobs/:id/flag',
  requirePermission('jobs.moderation.flag'),
  validate(flagJobSchema),
  audit('FLAG_JOB', 'Job', { failuresOnly: true }),
  adminController.flagJob
);

// The Analytics page (src/analytics/staff): each tab, and each part of one, by
// the permission of the page it is about
router.get('/analytics', requirePermission('analytics.overview'), analyticsPage.staffAnalytics);
router.get(
  '/analytics/export',
  requirePermission('analytics.overview', 'reports.exports.analytics'),
  exportLimiter,
  audit('ANALYTICS_EXPORTED', 'Analytics'),
  analyticsPage.staffAnalyticsFile
);
// Either the platform-wide key OR a per-subject activity key gets you in;
// the controller then decides which one this particular query needs (a
// `performedBy`-pinned read of one candidate/employer only needs the
// narrow key, an unfiltered read of the whole trail needs the platform one).
router.get(
  '/audit-logs',
  requireAnyPermission(
    'platform.audit_logs.view',
    'users.candidates.activity.audit',
    'users.employers.activity.audit'
  ),
  validate(auditLogQuerySchema),
  adminController.getAuditLogs
);

// Email template preview
router.get(
  '/email-templates',
  requirePermission('platform.email_templates.view'),
  emailPreviewController.listTemplates
);
router.post(
  '/email-templates/preview',
  requirePermission('platform.email_templates.preview'),
  emailPreviewController.previewTemplate
);
router.post(
  '/email-templates/test',
  requirePermission('platform.email_templates.test_send'),
  audit('EMAIL_TEMPLATE_TEST_SEND', 'EmailTemplate'),
  emailPreviewController.sendTestEmail
);

// ── Kafka (the System page) ─────────────────────────────────────────────
// These routes were previously commented "SUPER_ADMIN only" but
// carried NO guard beyond the router-level `restrictTo(ADMIN, SUPER_ADMIN)`
// — any admin could read the event stream and replay arbitrary time ranges
// back into it. `platform.kafka` is marked superAdminOnly in the registry
// and `superAdminOnly` is now actually applied here.
router.get('/kafka-events', superAdminOnly, async (_req, res) => {
  const limit = Math.min(Math.max(Math.trunc(Number(_req.query.limit)) || 20, 1), 100);
  const events = await kafkaEventsService.getRecentEvents(limit);
  res.status(200).json({ status: 'success', data: events });
});

router.get('/kafka-dlq', superAdminOnly, async (req, res, next) => {
  try {
    const { kafkaReplayService } = await import('../services/kafka-replay.service');
    const page = Math.max(Math.trunc(Number(req.query.page)) || 1, 1);
    const limit = Math.min(Math.max(Math.trunc(Number(req.query.limit)) || 20, 1), 100);
    const replayed =
      req.query.replayed === 'true' ? true : req.query.replayed === 'false' ? false : undefined;
    const data = await kafkaReplayService.getDlqMessages(page, limit, replayed);
    res.status(200).json({ status: 'success', data });
  } catch (error) {
    next(error);
  }
});

router.post(
  '/kafka-dlq/:id/replay',
  superAdminOnly,
  audit('KAFKA_DLQ_REPLAY', 'KafkaDlqMessage'),
  async (req, res, next) => {
    try {
      const { kafkaReplayService } = await import('../services/kafka-replay.service');
      await kafkaReplayService.replayDlqMessage(req.params.id as string);
      res.status(200).json({ status: 'success', message: 'DLQ message replayed' });
    } catch (error) {
      next(error);
    }
  }
);

// Take one that needs no replay off the list
router.delete(
  '/kafka-dlq/:id',
  superAdminOnly,
  validate({ params: z.object({ id: z.string().uuid() }) }),
  audit('KAFKA_DLQ_DISMISS', 'KafkaDlqMessage'),
  async (req, res, next) => {
    try {
      const { kafkaReplayService } = await import('../services/kafka-replay.service');
      await kafkaReplayService.dismissDlqMessage(req.params.id as string);
      res.status(200).json({ status: 'success', data: null });
    } catch (error) {
      next(error);
    }
  }
);

// The kinds of event kept for a replay, and since when
router.get('/kafka-replay', superAdminOnly, async (_req, res, next) => {
  try {
    const { kafkaReplayService } = await import('../services/kafka-replay.service');
    res.status(200).json({ status: 'success', data: await kafkaReplayService.keptEvents() });
  } catch (error) {
    next(error);
  }
});

// How many events a replay would publish, before anyone starts one
router.get('/kafka-replay/preview', superAdminOnly, async (req, res, next) => {
  try {
    const { kafkaReplayService } = await import('../services/kafka-replay.service');
    const types = typeof req.query.eventTypes === 'string' ? req.query.eventTypes : '';
    const q = replaySchema.parse({
      startTime: req.query.startTime,
      endTime: req.query.endTime,
      ...(types ? { eventTypes: types.split(',') } : {}),
    });
    const data = await kafkaReplayService.replayPreview(q.startTime, q.endTime, q.eventTypes);
    res.status(200).json({ status: 'success', data });
  } catch (error) {
    next(error);
  }
});

router.post(
  '/kafka-replay',
  superAdminOnly,
  audit('KAFKA_REPLAY', 'KafkaEvent'),
  async (req, res, next) => {
    try {
      const { kafkaReplayService } = await import('../services/kafka-replay.service');
      const q = replaySchema.parse(req.body);
      const data = await kafkaReplayService.replayEvents(q.startTime, q.endTime, q.eventTypes);
      res.status(200).json({ status: 'success', data });
    } catch (error) {
      next(error);
    }
  }
);

// Content Moderation
router.get(
  '/moderation/keywords',
  requirePermission('moderation.keywords.view'),
  adminController.getModerationKeywords
);
router.post(
  '/moderation/keywords',
  requirePermission('moderation.keywords.add'),
  audit('ADD_MODERATION_KEYWORD', 'Moderation'),
  adminController.addModerationKeyword
);
router.delete(
  '/moderation/keywords/:keyword',
  requirePermission('moderation.keywords.remove'),
  audit('REMOVE_MODERATION_KEYWORD', 'Moderation'),
  adminController.removeModerationKeyword
);

// Application Monitoring
router.get(
  '/applications',
  requirePermission('jobs.applications.view'),
  adminController.getApplications
);
router.get(
  '/applications/stats',
  requirePermission('jobs.applications.stats'),
  adminController.getApplicationStats
);
// The resume sent with an application (as it was when they applied), read
// through the server to view or download (services/candidate-resume-files.service.ts)
router.get(
  '/applications/:id/resume/download',
  requirePermission('users.candidates.profile.resume'),
  validate({ params: z.object({ id: z.string().uuid() }) }),
  resumeAdmin.applicationResumeFile
);

// Export Job Monitoring
router.get(
  '/export-jobs',
  requirePermission('reports.jobs_monitor.view'),
  adminController.getExportJobs
);
router.delete(
  '/export-jobs/:jobId',
  requirePermission('reports.jobs_monitor.cancel'),
  audit('CANCEL_EXPORT_JOB', 'ExportJob'),
  adminController.cancelExportJob
);

// Online users & trending
router.get('/online-stats', requirePermission('analytics.live'), adminController.getOnlineStats);
router.get('/trending', requirePermission('analytics.trending'), adminController.getTrending);

// Note: Verification routes are under /verifications/pending and /verifications/:id/review
// which are also admin restricted.

export default router;
