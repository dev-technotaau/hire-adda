import { z } from 'zod';
import { TeamRole } from '@prisma/client';

/**
 * Super-admin employer teams (/api/v1/super-admin/teams). Every change
 * carries a reason: it goes in the company's team history, the audit log
 * and the emails to the member and the owner.
 */

/** No markup in anything typed here: it reaches emails and employers' screens. */
const PLAIN = /^[^<>]*$/;

const reason = (min: number) =>
  z
    .string({ error: 'Say why' })
    .trim()
    .min(min, `Say why (at least ${min} characters)`)
    .max(500, 'Keep the reason under 500 characters')
    .regex(PLAIN, "The reason can't contain < or >");

const assignableRole = z.enum(
  [
    TeamRole.ADMIN,
    TeamRole.RECRUITER,
    TeamRole.HIRING_MANAGER,
    TeamRole.BILLING_MANAGER,
    TeamRole.VIEWER,
  ],
  { error: 'Pick one of the team roles' }
);

export const listTeamsQuerySchema = z.object({
  query: z.string().trim().max(200).optional(),
  filter: z.enum(['all', 'with_team', 'pending', 'suspended']).optional(),
  sort: z.enum(['recent', 'name', 'created']).optional(),
  page: z.coerce.number().int().min(1).max(100_000).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const companyParamsSchema = z.object({ companyId: z.string().uuid() });
export const memberParamsSchema = z.object({ memberId: z.string().uuid() });
export const blockParamsSchema = z.object({
  companyId: z.string().uuid(),
  blockId: z.string().uuid(),
});

export const activityQuerySchema = z.object({
  before: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const updateMemberBodySchema = z
  .object({
    role: assignableRole.optional(),
    permissions: z.array(z.string().max(60)).max(40).optional().nullable(),
    title: z
      .string()
      .trim()
      .max(80, 'Job title must be at most 80 characters')
      .regex(PLAIN, "Job title can't contain < or >")
      .optional()
      .nullable()
      .transform((v) => (v === undefined ? undefined : v || null)),
    reason: reason(5),
  })
  .refine((b) => b.role !== undefined || b.permissions !== undefined || b.title !== undefined, {
    message: 'Nothing to change',
  });

export const reasonBodySchema = z.object({ reason: reason(5) });

export const removeBodySchema = z.object({
  reason: reason(5),
  /** Keep them off the team until the support team lifts it (else the company may add them again) */
  keepOff: z.boolean().default(true),
});

export const transferBodySchema = z.object({
  targetUserId: z.string().uuid(),
  reason: reason(10),
  /** The previous owner stays on the team as an Admin */
  keepPreviousOwner: z.boolean().default(true),
  /** The company's name typed again */
  confirmCompanyName: z.string().trim().min(1, "Type the company's name").max(200),
});
