import { Router } from 'express';
import { Role } from '@prisma/client';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requireTeamPermission } from '../middleware/team-permission';
import { multipartJson } from '../middleware/multipart-json';
import {
  assistedHiringActionLimiter,
  assistedHiringCvLimiter,
  assistedHiringZipLimiter,
} from '../middleware/rate-limit';
import { validate } from '../validators/validate';
import {
  callPreferencesBodySchema,
  closeBodySchema,
  exportQuerySchema,
  feedbackBodySchema,
  messageBodySchema,
  moreBodySchema,
  profileParamsSchema,
  rateBodySchema,
  requestIdParamsSchema,
  requirementBodySchema,
  roleBriefBodySchema,
  roleParamsSchema,
} from '../schemas/assisted-hiring.schema';
import * as ctrl from '../controllers/assisted-hiring.controller';
import { audit } from '../middleware/audit';

/**
 * /api/v1/assisted-hiring: the company's Assisted Hiring requests
 * (services/assisted-hiring.service.ts). Employers only; a team member
 * needs hiring services (`services.manage`).
 *
 *   GET   /                                  the company's requests
 *   GET   /summary                           any request, and the one in progress
 *   GET   /me                                older clients: the latest request
 *   GET   /:id                               one request (delivered profiles, history)
 *   PATCH /:id/requirement                   the brief (a one-role request; until delivery)
 *   PATCH /:id/roles/:roleId/brief           one role's brief (until its candidates are delivered)
 *   PUT   /:id/call-preferences              up to three suggested call times
 *   POST  /:id/messages                      a message to the team
 *   PATCH /:id/profiles/:profileId/feedback  Interested / Not a fit / Hired
 *   POST  /:id/more                          ask once per role for more profiles
 *   POST  /:id/close                         close once anything is delivered (rating optional)
 *   POST  /:id/rating                        rate a closed request
 *   GET   /:id/profiles/:profileId/cv        a delivered CV (stamped)
 *   GET   /:id/export/candidates.csv         the delivered candidates (?roleId= one role's)
 *   GET   /:id/export/cvs.zip                their CVs, stamped (?roleId= one role's)
 *   GET   /:id/calendar.ics                  the booked call
 *
 * Text bodies are multipart `payload` fields (middleware/multipart-json);
 * the schemas clean every text field.
 */

const router = Router();

router.use(protect);
router.use(restrictTo(Role.EMPLOYER));
// The company's request: team members need hiring services
router.use(requireTeamPermission('services.manage'));

const params = validate({ params: requestIdParamsSchema });

router.get('/', ctrl.list);
router.get('/summary', ctrl.summary);
router.get('/me', ctrl.getMine);
router.get('/:id', params, ctrl.getOne);
router.patch(
  '/:id/requirement',
  assistedHiringActionLimiter,
  multipartJson,
  validate({ params: requestIdParamsSchema, body: requirementBodySchema }),
  audit('ASSISTED_HIRING_EMPLOYER_BRIEF_UPDATE', 'AssistedHiringRequest'),
  ctrl.updateRequirement
);
// One role's brief (27 Nov 2026: a request hires for one or more roles)
router.patch(
  '/:id/roles/:roleId/brief',
  assistedHiringActionLimiter,
  multipartJson,
  validate({ params: roleParamsSchema, body: roleBriefBodySchema }),
  audit('ASSISTED_HIRING_EMPLOYER_ROLE_BRIEF_UPDATE', 'AssistedHiringRequest'),
  ctrl.updateRoleBrief
);
router.put(
  '/:id/call-preferences',
  assistedHiringActionLimiter,
  multipartJson,
  validate({ params: requestIdParamsSchema, body: callPreferencesBodySchema }),
  audit('ASSISTED_HIRING_CALL_PREFERENCES_SET', 'AssistedHiringRequest'),
  ctrl.setCallPreferences
);
router.post(
  '/:id/messages',
  assistedHiringActionLimiter,
  multipartJson,
  validate({ params: requestIdParamsSchema, body: messageBodySchema }),
  audit('ASSISTED_HIRING_EMPLOYER_MESSAGE', 'AssistedHiringRequest'),
  ctrl.postMessage
);
router.patch(
  '/:id/profiles/:profileId/feedback',
  assistedHiringActionLimiter,
  multipartJson,
  validate({ params: profileParamsSchema, body: feedbackBodySchema }),
  audit('ASSISTED_HIRING_PROFILE_FEEDBACK', 'AssistedHiringRequest', { idParam: 'id' }),
  ctrl.setFeedback
);
router.post(
  '/:id/more',
  assistedHiringActionLimiter,
  multipartJson,
  validate({ params: requestIdParamsSchema, body: moreBodySchema }),
  audit('ASSISTED_HIRING_MORE_PROFILES_REQUEST', 'AssistedHiringRequest'),
  ctrl.requestMore
);
router.post(
  '/:id/close',
  assistedHiringActionLimiter,
  multipartJson,
  validate({ params: requestIdParamsSchema, body: closeBodySchema }),
  audit('ASSISTED_HIRING_CLOSE', 'AssistedHiringRequest'),
  ctrl.close
);
router.post(
  '/:id/rating',
  assistedHiringActionLimiter,
  multipartJson,
  validate({ params: requestIdParamsSchema, body: rateBodySchema }),
  audit('ASSISTED_HIRING_RATE', 'AssistedHiringRequest'),
  ctrl.rate
);
router.get(
  '/:id/profiles/:profileId/cv',
  assistedHiringCvLimiter,
  validate({ params: profileParamsSchema }),
  ctrl.downloadCv
);
// The delivered candidates to take away (27 Nov 2026): a CSV, and their CVs
router.get(
  '/:id/export/candidates.csv',
  assistedHiringCvLimiter,
  validate({ params: requestIdParamsSchema, query: exportQuerySchema }),
  ctrl.exportCandidates
);
router.get(
  '/:id/export/cvs.zip',
  assistedHiringCvLimiter,
  assistedHiringZipLimiter,
  validate({ params: requestIdParamsSchema, query: exportQuerySchema }),
  ctrl.exportCvs
);
router.get('/:id/calendar.ics', params, ctrl.calendar);

export default router;
