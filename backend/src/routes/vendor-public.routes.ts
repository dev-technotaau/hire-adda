import { Router } from 'express';
import { Role } from '@prisma/client';
import { protect, optionalAuth } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requireTeamPermission } from '../middleware/team-permission';
import * as vendorController from '../controllers/vendor.controller';
import { audit } from '../middleware/audit';

const router = Router();

// Employer's own sent-requests view (must precede the `/:slug` routes so
// "me" isn't captured as a vendor slug). Any employer can send leads, so
// this is NOT behind the vendor-capability plan gate.
router.get(
  '/me/sent-leads',
  protect,
  restrictTo(Role.EMPLOYER, Role.ADMIN, Role.SUPER_ADMIN),
  requireTeamPermission('vendors.manage'),
  vendorController.listSentLeads
);
// "Did you hire through them?" — the answer for an accepted request (a hire
// is a placement for the vendor; the page then asks for a review).
router.post(
  '/me/sent-leads/:id/outcome',
  protect,
  restrictTo(Role.EMPLOYER, Role.ADMIN, Role.SUPER_ADMIN),
  requireTeamPermission('vendors.manage'),
  audit('VENDOR_HIRE_OUTCOME', 'VendorLead', { failuresOnly: true }),
  vendorController.recordHireOutcome
);

// Public read endpoints — anyone can browse the directory.
router.get('/', optionalAuth, vendorController.listPublic);
router.get('/:slug', optionalAuth, vendorController.getPublicBySlug);
router.get('/:slug/reviews', optionalAuth, vendorController.listReviews);

// Sending a lead requires an authenticated employer.
router.post(
  '/:slug/leads',
  protect,
  restrictTo(Role.EMPLOYER, Role.ADMIN, Role.SUPER_ADMIN),
  requireTeamPermission('vendors.manage'),
  audit('VENDOR_LEAD_SEND', 'VendorProfile'),
  vendorController.sendLead
);

// Auto-routing — preview the top-N matches (read-only, creates no leads).
router.post(
  '/match-preview',
  protect,
  restrictTo(Role.EMPLOYER, Role.ADMIN, Role.SUPER_ADMIN),
  requireTeamPermission('vendors.manage'),
  vendorController.matchPreview
);

// Auto-routing — fan out a single requirement to top-N matching vendors,
// optionally restricting to an explicit `vendorIds` list from the
// preview-then-confirm UI.
router.post(
  '/match-and-send',
  protect,
  restrictTo(Role.EMPLOYER, Role.ADMIN, Role.SUPER_ADMIN),
  requireTeamPermission('vendors.manage'),
  audit('VENDOR_LEADS_MATCH_SEND', 'VendorLead'),
  vendorController.matchAndSend
);

// Posting / updating a review requires an authenticated employer.
router.post(
  '/:slug/reviews',
  protect,
  restrictTo(Role.EMPLOYER, Role.ADMIN, Role.SUPER_ADMIN),
  requireTeamPermission('vendors.manage'),
  audit('VENDOR_REVIEW_UPSERT', 'VendorProfile'),
  vendorController.upsertReview
);

export default router;
