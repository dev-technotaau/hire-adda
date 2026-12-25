import { requireAnyTeamPermission, requireTeamPermission } from '../middleware/team-permission';
import { Router } from 'express';
import multer from 'multer';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { trackAdminActivity } from '../middleware/admin-activity';
import * as candidateController from '../controllers/candidate.controller';
import * as resumeBuilder from '../controllers/resume-builder.controller';
import * as analyticsPage from '../controllers/analytics-page.controller';
import * as jobAlertController from '../controllers/job-alert.controller';
import * as anonymousController from '../controllers/anonymous-profile.controller';
import { z } from 'zod';
import { Role } from '@prisma/client';
import { validate } from '../validators/validate';
import { updateCandidateProfileSchema } from '../schemas/candidate.schema';
import {
  createJobAlertSchema,
  setStageAlertsSchema,
  updateJobAlertSchema,
} from '../schemas/job-alert.schema';
import { audit } from '../middleware/audit';
import { cache } from '../middleware/cache';
import {
  apiLimiter,
  exportLimiter,
  resumeDesignWriteLimiter,
  resumeGalleryLimiter,
  resumeGenerateLimiter,
  resumePreviewLimiter,
} from '../middleware/rate-limit';
import { planGate } from '../middleware/plan-gate';

const router = Router();

const storage = multer.memoryStorage();

const ALLOWED_RESUME_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

const resumeUpload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_RESUME_TYPES.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Invalid file type. Allowed: ${ALLOWED_RESUME_TYPES.join(', ')}`));
    }
  },
});

const imageUpload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_IMAGE_TYPES.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Invalid file type. Allowed: ${ALLOWED_IMAGE_TYPES.join(', ')}`));
    }
  },
});

router.use(protect);
// The CV-database routes below are ADMIN-reachable and now permission-gated,
// so admin access to candidate records belongs in the activity feed like every
// other admin surface. Non-admin traffic is ignored by the middleware.
router.use(trackAdminActivity);

// Candidate-only routes
// The links their menus show only for some candidates (candidate-menu.service.ts)
router.get('/me/menu', restrictTo(Role.CANDIDATE), candidateController.getMenu);
router.get('/me/dashboard', restrictTo(Role.CANDIDATE), candidateController.getDashboard);
// The cards for their career stage: skills jobs ask for, companies hiring
// freshers, the stage lists' counts (docs/candidate-career-stage/STAGE-FEATURES.md)
router.get('/me/stage-insights', restrictTo(Role.CANDIDATE), candidateController.getStageInsights);
// Pay for their role and level, with its basis; by city, size and their own pay on Premium
router.get('/me/pay-insights', restrictTo(Role.CANDIDATE), candidateController.getPayInsights);
// The anonymous profile (STAGE-FEATURES EP4): the switch, and employers'
// requests to connect (anonymous-profile.service.ts)
router.get('/me/anonymous', restrictTo(Role.CANDIDATE), anonymousController.getMyAnonymous);
router.put(
  '/me/anonymous',
  restrictTo(Role.CANDIDATE),
  validate({ body: z.object({ on: z.boolean() }).strict() }),
  audit('CANDIDATE_ANONYMOUS_SET', 'CandidateProfile'),
  anonymousController.setMyAnonymous
);
router.get(
  '/me/connect-requests',
  restrictTo(Role.CANDIDATE),
  anonymousController.getMyConnectRequests
);
router.post(
  '/me/connect-requests/:id/respond',
  restrictTo(Role.CANDIDATE),
  validate({
    params: z.object({ id: z.string().uuid() }),
    body: z.object({ accept: z.boolean() }).strict(),
  }),
  audit('CONNECT_REQUEST_RESPOND', 'CandidateConnectRequest'),
  anonymousController.answerConnectRequest
);
// The fresher toolkit's content (STAGE-FEATURES FP2, FP4): approved content only
router.get('/me/interview-prep', restrictTo(Role.CANDIDATE), candidateController.getInterviewPrep);
router.get('/me/project-briefs', restrictTo(Role.CANDIDATE), candidateController.getProjectBriefs);
router.get(
  '/me/completeness',
  restrictTo(Role.CANDIDATE),
  candidateController.getProfileCompleteness
);
router.get(
  '/me/resume/readiness',
  restrictTo(Role.CANDIDATE),
  candidateController.getResumeReadiness
);
router.get(
  '/me/resume/templates',
  restrictTo(Role.CANDIDATE),
  candidateController.listResumeTemplates
);
// Every template with a made-up candidate: the picker's thumbnails
router.get(
  '/me/resume/templates/previews',
  restrictTo(Role.CANDIDATE),
  candidateController.getResumeTemplatePreviews
);
// One template opened to look at before choosing (counted for resume insights)
router.get(
  '/me/resume/templates/:templateId/preview',
  restrictTo(Role.CANDIDATE),
  candidateController.getResumeTemplatePreview
);
// The resume builder (25 Nov 2026): designs, live preview, gallery, PDF
router.get('/me/resume/builder', restrictTo(Role.CANDIDATE), resumeBuilder.getResumeBuilder);
// The resume as HTML in a design (live preview; renders, changes nothing)
router.post(
  '/me/resume/preview',
  restrictTo(Role.CANDIDATE),
  resumePreviewLimiter,
  resumeBuilder.previewResumeDesign
);
// The resume in every template (the gallery; renders, changes nothing)
router.post(
  '/me/resume/gallery',
  restrictTo(Role.CANDIDATE),
  resumeGalleryLimiter,
  resumeBuilder.resumeGallery
);
router.get('/me/resume/designs', restrictTo(Role.CANDIDATE), resumeBuilder.listResumeDesigns);
router.post(
  '/me/resume/designs',
  restrictTo(Role.CANDIDATE),
  resumeDesignWriteLimiter,
  audit('RESUME_DESIGN_CREATE', 'ResumeDesign'),
  resumeBuilder.createResumeDesign
);
// The builder saves each change a moment after it is made
router.put(
  '/me/resume/designs/:id',
  restrictTo(Role.CANDIDATE),
  resumeDesignWriteLimiter,
  resumeBuilder.updateResumeDesign
);
router.delete(
  '/me/resume/designs/:id',
  restrictTo(Role.CANDIDATE),
  resumeDesignWriteLimiter,
  audit('RESUME_DESIGN_DELETE', 'ResumeDesign'),
  resumeBuilder.deleteResumeDesign
);
router.get(
  '/me/resume/designs/:id/text',
  restrictTo(Role.CANDIDATE),
  resumePreviewLimiter,
  resumeBuilder.resumeDesignText
);
// A version's own PDF, through the API (kept private, docs/r2-storage/PLAN.md);
// ?download=1: saved rather than shown
router.get(
  '/me/resume/designs/:id/pdf',
  restrictTo(Role.CANDIDATE),
  resumePreviewLimiter,
  audit('RESUME_DOWNLOAD_OWN', 'ResumeDesign'),
  resumeBuilder.resumeDesignPdf
);
// A version's PDF taken off (each version keeps its own since 26 Nov 2026)
router.delete(
  '/me/resume/designs/:id/pdf',
  restrictTo(Role.CANDIDATE),
  resumeDesignWriteLimiter,
  audit('RESUME_PDF_REMOVE', 'ResumeDesign'),
  resumeBuilder.removeResumeDesignPdf
);
// Each version's PDF and what the profile resume is (the profile page's list)
router.get('/me/resume/pdfs', restrictTo(Role.CANDIDATE), resumeBuilder.listResumePdfs);
router.post(
  '/me/resume/generate',
  restrictTo(Role.CANDIDATE),
  resumeGenerateLimiter,
  audit('RESUME_GENERATE', 'CandidateProfile'),
  resumeBuilder.generateResumeFromDesign
);
router.post(
  '/me/resume/use-generated',
  restrictTo(Role.CANDIDATE),
  audit('RESUME_USE_GENERATED', 'CandidateProfile'),
  candidateController.useGeneratedResume
);
router.get('/me/profile-views', restrictTo(Role.CANDIDATE), candidateController.getProfileViews);
// My profile as an employer sees it (Profile → Preview as employer)
router.get(
  '/me/employer-view',
  restrictTo(Role.CANDIDATE),
  candidateController.getEmployerViewPreview
);

// Analytics (src/analytics): a tab at a time, the page as a file, the dashboard's charts
router.get('/me/analytics', restrictTo(Role.CANDIDATE), analyticsPage.candidateAnalytics);
router.get(
  '/me/analytics/dashboard',
  restrictTo(Role.CANDIDATE),
  analyticsPage.candidateDashboardAnalytics
);
router.get(
  '/me/analytics/export',
  restrictTo(Role.CANDIDATE),
  exportLimiter,
  analyticsPage.candidateAnalyticsFile
);

// Job Alerts
router.get('/me/job-alerts', restrictTo(Role.CANDIDATE), jobAlertController.getAlerts);
// Candidate Premium's stage alerts: walk-ins near them, jobs that take their
// notice period, jobs open to their degree and batch (STAGE-FEATURES H1–H3)
router.get('/me/stage-alerts', restrictTo(Role.CANDIDATE), jobAlertController.getStageAlerts);
router.put(
  '/me/stage-alerts',
  restrictTo(Role.CANDIDATE),
  validate(setStageAlertsSchema),
  audit('JOB_ALERT_STAGE_SET', 'JobAlert'),
  jobAlertController.setStageAlerts
);
router.post(
  '/me/job-alerts',
  restrictTo(Role.CANDIDATE),
  validate(createJobAlertSchema),
  audit('JOB_ALERT_CREATE', 'JobAlert'),
  jobAlertController.createAlert
);
router.put(
  '/me/job-alerts/:id',
  restrictTo(Role.CANDIDATE),
  validate(updateJobAlertSchema),
  audit('JOB_ALERT_UPDATE', 'JobAlert'),
  jobAlertController.updateAlert
);
router.delete(
  '/me/job-alerts/:id',
  restrictTo(Role.CANDIDATE),
  audit('JOB_ALERT_DELETE', 'JobAlert'),
  jobAlertController.deleteAlert
);
router.get(
  '/me/job-alerts/:id/matches',
  restrictTo(Role.CANDIDATE),
  jobAlertController.getAlertMatches
);

router.get('/me', restrictTo(Role.CANDIDATE), candidateController.getMyProfile);
router.put(
  '/me',
  restrictTo(Role.CANDIDATE),
  validate(updateCandidateProfileSchema),
  audit('PROFILE_UPDATE', 'CandidateProfile'),
  candidateController.updateMyProfile
);

router.post(
  '/me/resume',
  restrictTo(Role.CANDIDATE),
  resumeUpload.single('resume'),
  audit('RESUME_UPLOAD', 'CandidateProfile'),
  candidateController.uploadResume
);
router.delete(
  '/me/resume',
  restrictTo(Role.CANDIDATE),
  audit('RESUME_DELETE', 'CandidateProfile'),
  candidateController.deleteResume
);
// Their own resume, through the API: the file is kept private
// (docs/r2-storage/PLAN.md). ?which=generated: the latest generated PDF;
// ?download=1: saved rather than shown. Before /:id/resume/file below.
router.get(
  '/me/resume/file',
  restrictTo(Role.CANDIDATE),
  apiLimiter,
  audit('RESUME_DOWNLOAD_OWN', 'CandidateProfile'),
  candidateController.getMyResumeFile
);
router.post(
  '/me/resume/parse',
  restrictTo(Role.CANDIDATE),
  audit('RESUME_PARSE', 'CandidateProfile'),
  candidateController.triggerResumeParse
);
// This month's AI resume-parse allowance (free 1, Candidate Premium 5).
router.get(
  '/me/resume/parse-quota',
  restrictTo(Role.CANDIDATE),
  candidateController.getResumeParseQuota
);
router.get(
  '/me/resume/parsed',
  restrictTo(Role.CANDIDATE),
  candidateController.getParsedResumeData
);
router.post(
  '/me/avatar',
  restrictTo(Role.CANDIDATE),
  imageUpload.single('avatar'),
  audit('PROFILE_AVATAR_UPLOAD', 'User'),
  candidateController.uploadAvatar
);
router.delete(
  '/me/avatar',
  restrictTo(Role.CANDIDATE),
  audit('PROFILE_AVATAR_REMOVE', 'User'),
  candidateController.removeAvatar
);

// Profile boost (Candidate Premium — 7-day BOOST_DAYS pool spent 1 day at a time)
router.get('/me/boost', restrictTo(Role.CANDIDATE), candidateController.getMyBoostStatus);
router.post(
  '/me/boost/activate',
  restrictTo(Role.CANDIDATE),
  apiLimiter,
  audit('PROFILE_BOOST_ACTIVATE', 'CandidateProfile'),
  candidateController.activateMyBoost
);

// Employer/Admin: Search & view candidates
router.get(
  '/',
  restrictTo(Role.EMPLOYER, Role.ADMIN, Role.SUPER_ADMIN),
  requireTeamPermission('candidates.search'),
  // The CV database, gated as on /employers/candidates/search (the app's
  // search). Without it any employer could page through every candidate
  // here, unmetered (no SEARCH_RESULT pool meant no metering).
  planGate({
    require: ['feature.cv_db_access'],
    minResource: { unit: 'SEARCH_RESULT', amount: 1 },
    skipForRoles: ['SUPER_ADMIN', 'ADMIN'],
  }),
  cache({ ttl: 60, perUser: true }),
  candidateController.searchCandidates
);
router.get(
  '/:id',
  restrictTo(Role.EMPLOYER, Role.ADMIN, Role.SUPER_ADMIN),
  // From the CV database or from the applicants of a job
  requireAnyTeamPermission('candidates.search', 'applications.view'),
  cache({ ttl: 300, perUser: true }),
  candidateController.getCandidateProfile
);
router.get(
  '/:id/resume',
  requireAnyTeamPermission('candidates.search', 'applications.view'),
  apiLimiter,
  audit('RESUME_DOWNLOAD', 'CandidateProfile'),
  candidateController.getResumeDownloadUrl
);
// The CV itself, with the employer's footer and reference (cv-trace.service)
router.get(
  '/:id/resume/file',
  restrictTo(Role.EMPLOYER),
  requireAnyTeamPermission('candidates.search', 'applications.view'),
  apiLimiter,
  audit('RESUME_DOWNLOAD', 'CandidateProfile'),
  candidateController.getResumeFile
);

export default router;
