import { Router } from 'express';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requireMfaForAdmins } from '../middleware/require-mfa';
import { trackAdminActivity } from '../middleware/admin-activity';
import { requireAnyPermission, requirePermission } from '../middleware/require-permission';
import { validate } from '../validators/validate';
import {
  createTicketSchema,
  createGuestTicketSchema,
  createStaffTicketSchema,
  addMessageSchema,
  updateStatusSchema,
  assignTicketSchema,
  triageTicketSchema,
  mergeTicketSchema,
  spamTicketSchema,
  bulkTicketSchema,
  submitSatisfactionSchema,
  ticketQuerySchema,
  ticketIdSchema,
  attachmentParamsSchema,
  publicTicketSchema,
  publicMessageSchema,
  publicSatisfactionSchema,
  publicAttachmentSchema,
  createMacroSchema,
  updateMacroSchema,
  macroIdSchema,
  createRuleSchema,
  updateRuleSchema,
  ruleIdSchema,
  updateSupportSettingsSchema,
} from '../schemas/ticket.schema';
import * as ticketController from '../controllers/ticket.controller';
import * as supportAdmin from '../controllers/support-admin.controller';
import { Role } from '@prisma/client';
import {
  supportGuestTicketLimiter,
  supportWriteLimiter,
  supportPublicLinkLimiter,
  supportInsightLimiter,
} from '../middleware/rate-limit';
import { audit } from '../middleware/audit';
import { verifyTurnstile } from '../middleware/turnstile';
import { supportUpload, guestSupportUpload } from '../middleware/support-upload';
import { multipartJson } from '../middleware/multipart-json';

const router = Router();

// Records admin mutations for the control centre's activity feed. The
// middleware resolves the caller's role at RESPONSE time, so it is safe
// here even though this router applies `protect` per-route.
router.use(trackAdminActivity);

// Every signed-in route below also requires MFA when the caller is an admin
// (`requireMfaForAdmins`); customers are unaffected.
//
// Ticket and reply forms are multipart (files ride along); the upload
// middleware runs before validation so the fields exist, and before the
// CAPTCHA check so its token can be read from the form.

const ADMINS = restrictTo(Role.ADMIN, Role.SUPER_ADMIN);
const QUEUE = requireAnyPermission('support.tickets.view_all', 'support.tickets.view');

// ── Public (guest) ──
router.post(
  '/guest',
  supportGuestTicketLimiter,
  guestSupportUpload,
  verifyTurnstile,
  validate(createGuestTicketSchema),
  audit('TICKET_CREATE', 'SupportTicket', { anonymous: true }),
  ticketController.createGuestTicket
);

// The emailed link: /support/ticket/:ticketNumber?t=<token> (no account)
router.get(
  '/public/:ticketNumber',
  supportPublicLinkLimiter,
  validate(publicTicketSchema),
  ticketController.getPublicTicket
);
router.post(
  '/public/:ticketNumber/messages',
  supportPublicLinkLimiter,
  guestSupportUpload,
  validate(publicMessageSchema),
  audit('TICKET_MESSAGE_ADD', 'SupportTicket', { anonymous: true }),
  ticketController.addPublicMessage
);
router.post(
  '/public/:ticketNumber/reopen',
  supportPublicLinkLimiter,
  validate(publicTicketSchema),
  audit('TICKET_REOPEN', 'SupportTicket', { anonymous: true }),
  ticketController.reopenPublicTicket
);
router.post(
  '/public/:ticketNumber/satisfaction',
  supportPublicLinkLimiter,
  validate(publicSatisfactionSchema),
  audit('TICKET_SATISFACTION', 'SupportTicket', { anonymous: true }),
  ticketController.ratePublicTicket
);
router.get(
  '/public/:ticketNumber/attachments/:attachmentId',
  supportPublicLinkLimiter,
  validate(publicAttachmentSchema),
  ticketController.getPublicAttachment
);

// ── Stats & Analytics (must be before /:id to avoid param collision) ──
router.get(
  '/stats',
  protect,
  requireMfaForAdmins,
  ADMINS,
  requirePermission('support.analytics'),
  ticketController.getTicketStats
);

// Was `restrictTo(Role.SUPER_ADMIN)` stacked ON TOP of the permission check,
// which made `support.analytics` dead code for admins — restrictTo rejected
// them first, so granting the permission did nothing. Matches `/stats` above.
router.get(
  '/analytics',
  protect,
  requireMfaForAdmins,
  ADMINS,
  requirePermission('support.analytics'),
  ticketController.getTicketAnalytics
);

// ── Help desk configuration (before /:id) ──
// Agents read the live canned replies to use them; managers edit them.
router.get(
  '/macros',
  protect,
  requireMfaForAdmins,
  ADMINS,
  requireAnyPermission('support.macros.view', 'support.tickets.reply'),
  supportAdmin.listMacros
);
router.post(
  '/macros',
  protect,
  requireMfaForAdmins,
  ADMINS,
  requirePermission('support.macros.manage'),
  multipartJson,
  validate(createMacroSchema),
  audit('SUPPORT_MACRO_CREATE', 'TicketMacro'),
  supportAdmin.createMacro
);
router.patch(
  '/macros/:id',
  protect,
  requireMfaForAdmins,
  ADMINS,
  requirePermission('support.macros.manage'),
  multipartJson,
  validate(updateMacroSchema),
  audit('SUPPORT_MACRO_UPDATE', 'TicketMacro'),
  supportAdmin.updateMacro
);
router.delete(
  '/macros/:id',
  protect,
  requireMfaForAdmins,
  ADMINS,
  requirePermission('support.macros.manage'),
  validate(macroIdSchema),
  audit('SUPPORT_MACRO_DELETE', 'TicketMacro'),
  supportAdmin.deleteMacro
);

router.get(
  '/automation-rules',
  protect,
  requireMfaForAdmins,
  ADMINS,
  requirePermission('support.automation.view'),
  supportAdmin.listRules
);
router.post(
  '/automation-rules',
  protect,
  requireMfaForAdmins,
  ADMINS,
  requirePermission('support.automation.manage'),
  multipartJson,
  validate(createRuleSchema),
  audit('SUPPORT_RULE_CREATE', 'TicketAutomationRule'),
  supportAdmin.createRule
);
router.patch(
  '/automation-rules/:id',
  protect,
  requireMfaForAdmins,
  ADMINS,
  requirePermission('support.automation.manage'),
  multipartJson,
  validate(updateRuleSchema),
  audit('SUPPORT_RULE_UPDATE', 'TicketAutomationRule'),
  supportAdmin.updateRule
);
router.delete(
  '/automation-rules/:id',
  protect,
  requireMfaForAdmins,
  ADMINS,
  requirePermission('support.automation.manage'),
  validate(ruleIdSchema),
  audit('SUPPORT_RULE_DELETE', 'TicketAutomationRule'),
  supportAdmin.deleteRule
);

router.get(
  '/settings',
  protect,
  requireMfaForAdmins,
  ADMINS,
  requirePermission('support.settings.view'),
  supportAdmin.getSettings
);
router.patch(
  '/settings',
  protect,
  requireMfaForAdmins,
  ADMINS,
  requirePermission('support.settings.edit'),
  validate(updateSupportSettingsSchema),
  audit('SUPPORT_SETTINGS_UPDATE', 'SystemConfig'),
  supportAdmin.updateSettings
);

// Bulk actions: the controller checks the permission each kind needs
router.post(
  '/bulk',
  protect,
  requireMfaForAdmins,
  ADMINS,
  QUEUE,
  validate(bulkTicketSchema),
  audit('TICKET_BULK_UPDATE', 'SupportTicket'),
  ticketController.bulkUpdate
);

// An agent opens a ticket for someone (phone call, message elsewhere)
router.post(
  '/staff',
  protect,
  requireMfaForAdmins,
  ADMINS,
  requirePermission('support.tickets.create'),
  supportUpload,
  validate(createStaffTicketSchema),
  audit('TICKET_CREATE_FOR_REQUESTER', 'SupportTicket'),
  ticketController.createStaffTicket
);

// ── Authenticated user routes ──
router.post(
  '/',
  protect,
  requireMfaForAdmins,
  supportWriteLimiter,
  supportUpload,
  validate(createTicketSchema),
  audit('TICKET_CREATE', 'SupportTicket'),
  ticketController.createTicket
);

router.get('/my-tickets', protect, requireMfaForAdmins, ticketController.listMyTickets);

router.get(
  '/by-number/:ticketNumber',
  protect,
  requireMfaForAdmins,
  ticketController.getTicketByNumber
);

// ── Admin: list all tickets ──
// `support.tickets.view` (own assignments) OR `view_all` (whole queue) both
// open the queue endpoint; `listAllTickets` then forces the self-scope when
// the caller lacks `view_all`. Gating on `view_all` alone made the narrower
// `.view` grant unusable — its registry description promises "tickets
// assigned to you", which had no endpoint to deliver it.
router.get(
  '/all',
  protect,
  requireMfaForAdmins,
  ADMINS,
  QUEUE,
  validate(ticketQuerySchema),
  ticketController.listAllTickets
);

// Assignee picker source. MUST be declared before `/:id`, or Express matches
// "agents" as a ticket id.
router.get(
  '/agents',
  protect,
  requireMfaForAdmins,
  ADMINS,
  requireAnyPermission('support.tickets.assign', 'support.tickets.view_all'),
  ticketController.listAssignableAgents
);

// ── Ticket detail & actions (param routes last) ──
router.get('/:id', protect, requireMfaForAdmins, ticketController.getTicket);

router.post(
  '/:id/messages',
  protect,
  requireMfaForAdmins,
  supportWriteLimiter,
  supportUpload,
  validate(addMessageSchema),
  audit('TICKET_MESSAGE_ADD', 'SupportTicket'),
  ticketController.addMessage
);

router.get(
  '/:id/attachments/:attachmentId',
  protect,
  requireMfaForAdmins,
  validate(attachmentParamsSchema),
  ticketController.getAttachment
);

router.get(
  '/:id/insights',
  protect,
  requireMfaForAdmins,
  ADMINS,
  QUEUE,
  supportInsightLimiter,
  validate(ticketIdSchema),
  ticketController.getInsights
);

router.get(
  '/:id/reply-assist',
  protect,
  requireMfaForAdmins,
  ADMINS,
  requirePermission('support.tickets.reply'),
  validate(ticketIdSchema),
  ticketController.getReplyAssist
);

router.patch(
  '/:id/assign',
  protect,
  requireMfaForAdmins,
  ADMINS,
  requirePermission('support.tickets.assign'),
  validate(assignTicketSchema),
  audit('TICKET_ASSIGN', 'SupportTicket'),
  ticketController.assignTicket
);

router.patch(
  '/:id/status',
  protect,
  requireMfaForAdmins,
  ADMINS,
  requirePermission('support.tickets.status'),
  validate(updateStatusSchema),
  audit('TICKET_STATUS_CHANGE', 'SupportTicket'),
  ticketController.updateStatus
);

router.patch(
  '/:id/triage',
  protect,
  requireMfaForAdmins,
  ADMINS,
  requirePermission('support.tickets.triage'),
  validate(triageTicketSchema),
  audit('TICKET_TRIAGE', 'SupportTicket'),
  ticketController.triageTicket
);

router.post(
  '/:id/merge',
  protect,
  requireMfaForAdmins,
  ADMINS,
  requirePermission('support.tickets.merge'),
  validate(mergeTicketSchema),
  audit('TICKET_MERGE', 'SupportTicket'),
  ticketController.mergeTicket
);

router.post(
  '/:id/spam',
  protect,
  requireMfaForAdmins,
  ADMINS,
  requirePermission('support.tickets.spam'),
  validate(spamTicketSchema),
  audit('TICKET_SPAM', 'SupportTicket'),
  ticketController.setSpam
);

router.post(
  '/:id/convert-enquiry',
  protect,
  requireMfaForAdmins,
  ADMINS,
  QUEUE,
  requirePermission('support.enquiries.manage'),
  validate(ticketIdSchema),
  audit('TICKET_CONVERT_ENQUIRY', 'SupportTicket'),
  ticketController.convertToEnquiry
);

router.post(
  '/:id/close',
  protect,
  requireMfaForAdmins,
  audit('TICKET_CLOSE', 'SupportTicket'),
  ticketController.closeTicket
);

router.post(
  '/:id/reopen',
  protect,
  requireMfaForAdmins,
  audit('TICKET_REOPEN', 'SupportTicket'),
  ticketController.reopenTicket
);

router.post(
  '/:id/satisfaction',
  protect,
  requireMfaForAdmins,
  validate(submitSatisfactionSchema),
  audit('TICKET_SATISFACTION', 'SupportTicket'),
  ticketController.submitSatisfaction
);

export default router;
