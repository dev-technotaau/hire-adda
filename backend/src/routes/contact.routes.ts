import { Router } from 'express';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requireMfaEnabled } from '../middleware/require-mfa';
import { trackAdminActivity } from '../middleware/admin-activity';
import { requirePermission } from '../middleware/require-permission';
import { validate } from '../validators/validate';
import { submitContactSchema } from '../schemas/contact.schema';
import * as contactController from '../controllers/contact.controller';
import { Role } from '@prisma/client';
import { supportGuestTicketLimiter } from '../middleware/rate-limit';
import { verifyTurnstile } from '../middleware/turnstile';
import { audit } from '../middleware/audit';

const router = Router();

// Records admin mutations for the control centre's activity feed. The
// middleware resolves the caller's role at RESPONSE time, so it is safe
// here even though this router applies `protect` per-route.
router.use(trackAdminActivity);

// Public: Submit a contact form message. Each one opens a guest ticket (with a
// confirmation email to the address given), so it has the guest ticket form's
// protection: the same per-connection limit (one shared counter), Turnstile
// (fail-closed in production) and the `website` honeypot.
router.post(
  '/',
  supportGuestTicketLimiter,
  verifyTurnstile,
  validate(submitContactSchema),
  audit('CONTACT_MESSAGE_SUBMIT', 'ContactMessage', { anonymous: true }),
  contactController.submitContactMessage
);

// Admin: List all contact messages
router.get(
  '/',
  protect,
  restrictTo(Role.ADMIN, Role.SUPER_ADMIN),
  requireMfaEnabled,
  requirePermission('support.contact.view'),
  contactController.listContactMessages
);

// Admin: Mark message as read
router.patch(
  '/:id/read',
  protect,
  restrictTo(Role.ADMIN, Role.SUPER_ADMIN),
  requireMfaEnabled,
  requirePermission('support.contact.view'),
  contactController.markContactMessageRead
);

// Admin: Delete message
router.delete(
  '/:id',
  protect,
  restrictTo(Role.ADMIN, Role.SUPER_ADMIN),
  requireMfaEnabled,
  requirePermission('support.contact.delete'),
  audit('CONTACT_MESSAGE_DELETE', 'ContactMessage'),
  contactController.deleteContactMessage
);

export default router;
