import { z } from 'zod';
import { e164Phone, e164PhoneOptional } from './phone.schema';
import { Role } from '@prisma/client';

// ===============================
// Registration
// ===============================
export const registerSchema = z.object({
  body: z
    .object({
      email: z.string().email('Invalid email address'),
      password: z
        .string()
        .min(8, 'Password must be at least 8 characters')
        .max(128, 'Password must be at most 128 characters'),
      firstName: z.string().min(1, 'First name is required').max(50),
      lastName: z.string().min(1, 'Last name is required').max(50),
      role: z.enum([Role.CANDIDATE, Role.EMPLOYER]).default(Role.CANDIDATE),
      mobileNumber: e164PhoneOptional,
      companyName: z.string().min(1).max(200).optional(),
      agreedToTerms: z
        .boolean()
        .refine((val) => val === true, 'You must agree to terms')
        .optional(),
      // Company integrity (employers): what the person chose when the
      // company matched one already on Hire Adda. NEW: register it anyway
      // (acknowledging the verified companies it resembles); JOIN: ask to
      // join `joinCompanyId`'s team instead of creating a company.
      companyIntent: z.enum(['NEW', 'JOIN']).optional(),
      joinCompanyId: z.string().uuid().optional(),
      joinMessage: z.string().trim().max(500).optional(),
      /** Their job title at that company, shown with the request */
      joinTitle: z
        .string()
        .trim()
        .max(80)
        .regex(/^[^<>]*$/, "Job title can't contain < or >")
        .optional(),
      identityAcknowledged: z.array(z.string().max(80)).max(20).optional(),
      /** Unclaimed pages the person says are their company: merged first */
      linkUnclaimedIds: z.array(z.string().uuid()).max(10).optional(),
      /**
       * Signing up from a team invitation (employers): no company of their
       * own; the invitation is accepted once the email is confirmed.
       */
      inviteToken: z
        .string()
        .trim()
        .regex(/^[a-f0-9]{16,128}$/i, 'This invitation link is not valid')
        .optional(),
    })
    .refine((data) => data.email || data.mobileNumber, {
      message: 'Either email or mobile number is required',
      path: ['email'],
    })
    .refine((data) => data.companyIntent !== 'JOIN' || Boolean(data.joinCompanyId), {
      message: 'Choose the company to join',
      path: ['joinCompanyId'],
    }),
});

export type RegisterInput = z.infer<typeof registerSchema>['body'];

/**
 * What's wrong with how a request names the account, if anything: by its email
 * or by its mobile number, exactly one of the two (5 Dec 2026). Which numbers
 * name an account is services/sign-in-account.ts's rule.
 */
const namingIssue = (data: { email?: string; mobileNumber?: string }) => {
  if (data.email && data.mobileNumber) {
    return {
      path: ['mobileNumber'],
      message: 'Use your email address or your mobile number, not both',
    };
  }
  if (!data.email && !data.mobileNumber) {
    return { path: ['email'], message: 'Enter your email address or your mobile number' };
  }
  return null;
};

// ===============================
// Login
// ===============================

/** A code sent to confirm an email or a number: digits only (spaces typed around it go) */
const signInCode = z
  .string()
  .trim()
  .regex(/^\d{4,8}$/, 'Enter the code we sent you');

export const loginSchema = z.object({
  body: z
    .object({
      email: z.string().email('Invalid email address').optional(),
      /** Or a verified mobile number, on a candidate's or an employer's account */
      mobileNumber: e164PhoneOptional,
      password: z.string().min(1, 'Password is required'),
      mfaCode: z.string().min(6).max(9).optional(),
      /**
       * A sign-in waiting for a code brings it here (6 Dec 2026): the one
       * texted to the mobile number it signs in with, while that isn't
       * verified, or the one emailed while the email isn't confirmed
       */
      mobileCode: signInCode.optional(),
      emailCode: signInCode.optional(),
      /** That sign-in's own token, in place of a new CAPTCHA (services/sign-in-step.service.ts) */
      signInStep: z.string().min(1).max(512).optional(),
      rememberMe: z.boolean().optional(),
      trustDevice: z.boolean().optional(),
      trustDeviceToken: z.string().optional(),
    })
    .superRefine((data, ctx) => {
      const issue = namingIssue(data);
      if (issue) ctx.addIssue({ code: 'custom', ...issue });
    }),
});

export type LoginInput = z.infer<typeof loginSchema>['body'];

// ===============================
// Email Verification
// ===============================
export const verifyEmailSchema = z.object({
  body: z.object({
    /** The code */
    token: z.string().trim().min(1, 'Verification token is required').max(128),
    /**
     * Whose code it is (one of these): their email, or the account, which the
     * email's button carries. The service asks for it when both are missing.
     */
    email: z.string().trim().email('Invalid email address').optional(),
    account: z.string().uuid('This link is not valid').optional(),
  }),
});

export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>['body'];

// ===============================
// Forgot Password
// ===============================
export const forgotPasswordSchema = z.object({
  body: z
    .object({
      email: z.string().email('Invalid email address').optional(),
      /** Or a verified mobile number: the code then goes by text */
      mobileNumber: e164PhoneOptional,
    })
    .superRefine((data, ctx) => {
      const issue = namingIssue(data);
      if (issue) ctx.addIssue({ code: 'custom', ...issue });
    }),
});

export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>['body'];

// ===============================
// Reset Password
// ===============================
export const resetPasswordSchema = z.object({
  body: z
    .object({
      /** A link's token, or the code */
      token: z.string().trim().min(1, 'Reset token or OTP is required').max(128),
      otp: z.string().length(6, 'OTP must be 6 digits').optional(),
      /** Whose code it is (one of these). A link's token needs neither */
      email: z.string().trim().email('Invalid email address').optional(),
      mobileNumber: e164PhoneOptional,
      password: z
        .string()
        .min(8, 'Password must be at least 8 characters')
        .max(128, 'Password must be at most 128 characters'),
      confirmPassword: z.string().min(1, 'Confirm password is required'),
    })
    .refine((data) => data.password === data.confirmPassword, {
      message: "Passwords don't match",
      path: ['confirmPassword'],
    })
    .refine((data) => !(data.email && data.mobileNumber), {
      message: 'Use your email address or your mobile number, not both',
      path: ['mobileNumber'],
    }),
});

export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>['body'];

// ===============================
// Change Password
// ===============================
export const initiateChangePasswordSchema = z.object({
  body: z.object({
    currentPassword: z.string().min(1, 'Current password is required'),
  }),
});

export type InitiateChangePasswordInput = z.infer<typeof initiateChangePasswordSchema>['body'];

export const confirmChangePasswordSchema = z.object({
  body: z
    .object({
      otp: z.string().length(6, 'OTP must be 6 digits'),
      newPassword: z
        .string()
        .min(8, 'Password must be at least 8 characters')
        .max(128, 'Password must be at most 128 characters'),
      confirmPassword: z.string().min(1, 'Confirm password is required'),
    })
    .refine((data) => data.newPassword === data.confirmPassword, {
      message: "Passwords don't match",
      path: ['confirmPassword'],
    }),
});

export type ConfirmChangePasswordInput = z.infer<typeof confirmChangePasswordSchema>['body'];

// ===============================
// Refresh Token
// ===============================
export const refreshTokenSchema = z.object({
  body: z.object({
    refreshToken: z.string().min(1, 'Refresh token is required'),
  }),
});

export type RefreshTokenInput = z.infer<typeof refreshTokenSchema>['body'];

// ===============================
// MFA Setup
// ===============================
export const mfaVerifySchema = z.object({
  body: z.object({
    token: z.string().length(6, 'MFA code must be 6 digits'),
    password: z.string().min(1, 'Password is required'),
  }),
});

export type MfaVerifyInput = z.infer<typeof mfaVerifySchema>['body'];

// ===============================
// MFA Disable
// ===============================
export const mfaDisableSchema = z.object({
  body: z.object({
    token: z.string().length(6, 'MFA code must be 6 digits'),
    password: z.string().min(1, 'Password is required'),
  }),
});

export type MfaDisableInput = z.infer<typeof mfaDisableSchema>['body'];

// ===============================
// MFA Backup Code Regeneration
// ===============================
export const mfaRegenerateBackupSchema = z.object({
  body: z.object({
    token: z.string().min(6).max(6, 'MFA code must be 6 digits'),
    password: z.string().min(1, 'Password is required'),
  }),
});

export type MfaRegenerateBackupInput = z.infer<typeof mfaRegenerateBackupSchema>['body'];

// ===============================
// MFA Recovery Request
// ===============================
export const mfaRecoveryRequestSchema = z.object({
  body: z
    .object({
      email: z.string().email('Invalid email address').optional(),
      /** Or the verified mobile number the sign-in used. The code still goes by email */
      mobileNumber: e164PhoneOptional,
      password: z.string().min(1, 'Password is required'),
    })
    .superRefine((data, ctx) => {
      const issue = namingIssue(data);
      if (issue) ctx.addIssue({ code: 'custom', ...issue });
    }),
});

export type MfaRecoveryRequestInput = z.infer<typeof mfaRecoveryRequestSchema>['body'];

// ===============================
// MFA Recovery Verify
// ===============================
export const mfaRecoveryVerifySchema = z.object({
  body: z
    .object({
      email: z.string().email('Invalid email address').optional(),
      /** Or the verified mobile number the request named */
      mobileNumber: e164PhoneOptional,
      otp: z.string().length(6, 'Recovery code must be 6 digits'),
    })
    .superRefine((data, ctx) => {
      const issue = namingIssue(data);
      if (issue) ctx.addIssue({ code: 'custom', ...issue });
    }),
});

export type MfaRecoveryVerifyInput = z.infer<typeof mfaRecoveryVerifySchema>['body'];

// The second step of a sign-in through a provider, on an account with MFA
export const mfaChallengeSchema = z.object({
  body: z.object({
    mfaToken: z.string().min(20).max(200),
    mfaCode: z.string().min(6).max(9),
  }),
});

// ===============================
// Mobile Verification
// ===============================
export const verifyMobileSchema = z.object({
  body: z.object({
    mobileNumber: e164Phone,
    otp: z.string().length(6, 'OTP must be 6 digits'),
  }),
});

export type VerifyMobileInput = z.infer<typeof verifyMobileSchema>['body'];

export const resendMobileOtpSchema = z.object({
  body: z.object({
    mobileNumber: e164Phone,
  }),
});

export type ResendMobileOtpInput = z.infer<typeof resendMobileOtpSchema>['body'];

// ===============================
// WhatsApp Verification
// ===============================
export const verifyWhatsappSchema = z.object({
  body: z.object({
    mobileNumber: e164Phone,
    whatsappNumber: z
      .string()
      .regex(/^\+?[1-9]\d{1,14}$/, 'Invalid WhatsApp number')
      .optional(),
  }),
});

export type VerifyWhatsappInput = z.infer<typeof verifyWhatsappSchema>['body'];

// ===============================
// Change WhatsApp Number
// ===============================
export const changeWhatsappNumberSchema = z.object({
  body: z.object({
    newWhatsappNumber: z.string().regex(/^\+?[1-9]\d{1,14}$/, 'Invalid WhatsApp number'),
    password: z.string().min(1, 'Password is required'),
  }),
});

export type ChangeWhatsappNumberInput = z.infer<typeof changeWhatsappNumberSchema>['body'];

// ===============================
// WhatsApp OTP Confirmation
// ===============================
export const verifyWhatsappOtpSchema = z.object({
  body: z.object({
    mobileNumber: e164Phone,
    otp: z.string().length(6, 'OTP must be 6 digits'),
  }),
});

export type VerifyWhatsappOtpInput = z.infer<typeof verifyWhatsappOtpSchema>['body'];

// ===============================
// Change Email (2-step: initiate → confirm)
// ===============================
export const initiateChangeEmailSchema = z.object({
  body: z.object({
    newEmail: z.string().email('Invalid email address'),
    password: z.string().min(1, 'Password is required'),
  }),
});

export type InitiateChangeEmailInput = z.infer<typeof initiateChangeEmailSchema>['body'];

export const confirmChangeEmailSchema = z.object({
  body: z.object({
    otp: z.string().min(4).max(8),
  }),
});

export type ConfirmChangeEmailInput = z.infer<typeof confirmChangeEmailSchema>['body'];

// ===============================
// Change Mobile (2-step: initiate → confirm)
// ===============================
/** Proof it's the account's owner (services/reauth.service.ts): one of the three */
const reauthProof = {
  password: z.string().min(1).max(256).optional(),
  mfaCode: z.string().trim().min(6).max(12).optional(),
  emailCode: z
    .string()
    .trim()
    .regex(/^\d{4,8}$/)
    .optional(),
};
const hasProof = (body: { password?: string; mfaCode?: string; emailCode?: string }) =>
  !!(body.password || body.mfaCode || body.emailCode);
const NO_PROOF = { message: 'Enter your password or a verification code.' };

/** The new number, and proof it's the owner */
export const initiateChangeMobileSchema = z.object({
  body: z.object({ newMobileNumber: e164Phone, ...reauthProof }).refine(hasProof, NO_PROOF),
});

/** Deleting the account: proof it's the owner (account-deletion/request.ts) */
export const requestAccountDeletionSchema = z.object({
  body: z.object(reauthProof).refine(hasProof, NO_PROOF),
});

export type InitiateChangeMobileInput = z.infer<typeof initiateChangeMobileSchema>['body'];

export const confirmChangeMobileSchema = z.object({
  body: z.object({
    otp: z.string().min(4).max(8),
  }),
});

export type ConfirmChangeMobileInput = z.infer<typeof confirmChangeMobileSchema>['body'];

// ===============================
// Resend Email Verification
// ===============================
export const resendEmailVerificationSchema = z.object({
  body: z.object({
    email: z.string().email('Invalid email address'),
  }),
});

// ===============================
// Firebase Login
// ===============================
export const firebaseLoginSchema = z.object({
  body: z.object({
    idToken: z.string().min(1, 'Firebase ID token is required'),
    role: z.enum([Role.CANDIDATE, Role.EMPLOYER]).optional(),
  }),
});

// ===============================
// Consent Management
// ===============================
export const giveConsentSchema = z.object({
  body: z.object({
    type: z.string().min(1, 'Consent type is required'),
    granted: z.boolean(),
  }),
});

// ===============================
// Update Profile
// ===============================
export const updateProfileSchema = z.object({
  body: z.object({
    firstName: z
      .string()
      .min(1, 'First name is required')
      .max(50, 'First name must be at most 50 characters')
      .regex(
        /^[a-zA-Z\s'-]+$/,
        'First name can only contain letters, spaces, hyphens, and apostrophes'
      ),
    lastName: z
      .string()
      .min(1, 'Last name is required')
      .max(50, 'Last name must be at most 50 characters')
      .regex(
        /^[a-zA-Z\s'-]+$/,
        'Last name can only contain letters, spaces, hyphens, and apostrophes'
      ),
  }),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>['body'];

// Sidebar / UI preferences — a small, bounded client-managed blob. Kept loose
// (all optional) since the exact shape is owned by the frontend; the caps just
// stop a malicious client from persisting unbounded data.
export const updateUiPreferencesSchema = z.object({
  body: z.object({
    sidebar: z
      .object({
        pins: z.array(z.string().max(256)).max(50).optional(),
        expanded: z.record(z.string().max(32), z.array(z.string().max(80)).max(30)).optional(),
        collapsed: z.boolean().optional(),
      })
      .optional(),
  }),
});

export type UpdateUiPreferencesInput = z.infer<typeof updateUiPreferencesSchema>['body'];
