import { z } from 'zod';
import {
  emailSchema,
  passwordSchema,
  createPasswordSchema,
  createOtpSchema,
  nameSchema,
  phoneSchema,
  otpSchema,
} from '@/utils/validation';
import type { PasswordRules } from '@/constants/config';

/** Staff portal sign-in (/portal/login): by email only */
export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required'),
  mfaCode: z.string().optional(),
  rememberMe: z.boolean().optional(),
});

// ── Naming the account by email or mobile number (5 Dec 2026) ──────────

/** An email, or nothing: the mobile number was used instead */
const emailOrBlank = z
  .string()
  .trim()
  .optional()
  .refine((value) => !value || emailSchema.safeParse(value).success, {
    message: 'Please enter a valid email address',
  });

/** A number from PhoneInput (country code and number), or nothing: the email was used */
const mobileOrBlank = z
  .string()
  .optional()
  .refine((value) => !value || phoneSchema.safeParse(value).success, {
    message: 'Please enter a valid phone number',
  });

/**
 * What's wrong with how the account is named, if anything: its email or its
 * mobile number, exactly one of the two. Only a verified number on a
 * candidate's or an employer's account names one (the API's rule).
 */
export function accountNamingIssue(data: {
  email?: string;
  mobileNumber?: string;
}): { path: 'email' | 'mobileNumber'; message: string } | null {
  if (data.email && data.mobileNumber) {
    return {
      path: 'mobileNumber',
      message: 'Use your email address or your mobile number, not both',
    };
  }
  if (!data.email && !data.mobileNumber) {
    return { path: 'email', message: 'Enter your email address or your mobile number' };
  }
  return null;
}

/**
 * Candidate and employer sign-in (RoleLoginForm): by email or by a verified
 * mobile number, then the password.
 */
export const roleLoginSchema = z
  .object({
    email: emailOrBlank,
    mobileNumber: mobileOrBlank,
    password: z.string().min(1, 'Password is required'),
    mfaCode: z.string().optional(),
    rememberMe: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    const issue = accountNamingIssue(data);
    if (issue) ctx.addIssue({ code: 'custom', path: [issue.path], message: issue.message });
  });

export const registerSchema = z
  .object({
    firstName: nameSchema,
    lastName: nameSchema,
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string().min(1, 'Please confirm your password'),
    role: z.enum(['CANDIDATE', 'EMPLOYER']),
    mobileNumber: phoneSchema.optional().or(z.literal('')),
    companyName: z.string().optional(),
    acceptTerms: z.boolean().refine((val) => val === true, {
      message: 'You must accept the terms and conditions',
    }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  })
  .refine(
    (data) => {
      if (data.role === 'EMPLOYER') {
        return !!data.companyName && data.companyName.length >= 2;
      }
      return true;
    },
    {
      message: 'Business / company name is required',
      path: ['companyName'],
    },
  );

/** Dynamic register schema using backend password rules */
export function createRegisterSchema(rules: PasswordRules) {
  return z
    .object({
      firstName: nameSchema,
      lastName: nameSchema,
      email: emailSchema,
      password: createPasswordSchema(rules),
      confirmPassword: z.string().min(1, 'Please confirm your password'),
      role: z.enum(['CANDIDATE', 'EMPLOYER']),
      mobileNumber: phoneSchema.optional().or(z.literal('')),
      companyName: z.string().optional(),
      acceptTerms: z.boolean().refine((val) => val === true, {
        message: 'You must accept the terms and conditions',
      }),
    })
    .refine((data) => data.password === data.confirmPassword, {
      message: 'Passwords do not match',
      path: ['confirmPassword'],
    })
    .refine(
      (data) => {
        if (data.role === 'EMPLOYER') {
          return !!data.companyName && data.companyName.length >= 2;
        }
        return true;
      },
      {
        message: 'Business / company name is required',
        path: ['companyName'],
      },
    );
}

/** A reset code by email, or by text to a verified mobile number */
export const forgotPasswordSchema = z
  .object({
    email: emailOrBlank,
    mobileNumber: mobileOrBlank,
  })
  .superRefine((data, ctx) => {
    const issue = accountNamingIssue(data);
    if (issue) ctx.addIssue({ code: 'custom', path: [issue.path], message: issue.message });
  });

export const resetPasswordSchema = z
  .object({
    token: z.string().min(1, 'Reset token is required'),
    password: passwordSchema,
    confirmPassword: z.string().min(1, 'Please confirm your password'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

/** Dynamic reset password schema using backend password rules */
export function createResetPasswordSchema(rules: PasswordRules) {
  return z
    .object({
      token: z.string().min(1, 'Reset token is required'),
      password: createPasswordSchema(rules),
      confirmPassword: z.string().min(1, 'Please confirm your password'),
    })
    .refine((data) => data.password === data.confirmPassword, {
      message: 'Passwords do not match',
      path: ['confirmPassword'],
    });
}

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: passwordSchema,
    confirmNewPassword: z.string().min(1, 'Please confirm your new password'),
  })
  .refine((data) => data.newPassword === data.confirmNewPassword, {
    message: 'Passwords do not match',
    path: ['confirmNewPassword'],
  });

/** Dynamic change password schema using backend password rules */
export function createChangePasswordSchema(rules: PasswordRules) {
  return z
    .object({
      currentPassword: z.string().min(1, 'Current password is required'),
      newPassword: createPasswordSchema(rules),
      confirmNewPassword: z.string().min(1, 'Please confirm your new password'),
    })
    .refine((data) => data.newPassword === data.confirmNewPassword, {
      message: 'Passwords do not match',
      path: ['confirmNewPassword'],
    });
}

export const verifyEmailSchema = z.object({
  token: z.string().min(1, 'Verification token is required'),
});

export const verifyOtpSchema = z.object({
  otp: otpSchema,
});

/** Dynamic OTP verification schema using backend config */
export function createVerifyOtpSchema(otpLength: number) {
  return z.object({
    otp: createOtpSchema(otpLength),
  });
}

export type LoginFormData = z.infer<typeof loginSchema>;
export type RoleLoginFormData = z.infer<typeof roleLoginSchema>;
export type RegisterFormData = z.infer<typeof registerSchema>;
export type ForgotPasswordFormData = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordFormData = z.infer<typeof resetPasswordSchema>;
export type ChangePasswordFormData = z.infer<typeof changePasswordSchema>;

/**
 * Schema for accounts an operator creates FOR someone else, from the
 * super-admin panel (`/super-admin/users` and `/super-admin/admins`).
 *
 * Deliberately the same primitives self-registration uses — `nameSchema`,
 * `emailSchema`, `createPasswordSchema(rules)`, `phoneSchema` — because the
 * account that comes out is identical either way, and the panel previously
 * accepted passwords that `/auth/register` would have rejected.
 *
 * Differences from `createRegisterSchema`, all intentional:
 *   · no `acceptTerms` — the operator cannot accept terms on the user's behalf;
 *     the invited user does that on first login.
 *   · no `companyName` — the panel creates the account, and an employer
 *     completes their company profile through onboarding.
 *   · `role` is optional so the admins page, where the role is fixed to ADMIN,
 *     can share this schema without a phantom field.
 */
export function createAdminCreatedUserSchema(rules: PasswordRules) {
  return z
    .object({
      firstName: nameSchema,
      lastName: nameSchema,
      email: emailSchema,
      password: createPasswordSchema(rules),
      confirmPassword: z.string().min(1, 'Please confirm the password'),
      role: z.enum(['CANDIDATE', 'EMPLOYER', 'ADMIN']).optional(),
      mobileNumber: phoneSchema.optional().or(z.literal('')),
      // An employer account is made with its company (sign-up asks the same)
      companyName: z.string().trim().max(200, 'At most 200 characters').optional(),
    })
    .refine((data) => data.password === data.confirmPassword, {
      message: 'Passwords do not match',
      path: ['confirmPassword'],
    })
    .refine((data) => data.role !== 'EMPLOYER' || Boolean(data.companyName?.trim()), {
      message: 'Company name is required for an employer',
      path: ['companyName'],
    });
}

export type AdminCreatedUserFormData = z.infer<ReturnType<typeof createAdminCreatedUserSchema>>;
