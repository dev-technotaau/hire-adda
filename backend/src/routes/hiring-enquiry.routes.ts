import { Router, type NextFunction, type Request, type Response } from 'express';
import { Role } from '@prisma/client';
import { optionalAuth, protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requireMfaForAdmins } from '../middleware/require-mfa';
import { trackAdminActivity } from '../middleware/admin-activity';
import { requirePermission } from '../middleware/require-permission';
import { validate } from '../validators/validate';
import { audit } from '../middleware/audit';
import { hiringEnquiryLimiter } from '../middleware/rate-limit';
import { verifyTurnstile } from '../middleware/turnstile';
import { multipartJson } from '../middleware/multipart-json';
import {
  createHiringEnquirySchema,
  enquiryIdSchema,
  listHiringEnquiriesSchema,
  enquiryStatusSchema,
  enquiryAssignSchema,
  enquiryFollowUpSchema,
  enquiryNoteSchema,
  enquiryEmailSchema,
  enquiryDetailsSchema,
  enquiryLinkSchema,
} from '../schemas/hiring-enquiry.schema';
import * as controller from '../controllers/hiring-enquiry.controller';

/**
 * /hiring-enquiries: employers asking Hire Adda to help them hire
 * (services/hiring-enquiry.service.ts). The form is public; signed-in
 * employers skip the CAPTCHA and get the enquiry on their account, and
 * signed-in candidates are refused by the service.
 */
const router = Router();
router.use(trackAdminActivity);

const ADMINS = restrictTo(Role.ADMIN, Role.SUPER_ADMIN);
const VIEW = requirePermission('support.enquiries.view');
const MANAGE = requirePermission('support.enquiries.manage');

/** Guests prove they're human; a signed-in account already did. */
const guestCaptcha = (req: Request, res: Response, next: NextFunction) =>
  req.user ? next() : verifyTurnstile(req, res, next);

router.post(
  '/',
  optionalAuth,
  hiringEnquiryLimiter,
  guestCaptcha,
  validate(createHiringEnquirySchema),
  audit('HIRING_ENQUIRY_SUBMIT', 'HiringEnquiry', { anonymous: true }),
  controller.createEnquiry
);

router.get('/mine', protect, restrictTo(Role.EMPLOYER), controller.listMine);

router.get(
  '/',
  protect,
  requireMfaForAdmins,
  ADMINS,
  VIEW,
  validate(listHiringEnquiriesSchema),
  controller.listEnquiries
);
router.get('/stats', protect, requireMfaForAdmins, ADMINS, VIEW, controller.getStats);
router.get('/team', protect, requireMfaForAdmins, ADMINS, VIEW, controller.listTeam);
router.get(
  '/:id',
  protect,
  requireMfaForAdmins,
  ADMINS,
  VIEW,
  validate(enquiryIdSchema),
  controller.getEnquiry
);

router.patch(
  '/:id/status',
  protect,
  requireMfaForAdmins,
  ADMINS,
  MANAGE,
  validate(enquiryStatusSchema),
  audit('HIRING_ENQUIRY_STATUS', 'HiringEnquiry'),
  controller.setStatus
);
router.patch(
  '/:id/assign',
  protect,
  requireMfaForAdmins,
  ADMINS,
  MANAGE,
  validate(enquiryAssignSchema),
  audit('HIRING_ENQUIRY_ASSIGN', 'HiringEnquiry'),
  controller.assign
);
router.patch(
  '/:id/follow-up',
  protect,
  requireMfaForAdmins,
  ADMINS,
  MANAGE,
  validate(enquiryFollowUpSchema),
  audit('HIRING_ENQUIRY_FOLLOW_UP', 'HiringEnquiry'),
  controller.setFollowUp
);
router.post(
  '/:id/notes',
  protect,
  requireMfaForAdmins,
  ADMINS,
  MANAGE,
  validate(enquiryNoteSchema),
  audit('HIRING_ENQUIRY_NOTE', 'HiringEnquiry'),
  controller.addNote
);
// The email is written in the rich text editor, hence the multipart body
router.post(
  '/:id/email',
  protect,
  requireMfaForAdmins,
  ADMINS,
  MANAGE,
  multipartJson,
  validate(enquiryEmailSchema),
  audit('HIRING_ENQUIRY_EMAIL', 'HiringEnquiry'),
  controller.sendEmail
);
router.patch(
  '/:id/details',
  protect,
  requireMfaForAdmins,
  ADMINS,
  MANAGE,
  validate(enquiryDetailsSchema),
  audit('HIRING_ENQUIRY_UPDATE', 'HiringEnquiry'),
  controller.updateDetails
);
router.patch(
  '/:id/link',
  protect,
  requireMfaForAdmins,
  ADMINS,
  MANAGE,
  validate(enquiryLinkSchema),
  audit('HIRING_ENQUIRY_LINK', 'HiringEnquiry'),
  controller.linkAccount
);

export default router;
