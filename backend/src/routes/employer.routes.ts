import { Router } from 'express';
import multer from 'multer';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import * as employerController from '../controllers/employer.controller';
import * as jobTemplateController from '../controllers/job-template.controller';
import * as jobController from '../controllers/job.controller';
import { Role } from '@prisma/client';
import { validate } from '../validators/validate';
import { updateCompanyProfileSchema } from '../schemas/employer.schema';
import { createJobTemplateSchema, updateJobTemplateSchema } from '../schemas/job-template.schema';
import { audit } from '../middleware/audit';
import { cache } from '../middleware/cache';
import { exportLimiter } from '../middleware/rate-limit';
import { planGate } from '../middleware/plan-gate';
import { requireTeamPermission, requireTeamSeat } from '../middleware/team-permission';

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
router.get('/:id/public', cache({ ttl: 300 }), employerController.getPublicCompany);

// All routes require authentication and EMPLOYER role. The company is the
// one the employer works in (theirs, or their team's); team members need
// the permission each route names (middleware/team-permission.ts).
router.use(protect);
router.use(restrictTo(Role.EMPLOYER));

router.get('/dashboard', requireTeamSeat, employerController.getDashboard);
router.get('/engagement-metrics', requireTeamSeat, employerController.getEngagementMetrics);
router.get('/analytics', requireTeamPermission('analytics.view'), employerController.getAnalytics);
router.get(
  '/analytics/export',
  requireTeamPermission('analytics.view'),
  employerController.exportAnalytics
);

router.get('/me/completeness', requireTeamSeat, employerController.getProfileCompleteness);
router.get('/me', requireTeamSeat, employerController.getMyCompany);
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
  validate(createJobTemplateSchema),
  audit('JOB_TEMPLATE_CREATE', 'JobTemplate'),
  jobTemplateController.createTemplate
);
router.put(
  '/job-templates/:id',
  requireTeamPermission('jobs.manage'),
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
