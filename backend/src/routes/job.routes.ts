import { Router } from 'express';
import { protect, optionalAuth } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { cache } from '../middleware/cache';
import { etagCache } from '../middleware/etag';
import { SEARCH_TAGS, jobTag } from '../services/cache-tags';
import * as jobController from '../controllers/job.controller';
import { validate } from '../validators/validate';
import {
  createJobSchema,
  updateJobSchema,
  updateApplicationStatusSchema,
  updateOfflineHiresSchema,
  applyToJobSchema,
  revealHrContactSchema,
  saveJobSchema,
} from '../schemas/job.schema';
import { searchJobsSchema } from '../schemas/search.schema';
import { Role } from '@prisma/client';
import { audit } from '../middleware/audit';
import { planGate } from '../middleware/plan-gate';
import { hrContactRevealLimiter } from '../middleware/rate-limit';
import { requireTeamPermission } from '../middleware/team-permission';
import { JOB_RICH_TEXT, richText } from '../middleware/rich-text';

const router = Router();

// Public: Search jobs (cached 60s — high-volume, query-string based, ETag for 304).
// Tagged: any applied job change makes the cached pages stale at once.
// A signed-in candidate's best-match order fits their profile, so a caller
// who is signed in is cached apart (perUser); guests share the entry.
router.get(
  '/',
  validate(searchJobsSchema),
  optionalAuth,
  etagCache({ ttl: 60 }),
  cache({ ttl: 60, tags: () => [SEARCH_TAGS.jobs], perUser: true }),
  jobController.searchJobs
);

// --- Static paths MUST be registered before /:id to avoid route conflicts ---

// Candidate: Get Saved Jobs
router.get('/saved', protect, restrictTo(Role.CANDIDATE), jobController.getSavedJobs);
// Candidate: every saved job's id (the filled bookmarks; the list above pages at 100)
router.get('/saved/ids', protect, restrictTo(Role.CANDIDATE), jobController.getSavedJobIds);

// Candidate: Get Applied Jobs
router.get('/applications/me', protect, restrictTo(Role.CANDIDATE), jobController.getAppliedJobs);
// Candidate: every applied job id (the Applied badges; the list above pages at 100)
router.get(
  '/applications/me/ids',
  protect,
  restrictTo(Role.CANDIDATE),
  jobController.getAppliedJobIds
);

// Employer: Get my posted jobs
router.get(
  '/employer/my-jobs',
  protect,
  restrictTo(Role.EMPLOYER),
  requireTeamPermission('jobs.view'),
  jobController.getMyJobs
);

// Application management (static multi-segment paths)
router.get('/applications/:applicationId', protect, jobController.getApplicationDetail);
router.patch(
  '/applications/:applicationId/withdraw',
  protect,
  restrictTo(Role.CANDIDATE),
  audit('APPLICATION_WITHDRAW', 'JobApplication'),
  jobController.withdrawApplication
);
router.patch(
  '/applications/:applicationId',
  protect,
  restrictTo(Role.EMPLOYER),
  requireTeamPermission('applications.manage'),
  validate(updateApplicationStatusSchema),
  audit('APPLICATION_STATUS_UPDATE', 'JobApplication'),
  jobController.updateApplicationStatus
);

// Employer: record hires made off-platform for a posting. Declared BEFORE the
// public `/:id` GET for readability; it is a PATCH so there is no clash.
router.patch(
  '/:id/offline-hires',
  protect,
  restrictTo(Role.EMPLOYER),
  requireTeamPermission('jobs.manage'),
  validate(updateOfflineHiresSchema),
  audit('JOB_OFFLINE_HIRES_UPDATE', 'JobPost'),
  jobController.updateOfflineHires
);

// Public: View single job (cached 5min, ETag — must come AFTER static paths like /saved, /applications/me).
// The response depends on the viewer (the posting employer and admins get the
// full record), so optionalAuth runs first and the cache is keyed per user.
router.get(
  '/:id',
  optionalAuth,
  etagCache({ ttl: 300 }),
  cache({ ttl: 300, perUser: true, tags: (req) => [jobTag(String(req.params.id))] }),
  jobController.getJob
);

// --- Dynamic /:id routes (all protected) ---

// Candidate actions
router.post(
  '/:id/apply',
  protect,
  restrictTo(Role.CANDIDATE),
  validate(applyToJobSchema),
  audit('APPLICATION_SUBMIT', 'JobPost'),
  jobController.applyToJob
);
router.post(
  '/:id/save',
  protect,
  restrictTo(Role.CANDIDATE),
  validate(saveJobSchema),
  audit('JOB_SAVE_TOGGLE', 'JobPost'),
  jobController.toggleSaveJob
);

// "Call HR" / "WhatsApp HR": reveal the recruiter's number. Candidates on a paid
// plan only; burst-limited here, capped per day and logged in the service.
router.post(
  '/:id/hr-contact',
  protect,
  restrictTo(Role.CANDIDATE),
  hrContactRevealLimiter,
  planGate({ require: ['feature.direct_hr_contact'] }),
  validate(revealHrContactSchema),
  audit('JOB_HR_CONTACT_REVEAL', 'JobPost', { failuresOnly: true }),
  jobController.revealHrContact
);

// Employer actions
router.post(
  '/:id/clone',
  protect,
  restrictTo(Role.EMPLOYER),
  requireTeamPermission('jobs.manage'),
  audit('JOB_CREATE', 'JobPost'),
  jobController.cloneJob
);
router.get(
  '/:id/applications',
  protect,
  restrictTo(Role.EMPLOYER),
  requireTeamPermission('applications.view'),
  jobController.getJobApplications
);
router.put(
  '/:id',
  protect,
  restrictTo(Role.EMPLOYER),
  requireTeamPermission('jobs.manage'),
  richText('page', JOB_RICH_TEXT),
  validate(updateJobSchema),
  audit('JOB_UPDATE', 'JobPost'),
  jobController.updateJob
);
router.patch(
  '/:id/deactivate',
  protect,
  restrictTo(Role.EMPLOYER),
  requireTeamPermission('jobs.manage'),
  audit('JOB_CLOSE', 'JobPost'),
  jobController.deactivateJob
);
// Take a job back while it waits for our team's review (an unverified
// company's): a draft again, its job credit back (job-review.service.ts)
router.patch(
  '/:id/review/withdraw',
  protect,
  restrictTo(Role.EMPLOYER),
  requireTeamPermission('jobs.manage'),
  audit('JOB_REVIEW_WITHDRAW', 'JobPost'),
  jobController.withdrawJobReview
);

// Employer: Create job
router.post(
  '/',
  protect,
  restrictTo(Role.EMPLOYER),
  requireTeamPermission('jobs.manage'),
  planGate({
    require: ['feature.job_post'],
    minResource: { unit: 'JOB_POST', amount: 1 },
    skipForRoles: ['SUPER_ADMIN', 'ADMIN'],
  }),
  richText('page', JOB_RICH_TEXT),
  validate(createJobSchema),
  audit('JOB_CREATE', 'JobPost'),
  jobController.createJob
);

export default router;
