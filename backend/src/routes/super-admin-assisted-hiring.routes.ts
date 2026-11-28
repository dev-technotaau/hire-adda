import { Router } from 'express';
import { Role } from '@prisma/client';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requirePermission } from '../middleware/require-permission';
import { trackAdminActivity } from '../middleware/admin-activity';
import { multipartJson } from '../middleware/multipart-json';
import { assistedHiringActionLimiter, assistedHiringCvLimiter } from '../middleware/rate-limit';
import { assistedHiringCvUpload } from '../middleware/assisted-hiring-upload';
import { validate } from '../validators/validate';
import {
  assignBodySchema,
  callOutcomeBodySchema,
  cancelBodySchema,
  completeBodySchema,
  createRequestBodySchema,
  deliverBodySchema,
  extendBodySchema,
  jobPostBodySchema,
  messageBodySchema,
  newRoleBodySchema,
  noteBodySchema,
  profileBodySchema,
  queueQuerySchema,
  reorderBodySchema,
  requestIdParamsSchema,
  requirementBodySchema,
  roleParamsSchema,
  scheduleCallBodySchema,
  searchQuerySchema,
  settingsBodySchema,
  staffProfileParamsSchema,
  staffRoleBodySchema,
} from '../schemas/assisted-hiring.schema';
import * as ctrl from '../controllers/super-admin-assisted-hiring.controller';
import { audit } from '../middleware/audit';

/**
 * /api/v1/super-admin/assisted-hiring: the queue and the workspace
 * (services/assisted-hiring-staff.service.ts)
 *
 *   GET    /                          view          the queue (views, search, sort)
 *   GET    /stats                     view          numbers for the header
 *   GET    /specialists               view          who a request can be assigned to
 *   GET    /settings                  view          SLA and automation settings
 *   PUT    /settings                  settings
 *   POST   /                          create        open a request for a company
 *   GET    /companies                 create        the companies to open one for
 *   GET    /library                  profiles.add + resume_watermark.off_platform.view
 *   PATCH  /profiles/:profileId       profiles.edit edit before delivery
 *   POST   /profiles/:profileId/cv    profiles.edit upload the CV (PDF/Word)
 *   GET    /profiles/:profileId/cv    view
 *   DELETE /profiles/:profileId       profiles.remove (before delivery)
 *   GET    /:id                       view          one request in full
 *   PATCH  /:id/claim                 claim
 *   PATCH  /:id/assign                assign        give it to a specialist
 *   PATCH  /:id/requirement           edit          the brief (a one-role request)
 *   POST   /:id/roles                 edit          add a role (27 Nov 2026)
 *   PATCH  /:id/roles/:roleId         edit          a role: its brief and what was sold
 *   DELETE /:id/roles/:roleId         edit          a role holding no candidates
 *   PATCH  /:id/schedule-call         workflow.schedule_call
 *   POST   /:id/call-outcome          workflow.schedule_call
 *   PATCH  /:id/start                 workflow.start
 *   GET    /:id/candidates            profiles.add  Hire Adda candidates for it
 *   POST   /:id/profiles              profiles.add
 *   PATCH  /:id/profiles/order        profiles.edit
 *   POST   /:id/deliver/preview       workflow.deliver
 *   POST   /:id/deliver               workflow.deliver
 *   PATCH  /:id/complete              workflow.complete
 *   PATCH  /:id/cancel                workflow.cancel (a reason)
 *   PATCH  /:id/extend                workflow.extend
 *   POST   /:id/notes                 notes         internal
 *   POST   /:id/messages              messages      to the employer
 *   GET    /:id/jobs                  job_post      the company's jobs (to link one)
 *   PATCH  /:id/job-post              job_post      link or unlink (for a role, or the request)
 *
 * Each change is audited by the service (ASSISTED_HIRING_*, with the IP
 * and browser) and lands in the request's history. Literal segments come
 * before `/:id`.
 */

const router = Router();

router.use(protect);
router.use(restrictTo(Role.ADMIN, Role.SUPER_ADMIN));
router.use(trackAdminActivity);

const P = (...keys: string[]) => requirePermission(...keys);
const limit = assistedHiringActionLimiter;
const id = validate({ params: requestIdParamsSchema });
const profile = validate({ params: staffProfileParamsSchema });

router.get('/', P('assisted_hiring.view'), validate({ query: queueQuerySchema }), ctrl.list);
router.get('/stats', P('assisted_hiring.view'), ctrl.stats);
router.get('/specialists', P('assisted_hiring.view'), ctrl.specialists);
router.get('/settings', P('assisted_hiring.view'), ctrl.getSettings);
router.put(
  '/settings',
  P('assisted_hiring.settings'),
  validate({ body: settingsBodySchema }),
  audit('ASSISTED_HIRING_SETTINGS_UPDATED', 'SystemConfig', { failuresOnly: true }),
  ctrl.saveSettings
);
router.post(
  '/',
  P('assisted_hiring.create'),
  limit,
  multipartJson,
  validate({ body: createRequestBodySchema }),
  audit('ASSISTED_HIRING_CREATED', 'AssistedHiringRequest', { failuresOnly: true }),
  ctrl.create
);
router.get(
  '/companies',
  P('assisted_hiring.create'),
  validate({ query: searchQuerySchema }),
  ctrl.companies
);
router.get(
  '/library',
  P('assisted_hiring.profiles.add', 'resume_watermark.off_platform.view'),
  validate({ query: searchQuerySchema }),
  ctrl.libraryCandidates
);

router.patch(
  '/profiles/:profileId',
  P('assisted_hiring.profiles.edit'),
  limit,
  multipartJson,
  validate({ params: staffProfileParamsSchema, body: profileBodySchema }),
  audit('ASSISTED_HIRING_PROFILE_UPDATED', 'AssistedHiringProfile', { failuresOnly: true }),
  ctrl.updateProfile
);
router.post(
  '/profiles/:profileId/cv',
  P('assisted_hiring.profiles.edit'),
  limit,
  assistedHiringCvUpload,
  profile,
  audit('ASSISTED_HIRING_CV_UPLOADED', 'AssistedHiringProfile', { failuresOnly: true }),
  ctrl.uploadCv
);
router.get(
  '/profiles/:profileId/cv',
  P('assisted_hiring.view'),
  assistedHiringCvLimiter,
  profile,
  ctrl.downloadCv
);
router.delete(
  '/profiles/:profileId',
  P('assisted_hiring.profiles.remove'),
  limit,
  profile,
  audit('ASSISTED_HIRING_PROFILE_REMOVED', 'AssistedHiringProfile', { failuresOnly: true }),
  ctrl.removeProfile
);

router.get('/:id', P('assisted_hiring.view'), id, ctrl.detail);
router.patch(
  '/:id/claim',
  P('assisted_hiring.claim'),
  limit,
  id,
  audit('ASSISTED_HIRING_CLAIMED', 'AssistedHiringRequest', { failuresOnly: true }),
  ctrl.claim
);
router.patch(
  '/:id/assign',
  P('assisted_hiring.assign'),
  limit,
  multipartJson,
  validate({ params: requestIdParamsSchema, body: assignBodySchema }),
  audit('ASSISTED_HIRING_ASSIGNED', 'AssistedHiringRequest', { failuresOnly: true }),
  ctrl.assign
);
router.patch(
  '/:id/requirement',
  P('assisted_hiring.edit'),
  limit,
  multipartJson,
  validate({ params: requestIdParamsSchema, body: requirementBodySchema }),
  audit('ASSISTED_HIRING_BRIEF_UPDATED', 'AssistedHiringRequest', { failuresOnly: true }),
  ctrl.updateBrief
);
router.post(
  '/:id/roles',
  P('assisted_hiring.edit'),
  limit,
  multipartJson,
  validate({ params: requestIdParamsSchema, body: newRoleBodySchema }),
  audit('ASSISTED_HIRING_ROLE_ADDED', 'AssistedHiringRequest', { failuresOnly: true }),
  ctrl.addRole
);
router.patch(
  '/:id/roles/:roleId',
  P('assisted_hiring.edit'),
  limit,
  multipartJson,
  validate({ params: roleParamsSchema, body: staffRoleBodySchema }),
  audit('ASSISTED_HIRING_ROLE_UPDATED', 'AssistedHiringRequest', { failuresOnly: true }),
  ctrl.updateRole
);
router.delete(
  '/:id/roles/:roleId',
  P('assisted_hiring.edit'),
  limit,
  validate({ params: roleParamsSchema }),
  audit('ASSISTED_HIRING_ROLE_REMOVED', 'AssistedHiringRequest', { failuresOnly: true }),
  ctrl.removeRole
);
router.patch(
  '/:id/schedule-call',
  P('assisted_hiring.workflow.schedule_call'),
  limit,
  multipartJson,
  validate({ params: requestIdParamsSchema, body: scheduleCallBodySchema }),
  audit('ASSISTED_HIRING_CALL_SCHEDULED', 'AssistedHiringRequest', { failuresOnly: true }),
  ctrl.scheduleCall
);
router.post(
  '/:id/call-outcome',
  P('assisted_hiring.workflow.schedule_call'),
  limit,
  multipartJson,
  validate({ params: requestIdParamsSchema, body: callOutcomeBodySchema }),
  audit('ASSISTED_HIRING_CALL_HELD', 'AssistedHiringRequest', { failuresOnly: true }),
  ctrl.callOutcome
);
router.patch(
  '/:id/start',
  P('assisted_hiring.workflow.start'),
  limit,
  id,
  audit('ASSISTED_HIRING_SOURCING_STARTED', 'AssistedHiringRequest', { failuresOnly: true }),
  ctrl.startSourcing
);
router.get(
  '/:id/candidates',
  P('assisted_hiring.profiles.add'),
  validate({ params: requestIdParamsSchema, query: searchQuerySchema }),
  ctrl.candidates
);
router.post(
  '/:id/profiles',
  P('assisted_hiring.profiles.add'),
  limit,
  multipartJson,
  validate({ params: requestIdParamsSchema, body: profileBodySchema }),
  audit('ASSISTED_HIRING_PROFILE_ADDED', 'AssistedHiringRequest', { failuresOnly: true }),
  ctrl.addProfile
);
router.patch(
  '/:id/profiles/order',
  P('assisted_hiring.profiles.edit'),
  limit,
  validate({ params: requestIdParamsSchema, body: reorderBodySchema }),
  audit('ASSISTED_HIRING_PROFILES_REORDERED', 'AssistedHiringRequest', { failuresOnly: true }),
  ctrl.reorderProfiles
);
router.post(
  '/:id/deliver/preview',
  P('assisted_hiring.workflow.deliver'),
  multipartJson,
  validate({ params: requestIdParamsSchema, body: deliverBodySchema }),
  ctrl.previewDelivery
);
router.post(
  '/:id/deliver',
  P('assisted_hiring.workflow.deliver'),
  limit,
  multipartJson,
  validate({ params: requestIdParamsSchema, body: deliverBodySchema }),
  audit('ASSISTED_HIRING_DELIVERED', 'AssistedHiringRequest', { failuresOnly: true }),
  ctrl.deliver
);
router.patch(
  '/:id/complete',
  P('assisted_hiring.workflow.complete'),
  limit,
  multipartJson,
  validate({ params: requestIdParamsSchema, body: completeBodySchema.optional() }),
  audit('ASSISTED_HIRING_COMPLETED', 'AssistedHiringRequest', { failuresOnly: true }),
  ctrl.complete
);
router.patch(
  '/:id/cancel',
  P('assisted_hiring.workflow.cancel'),
  limit,
  multipartJson,
  validate({ params: requestIdParamsSchema, body: cancelBodySchema }),
  audit('ASSISTED_HIRING_CANCELLED', 'AssistedHiringRequest', { failuresOnly: true }),
  ctrl.cancel
);
router.patch(
  '/:id/extend',
  P('assisted_hiring.workflow.extend'),
  limit,
  multipartJson,
  validate({ params: requestIdParamsSchema, body: extendBodySchema }),
  audit('ASSISTED_HIRING_EXTENDED', 'AssistedHiringRequest', { failuresOnly: true }),
  ctrl.extend
);
router.post(
  '/:id/notes',
  P('assisted_hiring.notes'),
  limit,
  multipartJson,
  validate({ params: requestIdParamsSchema, body: noteBodySchema }),
  audit('ASSISTED_HIRING_NOTE', 'AssistedHiringRequest', { failuresOnly: true }),
  ctrl.addNote
);
router.post(
  '/:id/messages',
  P('assisted_hiring.messages'),
  limit,
  multipartJson,
  validate({ params: requestIdParamsSchema, body: messageBodySchema }),
  audit('ASSISTED_HIRING_MESSAGE', 'AssistedHiringRequest', { failuresOnly: true }),
  ctrl.postMessage
);
router.get('/:id/jobs', P('assisted_hiring.job_post'), id, ctrl.companyJobs);
router.patch(
  '/:id/job-post',
  P('assisted_hiring.job_post'),
  limit,
  validate({ params: requestIdParamsSchema, body: jobPostBodySchema }),
  audit('ASSISTED_HIRING_JOB_LINKED', 'AssistedHiringRequest', { failuresOnly: true }),
  ctrl.linkJobPost
);

export default router;
