import { z } from 'zod';
import { TeamRole } from '@prisma/client';

/**
 * Employer team requests (/api/v1/employer/team): invitations, access
 * changes, suspensions, removals, leaving, handing the company over.
 * Permission lists are checked against config/team-permissions.ts by the
 * service (unknown keys are dropped).
 */

/** No markup in anything a person types: it reaches emails and other people's screens. */
const PLAIN = /^[^<>]*$/;

const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} must be at most ${max} characters`)
    .regex(PLAIN, `${label} can't contain < or >`)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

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

const permissionList = z.array(z.string().max(60)).max(40);

export const idParamsSchema = z.object({ id: z.string().uuid() });

export const tokenParamsSchema = z.object({
  token: z
    .string()
    .trim()
    .regex(/^[a-f0-9]{16,128}$/i, 'This invitation link is not valid'),
});

export const inviteBodySchema = z.object({
  invites: z
    .array(
      z.object({
        email: z.string().trim().max(254),
        role: assignableRole,
        permissions: permissionList.optional().nullable(),
        title: optionalText(80, 'Job title'),
      })
    )
    .min(1, 'Add at least one email address')
    .max(20, 'Invite at most 20 people at a time'),
  message: optionalText(1000, 'Message'),
});

/** The older single-invite body: { email, role } */
export const legacyInviteBodySchema = z.object({
  email: z.string().trim().max(254),
  role: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .pipe(assignableRole)
    .optional(),
});

export const updateSeatBodySchema = z
  .object({
    role: assignableRole.optional(),
    permissions: permissionList.optional().nullable(),
    title: optionalText(80, 'Job title'),
  })
  .refine((b) => b.role !== undefined || b.permissions !== undefined || b.title !== undefined, {
    message: 'Nothing to change',
  });

/** `{ reason? }`; a request with no body at all is fine too. */
export const reasonBodySchema = z.preprocess(
  (v) => v ?? {},
  z.object({
    reason: optionalText(500, 'Reason'),
  })
);

export const transferBodySchema = z.object({
  targetUserId: z.string().uuid(),
  /** The company's name typed again (required by the new team pages) */
  confirmCompanyName: z.string().trim().max(200).optional(),
});

/** The notification settings document (channel switches, digests, quiet hours). */
export const preferencesBodySchema = z.object({
  notificationPreferences: z
    .record(z.string().max(60), z.unknown())
    .refine((v) => JSON.stringify(v).length <= 10_000, 'These settings are too large'),
});

export const invitationsQuerySchema = z.object({
  status: z.enum(['PENDING', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'REVOKED']).optional(),
});

export const membersQuerySchema = z.object({
  former: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export const activityQuerySchema = z.object({
  before: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  action: z
    .string()
    .regex(/^[A-Z_]{3,40}$/)
    .optional(),
  /** One member's or invitation's history */
  seat: z.string().uuid().optional(),
});

/** Block someone by email from asking to join */
export const blockBodySchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address').max(254),
  reason: optionalText(500, 'Reason'),
});

export const usageQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(180).optional(),
});
