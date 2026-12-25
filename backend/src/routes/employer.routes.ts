import { Router } from 'express';
import multer from 'multer';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import * as employerController from '../controllers/employer.controller';
import * as jobTemplateController from '../controllers/job-template.controller';
import * as jobController from '../controllers/job.controller';
import * as analyticsPage from '../controllers/analytics-page.controller';
import * as anonymousController from '../controllers/anonymous-profile.controller';
import * as exportFiles from '../controllers/data-export-files.controller';
import { z } from 'zod';
import { Role } from '@prisma/client';
import { validate } from '../validators/validate';
import {
  addOfficePhotoSchema,
  officePhotoParamsSchema,
  reorderOfficePhotosSchema,
  updateCompanyProfileSchema,
  updateOfficePhotoSchema,
} from '../schemas/employer.schema';
import { officePhotoUpload } from '../middleware/office-photo-upload';
import { createJobTemplateSchema, updateJobTemplateSchema } from '../schemas/job-template.schema';
import { audit } from '../middleware/audit';
import { cache } from '../middleware/cache';
import { SEARCH_TAGS } from '../services/cache-tags';
import { exportLimiter } from '../middleware/rate-limit';
import { planGate } from '../middleware/plan-gate';
import { requireTeamPermission, requireTeamSeat } from '../middleware/team-permission';
import { JOB_RICH_TEXT, richText } from '../middleware/rich-text';

/** A job template keeps its editor fields' formatting (middleware/rich-text). */
const jobTemplateRichText = richText(
  'page',
  JOB_RICH_TEXT.map((field) => `templateData.${field}`)
);

const router = Router();

// Configure Multer
const storage = multer.memoryStorage();
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const upload = multer({
  storage,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB
  },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_IMAGE_TYPES.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Invalid file type. Allowed: ${ALLOWED_IMAGE_TYPES.join(', ')}`));
    }
  },
});

// --- Public routes (no auth required) ---
// Tagged with the company search, which the live sync bumps on a company's
// change: a company hidden by its owner is gone within seconds, not 5 minutes
router.get(
  '/:id/public',
  cache({ ttl: 300, tags: () => [SEARCH_TAGS.employers] }),
  employerController.getPublicCompany
);

// All routes require authentication and EMPLOYER role. The company is the
// one the employer works in (theirs, or their team's); team members need
// the permission each route names (middleware/team-permission.ts).
router.use(protect);
router.use(restrictTo(Role.EMPLOYER));

router.get('/dashboard', requireTeamSeat, employerController.getDashboard);
router.get('/engagement-metrics', requireTeamSeat, analyticsPage.employerHiringMetrics);
// Analytics (src/analytics): a tab at a time, the page as a file, the dashboard's charts
router.get('/analytics', requireTeamPermission('analytics.view'), analyticsPage.employerAnalytics);
router.get(
  '/analytics/dashboard',
  requireTeamPermission('analytics.view'),
  analyticsPage.employerDashboardAnalytics
);
router.get(
  '/analytics/export',
  requireTeamPermission('analytics.view'),
  exportLimiter,
  analyticsPage.employerAnalyticsFile
);

router.get('/me/completeness', requireTeamSeat, employerController.getProfileCompleteness);
router.get('/me', requireTeamSeat, employerController.getMyCompany);
// The company page as candidates see it (Company profile → Preview as candidate)
router.get('/me/preview', requireTeamSeat, employerController.getMyCompanyPreview);
router.get('/me/preview/jobs', requireTeamSeat, employerController.getMyCompanyPreviewJobs);
router.put(
  '/me',
  requireTeamPermission('company.edit'),
  validate(updateCompanyProfileSchema),
  audit('PROFILE_UPDATE', 'CompanyProfile'),
  employerController.updateMyCompany
);

router.post(
  '/me/logo',
  requireTeamPermission('company.edit'),
  upload.single('logo'),
  audit('COMPANY_LOGO_UPLOAD', 'CompanyProfile'),
  employerController.uploadLogo
);
router.delete(
  '/me/logo',
  requireTeamPermission('company.edit'),
  audit('COMPANY_LOGO_REMOVE', 'CompanyProfile'),
  employerController.removeLogo
);
router.post(
  '/me/cover-image',
  requireTeamPermission('company.edit'),
  upload.single('coverImage'),
  audit('COMPANY_COVER_UPLOAD', 'CompanyProfile'),
  employerController.uploadCoverImage
);
router.delete(
  '/me/cover-image',
  requireTeamPermission('company.edit'),
  audit('COMPANY_COVER_REMOVE', 'CompanyProfile'),
  employerController.removeCoverImage
);

// Office photos, the company page's Gallery (12 Nov 2026,
// services/company-office-photos.service.ts). Anyone on the team sees them;
// changing them is "Edit the company page", as for the logo and cover.
router.get('/me/office-photos', requireTeamSeat, employerController.listOfficePhotos);
router.post(
  '/me/office-photos',
  requireTeamPermission('company.edit'),
  officePhotoUpload,
  validate(addOfficePhotoSchema),
  audit('COMPANY_OFFICE_PHOTO_ADD', 'CompanyProfile'),
  employerController.addOfficePhoto
);
router.patch(
  '/me/office-photos/order',
  requireTeamPermission('company.edit'),
  validate(reorderOfficePhotosSchema),
  audit('COMPANY_OFFICE_PHOTO_REORDER', 'CompanyProfile'),
  employerController.reorderOfficePhotos
);
router.patch(
  '/me/office-photos/:photoId',
  requireTeamPermission('company.edit'),
  validate(updateOfficePhotoSchema),
  audit('COMPANY_OFFICE_PHOTO_EDIT', 'CompanyProfile'),
  employerController.updateOfficePhoto
);
router.delete(
  '/me/office-photos/:photoId',
  requireTeamPermission('company.edit'),
  validate(officePhotoParamsSchema),
  audit('COMPANY_OFFICE_PHOTO_REMOVE', 'CompanyProfile'),
  employerController.removeOfficePhoto
);

router.get(
  '/me/profile-views',
  requireTeamPermission('analytics.view'),
  employerController.getProfileViews
);

router.get(
  '/candidates/search',
  requireTeamPermission('candidates.search'),
  planGate({
    require: ['feature.cv_db_access'],
    minResource: { unit: 'SEARCH_RESULT', amount: 1 },
    skipForRoles: ['SUPER_ADMIN', 'ADMIN'],
    optional: false,
  }),
  cache({ ttl: 60, perUser: true }),
  employerController.searchCandidates
);

router.post(
  '/candidates/bulk-export',
  requireTeamPermission('candidates.search', 'candidates.unlock'),
  exportLimiter,
  planGate({
    require: ['feature.bulk_download'],
    skipForRoles: ['SUPER_ADMIN', 'ADMIN'],
  }),
  audit('BULK_EXPORT_CANDIDATES', 'CandidateProfile'),
  employerController.bulkExportCandidates
);
router.post(
  '/candidates/bulk-export-resumes',
  requireTeamPermission('candidates.search', 'candidates.unlock'),
  exportLimiter,
  planGate({
    require: ['feature.bulk_download'],
    skipForRoles: ['SUPER_ADMIN', 'ADMIN'],
  }),
  audit('BULK_EXPORT_RESUMES', 'CandidateProfile'),
  employerController.bulkExportResumes
);
// A finished export, for the person who asked for it: the email links the
// page these serve (docs/r2-storage/PLAN.md, R-D6)
router.get(
  '/exports/:id',
  requireTeamPermission('candidates.search', 'candidates.unlock'),
  exportFiles.getExport
);
router.get(
  '/exports/:id/file',
  requireTeamPermission('candidates.search', 'candidates.unlock'),
  audit('EXPORT_FILE_DOWNLOAD', 'DataExport'),
  exportFiles.downloadExport
);

// Candidate management
router.get(
  '/applications',
  requireTeamPermission('applications.view'),
  planGate({
    require: ['feature.job_post'],
    skipForRoles: ['SUPER_ADMIN', 'ADMIN'],
    optional: true, // soft gate — read-only listing always allowed; UI handles upsell
  }),
  jobController.getAllEmployerApplications
);
router.post(
  '/candidates/:candidateId/shortlist',
  requireTeamPermission('applications.manage'),
  audit('APPLICATION_SHORTLIST', 'JobApplication'),
  jobController.shortlistCandidateForJob
);
router.post(
  '/candidates/:candidateId/select',
  requireTeamPermission('applications.manage'),
  audit('APPLICATION_SELECT', 'JobApplication'),
  jobController.selectCandidateForJob
);
// An anonymous candidate (STAGE-FEATURES EP4): ask to connect instead of
// unlocking; no credit is spent until they accept (anonymous-profile.service.ts)
router.post(
  '/candidates/:candidateId/connect',
  requireTeamPermission('candidates.unlock'),
  // A plan that unlocks contacts, as the Unlock button needs (cv-unlock.routes):
  // an acceptance unlocks. Asking itself spends nothing.
  planGate({
    require: ['feature.cv_db_access', 'feature.contact_details'],
    requireAll: false,
  }),
  validate({
    body: z
      .object({
        message: z.string().trim().max(500).optional(),
        jobId: z.string().uuid().optional(),
      })
      .strict(),
  }),
  audit('CONNECT_REQUEST_CREATE', 'CandidateConnectRequest'),
  anonymousController.askToConnect
);
router.delete(
  '/candidates/:candidateId/connect',
  requireTeamPermission('candidates.unlock'),
  audit('CONNECT_REQUEST_WITHDRAW', 'CandidateConnectRequest'),
  anonymousController.withdrawConnectRequest
);
router.get(
  '/candidates/:candidateId/match/:jobId',
  requireTeamPermission('candidates.search'),
  cache({ ttl: 300, perUser: true }),
  employerController.getCandidateMatchScore
);
// Part of the CV database: its plan and its search results, as the search
// (9 Nov 2026; before, any employer got these, using none). Cached briefly:
// the cards say whose contacts are unlocked
router.get(
  '/candidates/:candidateId/similar',
  requireTeamPermission('candidates.search'),
  planGate({
    require: ['feature.cv_db_access'],
    minResource: { unit: 'SEARCH_RESULT', amount: 1 },
    skipForRoles: ['SUPER_ADMIN', 'ADMIN'],
  }),
  cache({ ttl: 60, perUser: true }),
  employerController.getSimilarCandidates
);

// Job Templates CRUD
router.get(
  '/job-templates',
  requireTeamPermission('jobs.view'),
  jobTemplateController.getTemplates
);
router.post(
  '/job-templates',
  requireTeamPermission('jobs.manage'),
  jobTemplateRichText,
  validate(createJobTemplateSchema),
  audit('JOB_TEMPLATE_CREATE', 'JobTemplate'),
  jobTemplateController.createTemplate
);
router.put(
  '/job-templates/:id',
  requireTeamPermission('jobs.manage'),
  jobTemplateRichText,
  validate(updateJobTemplateSchema),
  audit('JOB_TEMPLATE_UPDATE', 'JobTemplate'),
  jobTemplateController.updateTemplate
);
router.delete(
  '/job-templates/:id',
  requireTeamPermission('jobs.manage'),
  audit('JOB_TEMPLATE_DELETE', 'JobTemplate'),
  jobTemplateController.deleteTemplate
);

export default router;
