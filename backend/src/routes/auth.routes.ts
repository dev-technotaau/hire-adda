import { Router } from 'express';
import * as authController from '../controllers/auth.controller';
import * as firebaseAuthController from '../controllers/firebase-auth.controller';
import { validate } from '../validators/validate';
import { protect } from '../middleware/auth';
import { authLimiter, mfaLimiter } from '../middleware/rate-limit';
import { audit } from '../middleware/audit';
import { verifyTurnstile } from '../middleware/turnstile';
import { blockAdminSelfMfa } from '../middleware/require-mfa';
import passport from 'passport';
import {
  registerSchema,
  loginSchema,
  verifyEmailSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  initiateChangePasswordSchema,
  confirmChangePasswordSchema,
  refreshTokenSchema,
  mfaVerifySchema,
  mfaDisableSchema,
  verifyMobileSchema,
  resendMobileOtpSchema,
  verifyWhatsappSchema,
  verifyWhatsappOtpSchema,
  initiateChangeEmailSchema,
  confirmChangeEmailSchema,
  initiateChangeMobileSchema,
  requestAccountDeletionSchema,
  confirmChangeMobileSchema,
  changeWhatsappNumberSchema,
  resendEmailVerificationSchema,
  firebaseLoginSchema,
  giveConsentSchema,
  mfaChallengeSchema,
  mfaRegenerateBackupSchema,
  mfaRecoveryRequestSchema,
  mfaRecoveryVerifySchema,
  updateProfileSchema,
  updateUiPreferencesSchema,
} from '../schemas/auth.schema';

const router = Router();

// ===============================
// High-frequency protected routes (exempt from strict auth limiter)
// These are called on every page load, so the 10 req/5 min auth limiter
// is too strict. They're behind `protect` so abuse is already mitigated.
// ===============================

router.get('/me', protect, authController.getMe);
// What the dashboard banner asks for: a mobile number to add or verify, or
// WhatsApp to switch on (services/contact-reminders.ts)
router.get('/me/contact-reminders', protect, authController.getContactReminders);
router.get('/me/ui-preferences', protect, authController.getUiPreferences);
router.put(
  '/me/ui-preferences',
  protect,
  validate(updateUiPreferencesSchema),
  authController.updateUiPreferences
);
router.patch(
  '/me/profile',
  protect,
  validate(updateProfileSchema),
  audit('PROFILE_UPDATE', 'User'),
  authController.updateProfile
);
// The settings page's account and data cards (account-deletion/,
// services/account-export); the second is asked again while a copy is being made
router.get('/me/deletion', protect, authController.getAccountDeletion);
router.get('/me/data-export/status', protect, authController.getDataExport);
router.get(
  '/me/data-export/:id/file',
  protect,
  audit('ACCOUNT_DATA_DOWNLOAD', 'User'),
  authController.downloadDataExport
);
router.get('/firebase-token', protect, authController.getFirebaseToken);
// The live connection's credential, fetched by the BFF on each (re)connect
router.get('/socket-ticket', protect, authController.getSocketTicket);

// Apply strict rate limiting to auth routes below (login, register, etc.)
router.use(authLimiter);

// ===============================
// Public Routes
// ===============================

/**
 * @openapi
 * /api/v1/auth/register:
 *   post:
 *     tags: [Auth]
 *     summary: Register a new user
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, password, firstName, lastName]
 *             properties:
 *               email: { type: string, format: email }
 *               password: { type: string, minLength: 8 }
 *               firstName: { type: string }
 *               lastName: { type: string }
 *               role: { type: string, enum: [CANDIDATE, EMPLOYER] }
 *     responses:
 *       201: { description: Registration successful }
 *       400: { description: Validation error or email already exists }
 */
router.post(
  '/register',
  verifyTurnstile,
  validate(registerSchema),
  audit('AUTH_REGISTER', 'User', { anonymous: true, actorFromResponse: true }),
  authController.register
);

/**
 * @openapi
 * /api/v1/auth/login:
 *   post:
 *     tags: [Auth]
 *     summary: Login with an email or a verified mobile number, and the password
 *     description: >
 *       Send `email` or `mobileNumber` (E.164), never both. A mobile number
 *       names a candidate's or an employer's account; any other number gets
 *       the same 401 as a wrong password.
 *
 *       With the right password, a sign-in may wait for a code (6 Dec 2026).
 *       A number that isn't verified yet answers 403 MOBILE_NOT_VERIFIED, and
 *       an email that isn't confirmed yet answers 403 EMAIL_NOT_VERIFIED (by
 *       number, with `details.email`). Either sends a code first, within the
 *       resend limits. `details` says whether one went (`codeSent`), when
 *       another may (`resendIn`, seconds) and carries `signInStep`, this
 *       sign-in's token. Send the same request again with `signInStep`, in
 *       place of a new CAPTCHA, and the code as `mobileCode` or `emailCode`;
 *       without a code it sends a new one. A wrong code answers 400 saying
 *       why (CODE_WRONG, CODE_EXPIRED, CODE_TRIES_USED). A `signInStep` that
 *       has expired, or isn't this account's, answers 401
 *       SIGN_IN_STEP_EXPIRED: sign in again.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [password]
 *             properties:
 *               email: { type: string, format: email }
 *               mobileNumber: { type: string, description: 'E.164, e.g. +919876543210' }
 *               password: { type: string }
 *               mfaCode: { type: string, description: Required if MFA is enabled }
 *               mobileCode: { type: string, description: The code texted to the number signing in }
 *               emailCode: { type: string, description: The code emailed to confirm the email }
 *               signInStep: { type: string, description: From the 403 that asked for the code }
 *     responses:
 *       200: { description: Login successful }
 *       400: { description: A wrong or expired code }
 *       401: { description: Invalid credentials, or SIGN_IN_STEP_EXPIRED }
 *       403: { description: MOBILE_NOT_VERIFIED or EMAIL_NOT_VERIFIED, a code was sent }
 *       423: { description: Account locked }
 */
router.post(
  '/login',
  // Turnstile once per sign-in. Skipped for the MFA retry (the token was
  // already consumed on the initial attempt) and for a step that brings its
  // sign-in's own token (6 Dec 2026), which login() checks before anything
  // else: services/sign-in-step.service.ts
  (req, res, next) =>
    req.body.mfaCode || req.body.signInStep ? next() : verifyTurnstile(req, res, next),
  validate(loginSchema),
  audit('AUTH_SIGN_IN', 'User', {
    anonymous: true,
    actorFromResponse: true,
    redact: ['mobileCode', 'emailCode', 'signInStep'],
  }),
  authController.login
);

/**
 * @openapi
 * /api/v1/auth/verify-email:
 *   post:
 *     tags: [Auth]
 *     summary: Confirm a new account's email with its code, and sign it in
 *     description: >
 *       Send the code as `token`, with whose it is: their `email`, or the
 *       `account` the email's button carries. Every refusal is the same 400
 *       (CODE_REFUSED). A code stops working after 5 wrong tries.
 */
router.post(
  '/verify-email',
  validate(verifyEmailSchema),
  audit('AUTH_EMAIL_VERIFY', 'User', {
    anonymous: true,
    actorFromResponse: true,
    redact: ['code'],
  }),
  authController.verifyEmail
);

/**
 * @openapi
 * /api/v1/auth/forgot-password:
 *   post:
 *     tags: [Auth]
 *     summary: Ask for a password reset code
 *     description: >
 *       Send `email` (the code goes by email) or `mobileNumber` (by text, only
 *       to a verified number on a candidate's or an employer's account), never
 *       both. The answer is the same whether or not an account matches.
 */
router.post(
  '/forgot-password',
  verifyTurnstile,
  validate(forgotPasswordSchema),
  audit('AUTH_PASSWORD_RESET_REQUEST', 'User', { anonymous: true }),
  authController.forgotPassword
);

/**
 * @openapi
 * /api/v1/auth/reset-password:
 *   post:
 *     tags: [Auth]
 *     summary: Set a new password with a code or a link
 *     description: >
 *       Send a code as `token` with whose it is (`email` or `mobileNumber`), or
 *       a link's token alone. Every refused code is the same 400
 *       (CODE_REFUSED). A code stops working after 5 wrong tries.
 */
router.post(
  '/reset-password',
  validate(resetPasswordSchema),
  audit('AUTH_PASSWORD_RESET', 'User', {
    anonymous: true,
    actorFromResponse: true,
    redact: ['code'],
  }),
  authController.resetPassword
);

/**
 * @openapi
 * /api/v1/auth/refresh-token:
 *   post:
 *     tags: [Auth]
 *     summary: Refresh access token
 */
router.post('/refresh-token', validate(refreshTokenSchema), authController.refreshToken);

/**
 * @openapi
 * /api/v1/auth/logout:
 *   post:
 *     tags: [Auth]
 *     summary: Logout (revoke refresh token)
 */
router.post('/logout', audit('AUTH_SIGN_OUT', 'User', { anonymous: true }), authController.logout);

// ===============================
// Protected Routes
// ===============================

/**
 * @openapi
 * /api/v1/auth/change-password:
 *   post:
 *     tags: [Auth]
 *     summary: Change password (authenticated)
 *     security: [{ bearerAuth: [] }]
 */
router.post(
  '/change-password/initiate',
  protect,
  validate(initiateChangePasswordSchema),
  audit('AUTH_PASSWORD_CHANGE_START', 'User'),
  authController.initiateChangePassword
);
router.post(
  '/change-password/confirm',
  protect,
  validate(confirmChangePasswordSchema),
  audit('PASSWORD_CHANGE', 'User'),
  authController.confirmChangePassword
);

/**
 * @openapi
 * /api/v1/auth/logout-everywhere:
 *   post:
 *     tags: [Auth]
 *     summary: Logout from all devices
 *     security: [{ bearerAuth: [] }]
 */
router.post(
  '/logout-everywhere',
  protect,
  audit('AUTH_SIGN_OUT_EVERYWHERE', 'User'),
  authController.logoutEverywhere
);

// ===============================
// MFA Routes (rate-limited, admins blocked from self-service)
// ===============================

router.post(
  '/mfa/setup',
  protect,
  mfaLimiter,
  blockAdminSelfMfa,
  audit('MFA_SETUP_INITIATED', 'User', { failuresOnly: true }),
  authController.mfaSetup
);
router.post(
  '/mfa/enable',
  protect,
  mfaLimiter,
  blockAdminSelfMfa,
  validate(mfaVerifySchema),
  audit('MFA_ENABLED', 'User', { failuresOnly: true, redact: ['code'] }),
  authController.mfaEnable
);
router.post(
  '/mfa/disable',
  protect,
  mfaLimiter,
  blockAdminSelfMfa,
  validate(mfaDisableSchema),
  audit('MFA_DISABLED', 'User', { failuresOnly: true, redact: ['code'] }),
  authController.mfaDisable
);
router.post(
  '/mfa/backup-codes',
  protect,
  mfaLimiter,
  blockAdminSelfMfa,
  validate(mfaRegenerateBackupSchema),
  audit('MFA_BACKUP_CODES_REGENERATED', 'User', { failuresOnly: true, redact: ['code'] }),
  authController.mfaRegenerateBackup
);
router.get('/mfa/backup-codes/count', protect, authController.mfaBackupCodeCount);

// MFA Recovery (no auth required — user is locked out of MFA). The account is named by
// `email` or by the verified `mobileNumber` the sign-in used; the code goes by email
router.post(
  '/mfa/recovery/request',
  authLimiter,
  verifyTurnstile,
  validate(mfaRecoveryRequestSchema),
  audit('MFA_RECOVERY_REQUESTED', 'User', { failuresOnly: true, anonymous: true }),
  authController.mfaRecoveryRequest
);
router.post(
  '/mfa/recovery/verify',
  authLimiter,
  validate(mfaRecoveryVerifySchema),
  audit('MFA_RECOVERY_COMPLETED', 'User', {
    failuresOnly: true,
    anonymous: true,
    redact: ['code'],
  }),
  authController.mfaRecoveryVerify
);

// The second step of a sign-in through Google, LinkedIn or Firebase, on an account with MFA
router.post(
  '/mfa/challenge',
  mfaLimiter,
  validate(mfaChallengeSchema),
  audit('AUTH_MFA_CHALLENGE', 'User', {
    anonymous: true,
    actorFromResponse: true,
    redact: ['code'],
  }),
  authController.completeMfaChallenge
);

// The number on the signed-in account, never just any number (auth.service withOwnNumber)
router.post(
  '/verify-mobile',
  protect,
  validate(verifyMobileSchema),
  audit('AUTH_MOBILE_VERIFY', 'User', { redact: ['code'] }),
  authController.verifyMobile
);

router.post(
  '/resend-mobile-otp',
  protect,
  validate(resendMobileOtpSchema),
  audit('AUTH_MOBILE_OTP_RESEND', 'User'),
  authController.resendMobileOtp
);

router.post(
  '/verify-whatsapp',
  protect,
  validate(verifyWhatsappSchema),
  audit('AUTH_WHATSAPP_VERIFY_START', 'User'),
  authController.verifyWhatsapp
);

router.post(
  '/verify-whatsapp-otp',
  protect,
  validate(verifyWhatsappOtpSchema),
  audit('AUTH_WHATSAPP_VERIFY', 'User', { redact: ['code'] }),
  authController.confirmWhatsappOtp
);

// Public — accepts { email } in body (no auth required for pre-login resend)
router.post(
  '/resend-email-verification',
  validate(resendEmailVerificationSchema),
  audit('AUTH_EMAIL_VERIFY_RESEND', 'User', { anonymous: true }),
  authController.resendEmailVerification
);

// ===============================
// Change Email (2-step)
// ===============================
router.post(
  '/change-email/initiate',
  protect,
  validate(initiateChangeEmailSchema),
  audit('AUTH_EMAIL_CHANGE_START', 'User'),
  authController.initiateChangeEmail
);
router.post(
  '/change-email/confirm',
  protect,
  validate(confirmChangeEmailSchema),
  audit('AUTH_EMAIL_CHANGE', 'User', { redact: ['code'] }),
  authController.confirmChangeEmail
);
router.post(
  '/change-email/resend-otp',
  protect,
  audit('AUTH_EMAIL_CHANGE_OTP_RESEND', 'User'),
  authController.resendChangeEmailOtp
);

// ===============================
// Change Mobile (2-step)
// ===============================
router.post(
  '/change-mobile/initiate',
  protect,
  validate(initiateChangeMobileSchema),
  audit('AUTH_MOBILE_CHANGE_START', 'User'),
  authController.initiateChangeMobile
);
router.post(
  '/change-mobile/confirm',
  protect,
  validate(confirmChangeMobileSchema),
  audit('AUTH_MOBILE_CHANGE', 'User', { redact: ['code'] }),
  authController.confirmChangeMobile
);
// An account with no password and no two-factor confirms it's them with a code
// sent to its email first (services/reauth.service.ts)
router.post(
  '/change-mobile/email-code',
  protect,
  mfaLimiter,
  audit('AUTH_REAUTH_CODE_SEND', 'User'),
  authController.sendChangeMobileReauthCode
);
router.post(
  '/change-mobile/resend-otp',
  protect,
  audit('AUTH_MOBILE_CHANGE_OTP_RESEND', 'User'),
  authController.resendChangeMobileOtp
);

// ===============================
// Change/Remove WhatsApp Number
// ===============================
router.post(
  '/change-whatsapp-number',
  protect,
  validate(changeWhatsappNumberSchema),
  audit('AUTH_WHATSAPP_NUMBER_CHANGE', 'User'),
  authController.changeWhatsappNumber
);
router.delete(
  '/whatsapp-number',
  protect,
  audit('AUTH_WHATSAPP_NUMBER_REMOVE', 'User'),
  authController.removeWhatsappNumber
);

// ===============================
// Firebase Auth Login
// ===============================
router.post(
  '/firebase-login',
  validate(firebaseLoginSchema),
  audit('AUTH_SIGN_IN_SOCIAL', 'User', { anonymous: true, actorFromResponse: true }),
  firebaseAuthController.firebaseLogin
);

// ===============================
// Social Auth Routes
// ===============================

// OAuth role allow-list — used both at init time and on the callback
// to map the `state` query back to a Role enum value. New roles get
// added here once.
const OAUTH_ROLE_VALUES = ['CANDIDATE', 'EMPLOYER'] as const;
type OAuthRole = (typeof OAUTH_ROLE_VALUES)[number];

function pickOAuthRole(input: unknown): OAuthRole {
  if (typeof input === 'string') {
    const upper = input.toUpperCase();
    if ((OAUTH_ROLE_VALUES as readonly string[]).includes(upper)) return upper as OAuthRole;
  }
  return 'CANDIDATE';
}

// `state` carries the role hint and the anti-forgery value. An object, not a string:
// passport-oauth2 then hands it to the state store (config/oauth-state.ts), which adds
// the value and checks it on the way back.
const withRole = (role: OAuthRole) =>
  ({ state: { role } }) as unknown as passport.AuthenticateOptions;

// Google (pass ?role=EMPLOYER to register accordingly).
router.get('/google', (req, res, next) => {
  const role = pickOAuthRole(req.query.role);
  passport.authenticate('google', { scope: ['profile', 'email'], ...withRole(role) })(
    req,
    res,
    next
  );
});
router.get(
  '/google/callback',
  // First: a sign-in the provider refuses is logged too (the user is read when it ends)
  audit('AUTH_SIGN_IN_SOCIAL', 'User', { anonymous: true }),
  authController.providerCallback('google'),
  authController.socialCallback
);

// LinkedIn (pass ?role=EMPLOYER to register accordingly).
router.get('/linkedin', (req, res, next) => {
  const role = pickOAuthRole(req.query.role);
  passport.authenticate('linkedin', withRole(role))(req, res, next);
});
router.get(
  '/linkedin/callback',
  // First: a sign-in the provider refuses is logged too (the user is read when it ends)
  audit('AUTH_SIGN_IN_SOCIAL', 'User', { anonymous: true }),
  authController.providerCallback('linkedin'),
  authController.socialCallback
);

// ===============================
// Account Deletion (account-deletion/)
// ===============================
router.post(
  '/me/deletion/code',
  protect,
  mfaLimiter,
  audit('AUTH_REAUTH_CODE_SEND', 'User'),
  authController.sendAccountDeletionCode
);
router.post(
  '/me/deletion',
  protect,
  validate(requestAccountDeletionSchema),
  audit('REQUEST_ACCOUNT_DELETION', 'User', { redact: ['password', 'mfaCode', 'emailCode'] }),
  authController.requestAccountDeletion
);
router.delete('/me/deletion', protect, audit('KEEP_ACCOUNT', 'User'), authController.keepAccount);

// ===============================
// Consent Management (GDPR)
// ===============================
router.get('/me/consents', protect, authController.getConsents);
router.post(
  '/me/consents',
  protect,
  validate(giveConsentSchema),
  audit('CONSENT_GIVE', 'User'),
  authController.giveConsent
);
router.delete(
  '/me/consents/:type',
  protect,
  audit('CONSENT_REVOKE', 'User', { idParam: 'type' }),
  authController.revokeConsent
);

// ===============================
// "Download my data" (services/account-export)
// ===============================
router.post(
  '/me/data-export',
  protect,
  audit('ACCOUNT_DATA_EXPORT', 'User'),
  authController.exportMyData
);
// The same for a settings page open since before 23 Dec 2026, which asked with GET
router.get(
  '/me/data-export',
  protect,
  audit('ACCOUNT_DATA_EXPORT', 'User'),
  authController.exportMyData
);

export default router;
