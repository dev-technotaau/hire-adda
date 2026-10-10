import { z } from 'zod';

/** Ending your other sessions takes proof it's you: see services/reauth.service. */
export const revokeOtherSessionsSchema = z.object({
  body: z
    .object({
      password: z.string().min(1).max(256).optional(),
      mfaCode: z.string().trim().min(6).max(12).optional(),
      emailCode: z
        .string()
        .trim()
        .regex(/^\d{4,8}$/)
        .optional(),
    })
    .refine((body) => !!(body.password || body.mfaCode || body.emailCode), {
      message: 'Enter your password or a verification code.',
    }),
});
