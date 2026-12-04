import { Router } from 'express';
import multer from 'multer';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requireMfaEnabled } from '../middleware/require-mfa';
import {
  denyAdminRoleBody,
  denyAdminTargets,
  requireAnyPermission,
  requirePermission,
  requireSubjectPermission,
  superAdminOnly,
} from '../middleware/require-permission';
import { trackAdminActivity } from '../middleware/admin-activity';
import { validate } from '../validators/validate';
import { audit } from '../middleware/audit';
import { Role } from '@prisma/client';
import * as superAdminController from '../controllers/super-admin.controller';
import * as adminController from '../controllers/admin.controller';
import * as superAdminJobsController from '../controllers/super-admin-jobs.controller';
import * as superAdminInsightsController from '../controllers/super-admin-insights.controller';
import * as profileEditorController from '../controllers/super-admin-profile-editor.controller';
import * as anonymousProfileController from '../controllers/anonymous-profile.controller';
import { z } from 'zod';
// The schemas of the person's own profile pages (PUT /candidates/me, PUT /employers/me)
import { updateCandidateProfileSchema as candidateOwnProfileSchema } from '../schemas/candidate.schema';
import {
  addOfficePhotoSchema,
  officePhotoParamsSchema,
  reorderOfficePhotosSchema,
  updateCompanyProfileSchema as companyOwnProfileSchema,
  updateOfficePhotoSchema,
} from '../schemas/employer.schema';
import { officePhotoUpload } from '../middleware/office-photo-upload';
import { cache } from '../middleware/cache';
import { superAdminCreateJobSchema, superAdminUpdateJobSchema } from '../schemas/job.schema';
import { JOB_RICH_TEXT, richText } from '../middleware/rich-text';
import {
  createAdminSchema,
  updateConfigSchema,
  createUserSchema,
  updateUserProfileSchema,
  adminResetPasswordSchema,
  adminEmailInitiateSchema,
  adminEmailConfirmSchema,
  adminMobileInitiateSchema,
  adminMobileConfirmSchema,
  adminWhatsappVerifySchema,
  adminWhatsappChangeSchema,
  adminWhatsappConfirmSchema,
  adminPasswordInitiateSchema,
  adminPasswordConfirmSchema,
  updateCandidateProfileSchema,
  updateCompanyProfileSchema,
  bulkExportUsersSchema,
  bulkNotifyUsersSchema,
  bulkSuspendUsersSchema,
  bulkActivateUsersSchema,
  bulkUserIdsSchema,
  bulkDeleteUsersSchema,
} from '../schemas/super-admin.schema';

const router = Router();
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_IMAGE_TYPES.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Invalid file type. Allowed: ${ALLOWED_IMAGE_TYPES.join(', ')}`));
    }
  },
});

/**
 * ── Role gate widened, permission gate added ───────────────────────────
 *
 * This router used to be `restrictTo(SUPER_ADMIN)` wholesale. It now admits
 * ADMIN too, with every individual route carrying the permission it needs.
 *
 * That is the deliberate shape of this feature: rather than duplicating
 * ~95 super-admin pages under `/admin`, the SAME surface becomes reachable
 * the moment a super-admin grants the matching permission. One codebase,
 * one set of handlers, no drift between an "admin copy" and a "super-admin
 * copy" of the same screen.
 *
 * Routes that must never be delegated keep `superAdminOnly`, and every
 * route whose `:id` is a User carries `denyAdminTargets` so a granted admin
 * cannot turn a user-management power against a colleague's account.
 */
// A candidate's resume, as their own upload takes it (routes/candidate.routes.ts)
const ALLOWED_RESUME_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];
const resumeUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_RESUME_TYPES.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Invalid file type. Allowed: ${ALLOWED_RESUME_TYPES.join(', ')}`));
    }
  },
});

router.use(protect);
router.use(restrictTo(Role.ADMIN, Role.SUPER_ADMIN));
router.use(requireMfaEnabled);
router.use(trackAdminActivity);

// ── Admin management: SUPER_ADMIN only, never delegable ────────────────
// Creating, listing or removing admins is how you would escalate; the
// registry marks `users.admins.*` superAdminOnly so no grant can reach it,
// and this is the matching route-level lock.
router.post(
  '/admins',
  superAdminOnly,
  validate(createAdminSchema),
  audit('CREATE_ADMIN', 'User'),
  superAdminController.createAdmin
);
router.get('/admins', superAdminOnly, superAdminController.listAdmins);
router.delete(
  '/admins/:id',
  superAdminOnly,
  audit('REMOVE_ADMIN', 'User', { failuresOnly: true }),
  superAdminController.removeAdmin
);

// System config
router.get(
  '/config',
  requirePermission('platform.system_config.view'),
  superAdminController.getSystemConfig
);
router.patch(
  '/config',
  requirePermission('platform.system_config.edit'),
  validate(updateConfigSchema),
  audit('UPDATE_SYSTEM_CONFIG', 'SystemConfig', { failuresOnly: true }),
  superAdminController.updateSystemConfig
);

// ── User management ────────────────────────────────────────────────────
// The `/users/:id/*` family serves BOTH candidates and employers, so each
// route uses `requireSubjectPermission`, which loads the target and picks
// `users.candidates.*` or `users.employers.*` from ITS role.
//
// The earlier `requireAnyPermission(candidateKey, employerKey)` shape was
// wrong here: being OR-of-keys, an admin granted only the candidate side
// passed it and could then act on an employer — silently collapsing the
// subject split the registry exists to express. Routes that are inherently
// single-subject (applications = candidates, jobs = employers) keep a plain
// `requirePermission` plus `denyAdminTargets`.
router.post(
  '/users',
  requirePermission('users.create'),
  validate(createUserSchema),
  // Defence in depth: the service also refuses `role: 'ADMIN'` from a
  // non-super-admin. Both locks exist because this is a privilege-
  // escalation path — `users.create` is an ordinary grantable permission,
  // so without this an admin could mint a peer.
  denyAdminRoleBody,
  audit('CREATE_USER', 'User', { failuresOnly: true }),
  superAdminController.createUser
);
router.patch(
  '/users/:id/profile',
  requireSubjectPermission('', {
    candidates: 'users.candidates.profile.edit',
    employers: 'users.employers.company.edit',
  }),
  validate(updateUserProfileSchema),
  audit('UPDATE_USER_PROFILE', 'User', { failuresOnly: true }),
  superAdminController.updateUserProfile
);
router.post(
  '/users/:id/password-otp',
  requireSubjectPermission('credentials.password'),
  audit('SEND_PASSWORD_RESET_OTP', 'User'),
  superAdminController.sendAdminPasswordResetOtp
);
// The account sets its own new password from a one-hour link
router.post(
  '/users/:id/password-reset-link',
  requireSubjectPermission('credentials.password'),
  audit('SEND_PASSWORD_RESET_LINK', 'User'),
  superAdminController.sendPasswordResetLink
);
router.patch(
  '/users/:id/password',
  requireSubjectPermission('credentials.password'),
  validate(adminResetPasswordSchema),
  audit('ADMIN_RESET_PASSWORD', 'User', { failuresOnly: true }),
  superAdminController.adminResetPassword
);
router.patch(
  '/users/:id/deactivate',
  requireSubjectPermission('account.deactivate'),
  audit('DEACTIVATE_USER', 'User', { failuresOnly: true }),
  superAdminController.deactivateUser
);
router.post(
  '/users/:id/avatar',
  requireSubjectPermission('', {
    candidates: 'users.candidates.profile.avatar',
    employers: 'users.employers.company.logo',
  }),
  upload.single('avatar'),
  audit('UPLOAD_USER_AVATAR', 'User', { failuresOnly: true }),
  superAdminController.uploadUserAvatar
);
router.delete(
  '/users/:id/avatar',
  requireSubjectPermission('', {
    candidates: 'users.candidates.profile.avatar',
    employers: 'users.employers.company.logo',
  }),
  audit('REMOVE_USER_AVATAR', 'User', { failuresOnly: true }),
  superAdminController.removeUserAvatar
);
router.get(
  '/users/:id/sessions',
  requireSubjectPermission('sessions.view'),
  superAdminController.getUserSessions
);
router.delete(
  '/users/:id/sessions',
  requireSubjectPermission('sessions.revoke'),
  audit('REVOKE_USER_SESSIONS', 'User', { failuresOnly: true }),
  superAdminController.revokeUserSessions
);
router.delete(
  '/users/:id/sessions/:sessionId',
  requireSubjectPermission('sessions.revoke'),
  audit('REVOKE_USER_SESSION', 'User', { failuresOnly: true }),
  superAdminController.revokeUserSession
);

// Job posting on behalf of a company (admin override — bypasses plan-gating).
// Company picker + edit fetch are reads; create/update reuse jobService.
router.get(
  '/companies',
  requirePermission('jobs.authoring.create'),
  superAdminJobsController.listCompanies
);
router.get('/jobs/:id', requirePermission('jobs.listing.view'), superAdminJobsController.getJob);
router.post(
  '/jobs',
  requirePermission('jobs.authoring.create'),
  richText('page', JOB_RICH_TEXT),
  validate(superAdminCreateJobSchema),
  audit('SUPER_ADMIN_JOB_CREATE', 'JobPost'),
  superAdminJobsController.createJob
);
router.put(
  '/jobs/:id',
  requirePermission('jobs.authoring.edit'),
  richText('page', JOB_RICH_TEXT),
  validate(superAdminUpdateJobSchema),
  audit('SUPER_ADMIN_JOB_UPDATE', 'JobPost'),
  superAdminJobsController.updateJob
);

// User applications & jobs
router.get(
  '/users/:id/applications',
  requirePermission('users.candidates.activity.applications'),
  denyAdminTargets,
  adminController.getUserApplications
);
router.get(
  '/users/:id/jobs',
  requirePermission('users.employers.activity.jobs'),
  denyAdminTargets,
  adminController.getUserJobs
);
router.get(
  '/users/:id/verifications',
  requireSubjectPermission('activity.verifications'),
  adminController.getUserVerifications
);
router.patch(
  '/verifications/:id/status',
  requireAnyPermission('verifications.candidate.approve', 'verifications.employer.approve'),
  audit('UPDATE_VERIFICATION', 'VerificationRequest'),
  adminController.updateVerificationStatus
);

// Profile updates
router.patch(
  '/users/:id/candidate-profile',
  requirePermission('users.candidates.profile.edit'),
  denyAdminTargets,
  validate(updateCandidateProfileSchema),
  audit('UPDATE_CANDIDATE_PROFILE', 'CandidateProfile', { failuresOnly: true }),
  adminController.updateCandidateProfile
);
router.patch(
  '/users/:id/company-profile',
  requirePermission('users.employers.company.edit'),
  denyAdminTargets,
  validate(updateCompanyProfileSchema),
  audit('UPDATE_COMPANY_PROFILE', 'CompanyProfile', { failuresOnly: true }),
  adminController.updateCompanyProfile
);

// Everything the person edits on their own profile page, edited for them
// (12 Nov 2026): the same schemas and services as PUT /candidates/me and PUT
// /employers/me and their resume, photo, logo and cover routes, so the same
// rules apply. The PATCH routes above (a subset of the fields) stay.
router.get(
  '/users/:id/candidate-profile/full',
  requirePermission('users.candidates.profile.edit'),
  denyAdminTargets,
  profileEditorController.getCandidateProfile
);
// The anonymous profile, set by staff for a candidate (STAGE-FEATURES §9.2):
// the plan isn't needed, but it's never turned on for a fresher (EP4). Staff
// always see everything either way
router.get(
  '/users/:id/candidate-anonymous',
  requirePermission('users.candidates.profile.edit'),
  denyAdminTargets,
  anonymousProfileController.staffGetAnonymous
);
router.put(
  '/users/:id/candidate-anonymous',
  requirePermission('users.candidates.profile.edit'),
  denyAdminTargets,
  validate({ body: z.object({ on: z.boolean() }).strict() }),
  audit('ADMIN_CANDIDATE_ANONYMOUS_SET', 'CandidateProfile'),
  anonymousProfileController.staffSetAnonymous
);
router.put(
  '/users/:id/candidate-profile/full',
  requirePermission('users.candidates.profile.edit'),
  denyAdminTargets,
  validate(candidateOwnProfileSchema),
  audit('UPDATE_CANDIDATE_PROFILE', 'CandidateProfile'),
  profileEditorController.updateCandidateProfile
);
router.post(
  '/users/:id/candidate-profile/resume',
  requirePermission('users.candidates.profile.edit'),
  denyAdminTargets,
  resumeUpload.single('resume'),
  audit('ADMIN_CANDIDATE_RESUME_UPLOAD', 'CandidateProfile'),
  profileEditorController.uploadCandidateResume
);
router.delete(
  '/users/:id/candidate-profile/resume',
  requirePermission('users.candidates.profile.edit'),
  denyAdminTargets,
  audit('ADMIN_CANDIDATE_RESUME_DELETE', 'CandidateProfile'),
  profileEditorController.deleteCandidateResume
);
router.post(
  '/users/:id/candidate-profile/photo',
  requirePermission('users.candidates.profile.avatar'),
  denyAdminTargets,
  upload.single('avatar'),
  audit('UPLOAD_USER_AVATAR', 'User'),
  profileEditorController.uploadCandidatePhoto
);
router.delete(
  '/users/:id/candidate-profile/photo',
  requirePermission('users.candidates.profile.avatar'),
  denyAdminTargets,
  audit('REMOVE_USER_AVATAR', 'User'),
  profileEditorController.removeCandidatePhoto
);
router.get(
  '/users/:id/company-profile/full',
  requirePermission('users.employers.company.edit'),
  denyAdminTargets,
  profileEditorController.getCompanyProfile
);
router.put(
  '/users/:id/company-profile/full',
  requirePermission('users.employers.company.edit'),
  denyAdminTargets,
  validate(companyOwnProfileSchema),
  audit('UPDATE_COMPANY_PROFILE', 'CompanyProfile'),
  profileEditorController.updateCompanyProfile
);
router.post(
  '/users/:id/company-profile/logo',
  requirePermission('users.employers.company.logo'),
  denyAdminTargets,
  upload.single('logo'),
  audit('ADMIN_COMPANY_LOGO_UPLOAD', 'CompanyProfile'),
  profileEditorController.uploadCompanyLogo
);
router.delete(
  '/users/:id/company-profile/logo',
  requirePermission('users.employers.company.logo'),
  denyAdminTargets,
  audit('ADMIN_COMPANY_LOGO_REMOVE', 'CompanyProfile'),
  profileEditorController.removeCompanyLogo
);
router.post(
  '/users/:id/company-profile/cover-image',
  requirePermission('users.employers.company.logo'),
  denyAdminTargets,
  upload.single('coverImage'),
  audit('ADMIN_COMPANY_COVER_UPLOAD', 'CompanyProfile'),
  profileEditorController.uploadCompanyCover
);
router.delete(
  '/users/:id/company-profile/cover-image',
  requirePermission('users.employers.company.logo'),
  denyAdminTargets,
  audit('ADMIN_COMPANY_COVER_REMOVE', 'CompanyProfile'),
  profileEditorController.removeCompanyCover
);
// Office photos (12 Nov 2026): the company's images, so the logo and cover's
// permission; seeing them comes with editing the company page too
router.get(
  '/users/:id/company-profile/office-photos',
  requireAnyPermission('users.employers.company.edit', 'users.employers.company.logo'),
  denyAdminTargets,
  profileEditorController.listCompanyOfficePhotos
);
router.post(
  '/users/:id/company-profile/office-photos',
  requirePermission('users.employers.company.logo'),
  denyAdminTargets,
  officePhotoUpload,
  validate(addOfficePhotoSchema),
  audit('ADMIN_COMPANY_OFFICE_PHOTO_ADD', 'CompanyProfile'),
  profileEditorController.addCompanyOfficePhoto
);
router.patch(
  '/users/:id/company-profile/office-photos/order',
  requirePermission('users.employers.company.logo'),
  denyAdminTargets,
  validate(reorderOfficePhotosSchema),
  audit('ADMIN_COMPANY_OFFICE_PHOTO_REORDER', 'CompanyProfile'),
  profileEditorController.reorderCompanyOfficePhotos
);
router.patch(
  '/users/:id/company-profile/office-photos/:photoId',
  requirePermission('users.employers.company.logo'),
  denyAdminTargets,
  validate(updateOfficePhotoSchema),
  audit('ADMIN_COMPANY_OFFICE_PHOTO_EDIT', 'CompanyProfile'),
  profileEditorController.updateCompanyOfficePhoto
);
router.delete(
  '/users/:id/company-profile/office-photos/:photoId',
  requirePermission('users.employers.company.logo'),
  denyAdminTargets,
  validate(officePhotoParamsSchema),
  audit('ADMIN_COMPANY_OFFICE_PHOTO_REMOVE', 'CompanyProfile'),
  profileEditorController.removeCompanyOfficePhoto
);

// Bulk operations
router.post(
  '/users/bulk/export',
  requirePermission('users.bulk.export'),
  validate(bulkExportUsersSchema),
  audit('BULK_EXPORT_USERS', 'User', { failuresOnly: true }),
  adminController.bulkExportUsers
);
router.post(
  '/users/bulk/notify',
  requirePermission('users.bulk.notify'),
  validate(bulkNotifyUsersSchema),
  audit('BULK_NOTIFY_USERS', 'User', { failuresOnly: true }),
  adminController.bulkNotifyUsers
);
router.post(
  '/users/bulk/suspend',
  requirePermission('users.bulk.suspend'),
  validate(bulkSuspendUsersSchema),
  audit('BULK_SUSPEND_USERS', 'User', { failuresOnly: true }),
  adminController.bulkSuspendUsers
);
router.post(
  '/users/bulk/activate',
  requirePermission('users.bulk.activate'),
  validate(bulkActivateUsersSchema),
  audit('BULK_ACTIVATE_USERS', 'User', { failuresOnly: true }),
  adminController.bulkActivateUsers
);
// The rest of what one account's actions do, for many (11 Nov 2026)
router.post(
  '/users/bulk/deactivate',
  requirePermission('users.bulk.deactivate'),
  validate(bulkUserIdsSchema),
  audit('BULK_DEACTIVATE_USERS', 'User', { failuresOnly: true }),
  adminController.bulkDeactivateUsers
);
router.post(
  '/users/bulk/sign-out',
  requirePermission('users.bulk.sign_out'),
  validate(bulkUserIdsSchema),
  audit('BULK_REVOKE_USER_SESSIONS', 'User', { failuresOnly: true }),
  adminController.bulkSignOutUsers
);
router.post(
  '/users/bulk/password-reset-link',
  requirePermission('users.bulk.reset_link'),
  validate(bulkUserIdsSchema),
  audit('BULK_SEND_PASSWORD_RESET_LINKS', 'User', { failuresOnly: true }),
  adminController.bulkSendPasswordResetLinks
);
router.post(
  '/users/bulk/delete',
  requirePermission('users.bulk.delete'),
  validate(bulkDeleteUsersSchema),
  audit('BULK_DELETE_USERS', 'User', { failuresOnly: true }),
  adminController.bulkDeleteUsers
);

// ── Managed MFA ────────────────────────────────────────────────────────
// These specifically exist so a super-admin can bootstrap or recover an
// ADMIN's MFA — i.e. their whole purpose is acting on admin accounts, which
// `denyAdminTargets` would block. They therefore stay super-admin-only
// rather than being permission-gated.
router.post(
  '/users/:id/mfa/setup',
  superAdminOnly,
  audit('ADMIN_MFA_SETUP', 'User'),
  superAdminController.setupAdminMfa
);
router.post(
  '/users/:id/mfa/enable',
  superAdminOnly,
  audit('ADMIN_MFA_ENABLE', 'User'),
  superAdminController.enableAdminMfa
);
router.post(
  '/users/:id/mfa/disable',
  superAdminOnly,
  audit('ADMIN_MFA_DISABLE', 'User'),
  superAdminController.disableAdminMfa
);
router.get('/users/:id/mfa/status', superAdminOnly, superAdminController.getAdminMfaStatus);
router.post(
  '/users/:id/mfa/backup-codes',
  superAdminOnly,
  audit('ADMIN_MFA_BACKUP_REGEN', 'User'),
  superAdminController.regenerateAdminBackupCodes
);

// ── Managed email / mobile / WhatsApp verification ─────────────────────
// Delegable for candidate/employer targets; `denyAdminTargets` keeps them
// off admin accounts.
router.post(
  '/users/:id/email/initiate',
  requireSubjectPermission('credentials.email'),
  validate(adminEmailInitiateSchema),
  audit('ADMIN_EMAIL_CHANGE_INITIATED', 'User', { failuresOnly: true }),
  superAdminController.initiateAdminEmailChange
);
router.post(
  '/users/:id/email/confirm',
  requireSubjectPermission('credentials.email'),
  validate(adminEmailConfirmSchema),
  audit('ADMIN_EMAIL_CHANGED', 'User', { failuresOnly: true }),
  superAdminController.confirmAdminEmailChange
);
router.post(
  '/users/:id/email/resend',
  requireSubjectPermission('credentials.email'),
  audit('ADMIN_EMAIL_OTP_RESENT', 'User'),
  superAdminController.resendAdminEmailOtp
);

router.post(
  '/users/:id/mobile/initiate',
  requireSubjectPermission('credentials.mobile'),
  validate(adminMobileInitiateSchema),
  audit('ADMIN_MOBILE_CHANGE_INITIATED', 'User'),
  superAdminController.initiateAdminMobileChange
);
router.post(
  '/users/:id/mobile/confirm',
  requireSubjectPermission('credentials.mobile'),
  validate(adminMobileConfirmSchema),
  audit('ADMIN_MOBILE_CHANGED', 'User', { failuresOnly: true }),
  superAdminController.confirmAdminMobileChange
);
router.post(
  '/users/:id/mobile/resend',
  requireSubjectPermission('credentials.mobile'),
  audit('ADMIN_MOBILE_OTP_RESENT', 'User'),
  superAdminController.resendAdminMobileOtp
);
router.delete(
  '/users/:id/mobile',
  requireSubjectPermission('credentials.mobile'),
  audit('ADMIN_MOBILE_REMOVED', 'User', { failuresOnly: true }),
  superAdminController.removeAdminMobile
);

router.post(
  '/users/:id/whatsapp/verify',
  requireSubjectPermission('credentials.whatsapp'),
  validate(adminWhatsappVerifySchema),
  audit('ADMIN_WHATSAPP_VERIFY_INITIATED', 'User', { failuresOnly: true }),
  superAdminController.initiateAdminWhatsappVerify
);
router.post(
  '/users/:id/whatsapp/change',
  requireSubjectPermission('credentials.whatsapp'),
  validate(adminWhatsappChangeSchema),
  audit('ADMIN_WHATSAPP_CHANGE_INITIATED', 'User', { failuresOnly: true }),
  superAdminController.initiateAdminWhatsappChange
);
router.post(
  '/users/:id/whatsapp/confirm',
  requireSubjectPermission('credentials.whatsapp'),
  validate(adminWhatsappConfirmSchema),
  audit('ADMIN_WHATSAPP_VERIFIED', 'User', { failuresOnly: true }),
  superAdminController.confirmAdminWhatsappOtp
);
router.delete(
  '/users/:id/whatsapp',
  requireSubjectPermission('credentials.whatsapp'),
  audit('ADMIN_WHATSAPP_REMOVED', 'User', { failuresOnly: true }),
  superAdminController.removeAdminWhatsappNumber
);

// Managed password change (verified with the acting super-admin's own
// password + OTP). The confirmation step re-authenticates the CALLER, so
// this flow is only meaningful for a super-admin and stays locked to them.
router.post(
  '/users/:id/password/initiate',
  superAdminOnly,
  validate(adminPasswordInitiateSchema),
  audit('ADMIN_PASSWORD_CHANGE_INITIATED', 'User', { failuresOnly: true }),
  superAdminController.initiateAdminPasswordChange
);
router.post(
  '/users/:id/password/confirm',
  superAdminOnly,
  validate(adminPasswordConfirmSchema),
  audit('ADMIN_PASSWORD_CHANGED', 'User', { failuresOnly: true }),
  superAdminController.confirmAdminPasswordChange
);
router.post(
  '/users/:id/password/resend',
  superAdminOnly,
  audit('ADMIN_PASSWORD_OTP_RESENT', 'User'),
  superAdminController.resendAdminPasswordOtp
);

// ── Insight cards (super-admin dashboard + analytics page) ─────────────
// Needs attention filters its queues by the caller's permissions, so it is
// not shared-cached; the other two are the same for every viewer.
router.get(
  '/insights/needs-attention',
  requirePermission('analytics.overview'),
  superAdminInsightsController.needsAttention
);
router.get(
  '/insights/unmatched-searches',
  requirePermission('analytics.trending'),
  cache({ ttl: 300 }),
  superAdminInsightsController.unmatchedSearches
);
router.get(
  '/insights/resume-parse-usage',
  requirePermission('analytics.overview'),
  cache({ ttl: 300 }),
  superAdminInsightsController.resumeParseUsage
);

export default router;
