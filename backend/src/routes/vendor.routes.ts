import { Router } from 'express';
import multer from 'multer';
import { Role } from '@prisma/client';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { planGate } from '../middleware/plan-gate';
import { requireTeamPermission } from '../middleware/team-permission';
import { vendorRevealLimiter } from '../middleware/rate-limit';
import * as vendorController from '../controllers/vendor.controller';
import { audit } from '../middleware/audit';

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml'];
const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_IMAGE_TYPES.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Invalid file type. Allowed: ${ALLOWED_IMAGE_TYPES.join(', ')}`));
    }
  },
});

const router = Router();

// ── Vendor capability routes (employers with the VENDOR_CONNECT plan) ──
// Vendor is no longer a separate role: any employer can manage a vendor
// profile, while the lead inbox + job board are plan-gated.

router.use(protect);
router.use(restrictTo(Role.EMPLOYER, Role.SUPER_ADMIN));
// The company's Vendor Connect: team members need vendors.manage
router.use(requireTeamPermission('vendors.manage'));

router.get('/me', vendorController.getMyProfile);
// Whether the company may have a vendor profile: only a verified one (22 Nov 2026)
router.get('/me/eligibility', vendorController.getEligibility);
router.put(
  '/me',
  audit('VENDOR_PROFILE_UPSERT', 'VendorProfile'),
  vendorController.upsertMyProfile
);
router.post(
  '/me/logo',
  imageUpload.single('logo'),
  audit('VENDOR_LOGO_UPLOAD', 'VendorProfile'),
  vendorController.uploadLogo
);
router.patch(
  '/me/visibility',
  audit('VENDOR_VISIBILITY_SET', 'VendorProfile'),
  vendorController.setPublicFlag
);

// Lead inbox — gated by feature.vendor_leads (active VENDOR_CONNECT plan).
router.get(
  '/me/leads',
  planGate({ require: ['feature.vendor_leads'], skipForRoles: ['SUPER_ADMIN'] }),
  vendorController.listMyLeads
);
router.patch(
  '/me/leads/:id',
  planGate({ require: ['feature.vendor_leads'], skipForRoles: ['SUPER_ADMIN'] }),
  audit('VENDOR_LEAD_RESPOND', 'VendorLead'),
  vendorController.respondToLead
);

// Job board — other employers' open postings. The listing shows jobs +
// reveal/saved state; employer contacts are only embedded once revealed.
// Same gate as the lead inbox: the "Receive Hiring Requirements from
// Companies" plan promise.
router.get(
  '/jobs',
  planGate({ require: ['feature.vendor_leads'], skipForRoles: ['SUPER_ADMIN'] }),
  vendorController.listJobBoard
);

// Reveal a posting employer's contact details: connects with that employer
// (one employer connect, VENDOR_LEAD; free once connected, and then for all
// its postings — 22 Nov 2026) and writes an audit-log entry. Rate-limited to
// blunt scraping bursts on top of the quota ledger.
router.post(
  '/jobs/:jobId/reveal',
  vendorRevealLimiter,
  planGate({ require: ['feature.vendor_leads'], skipForRoles: ['SUPER_ADMIN'] }),
  audit('VENDOR_JOB_CONTACT_REVEAL', 'JobPost', { failuresOnly: true }),
  vendorController.revealJobContact
);

// Employer marketplace (22 Nov 2026): every employer on Hire Adda, open jobs
// or not. Same plan gate as the job board.
router.get(
  '/employers',
  planGate({ require: ['feature.vendor_leads'], skipForRoles: ['SUPER_ADMIN'] }),
  vendorController.listEmployers
);

// Connect with an employer: unlock its contact for one employer connect
// (VENDOR_LEAD), kept for good. Rate-limited like the job board's reveal.
router.post(
  '/employers/:companyId/connect',
  vendorRevealLimiter,
  planGate({ require: ['feature.vendor_leads'], skipForRoles: ['SUPER_ADMIN'] }),
  audit('VENDOR_EMPLOYER_CONNECT', 'CompanyProfile', { failuresOnly: true }),
  vendorController.connectEmployer
);

// Bookmark / un-bookmark a posting to pitch later (free, no contact access).
router.post(
  '/jobs/:jobId/save',
  planGate({ require: ['feature.vendor_leads'], skipForRoles: ['SUPER_ADMIN'] }),
  audit('VENDOR_JOB_SAVE', 'JobPost'),
  vendorController.saveJob
);
router.delete(
  '/jobs/:jobId/save',
  planGate({ require: ['feature.vendor_leads'], skipForRoles: ['SUPER_ADMIN'] }),
  audit('VENDOR_JOB_UNSAVE', 'JobPost'),
  vendorController.unsaveJob
);

export default router;
