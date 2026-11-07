import { Router } from 'express';
import { Role } from '@prisma/client';
import { optionalAuth, protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requireTeamPermission } from '../middleware/team-permission';
import { verifyTurnstile } from '../middleware/turnstile';
import { audit } from '../middleware/audit';
import {
  companyCheckLimiter,
  companyReportLimiter,
  joinRequestLimiter,
} from '../middleware/rate-limit';
import { validate } from '../validators/validate';
import {
  createJoinRequestBodySchema,
  decideJoinRequestBodySchema,
  idParamsSchema,
  identityCheckBodySchema,
  ownerAlertResponseBodySchema,
  reportCompanyBodySchema,
} from '../schemas/company-integrity.schema';
import * as controller from '../controllers/company-identity.controller';

/**
 * /api/v1/company-identity — company integrity for the people involved
 *
 *   POST /check                          is this company already on Hire Adda? (anyone)
 *   POST /reports                        report a company (anyone; Turnstile)
 *   GET  /me                             the employer's identity status
 *   GET  /join-requests/mine             my requests to join a company
 *   POST /join-requests                  ask to join a company's team
 *   POST /join-requests/:id/cancel       withdraw my request
 *   GET  /join-requests/incoming         requests to join my company (owner/admin)
 *   POST /join-requests/:id/decision     approve or decline one
 *   POST /unclaimed-matches/:id/confirm  "this unclaimed page is our company"
 *   GET  /alerts                         "is this you?" alerts for a verified company
 *   POST /alerts/:id/respond             answer one: NOT_US or KNOWN
 */

const router = Router();

router.post(
  '/check',
  optionalAuth,
  companyCheckLimiter,
  validate({ body: identityCheckBodySchema }),
  controller.check
);
router.post(
  '/reports',
  optionalAuth,
  companyReportLimiter,
  verifyTurnstile,
  validate({ body: reportCompanyBodySchema }),
  audit('COMPANY_REPORT_SUBMITTED', 'CompanyIdentityCase'),
  controller.report
);

router.use(protect);
router.use(restrictTo(Role.EMPLOYER));

router.get('/me', controller.me);
router.get('/join-requests/mine', controller.mineJoin);
router.post(
  '/join-requests',
  joinRequestLimiter,
  validate({ body: createJoinRequestBodySchema }),
  audit('COMPANY_JOIN_REQUEST_CREATE', 'CompanyJoinRequest'),
  controller.createJoin
);
router.post(
  '/join-requests/:id/cancel',
  validate({ params: idParamsSchema }),
  audit('COMPANY_JOIN_REQUEST_CANCEL', 'CompanyJoinRequest'),
  controller.cancelJoin
);
router.get(
  '/join-requests/incoming',
  requireTeamPermission('team.invite'),
  controller.incomingJoin
);
router.post(
  '/join-requests/:id/decision',
  requireTeamPermission('team.invite'),
  joinRequestLimiter,
  validate({ params: idParamsSchema, body: decideJoinRequestBodySchema }),
  audit('COMPANY_JOIN_REQUEST_DECIDE', 'CompanyJoinRequest', { failuresOnly: true }),
  controller.decideJoin
);
router.post(
  '/unclaimed-matches/:id/confirm',
  requireTeamPermission('company.edit'),
  validate({ params: idParamsSchema }),
  audit('COMPANY_UNCLAIMED_MATCH_CONFIRM', 'CompanyProfile'),
  controller.confirmMatch
);
router.get('/alerts', requireTeamPermission('company.edit'), controller.alerts);
router.post(
  '/alerts/:id/respond',
  requireTeamPermission('company.edit'),
  validate({ params: idParamsSchema, body: ownerAlertResponseBodySchema }),
  audit('COMPANY_IDENTITY_ALERT_RESPONSE', 'CompanyIdentityCase'),
  controller.respondAlert
);

export default router;
