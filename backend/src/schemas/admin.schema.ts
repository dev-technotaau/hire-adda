import { z } from 'zod';
import { Role } from '@prisma/client';

export const updateUserRoleSchema = z.object({
  body: z.object({
    role: z.enum([Role.CANDIDATE, Role.EMPLOYER, Role.ADMIN]),
  }),
});

export const suspendUserSchema = z.object({
  params: z.object({
    id: z.string().uuid(),
  }),
});

export const analyticsQuerySchema = z.object({
  query: z.object({
    period: z.enum(['week', 'month', 'quarter']).default('month'),
  }),
});

export const auditLogQuerySchema = z.object({
  query: z.object({
    action: z.string().optional(),
    entity: z.string().optional(),
    performedBy: z.string().optional(),
    page: z.string().optional(),
    limit: z.string().optional(),
    startDate: z.string().optional(),
    endDate: z.string().optional(),
  }),
});

export const flagJobSchema = z.object({
  body: z.object({
    reason: z.string().min(1, 'Reason is required'),
  }),
});

// ── Jobs waiting for review (job-review.service.ts) ──

export const jobReviewQueueSchema = z.object({
  query: z.object({
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(50).optional(),
    q: z.string().trim().max(200).optional(),
  }),
});

export const approveJobReviewSchema = z.object({
  params: z.object({ id: z.string().uuid('Invalid job id') }),
  body: z
    .object({
      /** Kept with the decision; the employer isn't shown it */
      note: z.string().trim().max(1000).optional(),
    })
    .optional()
    .default({}),
});

export const rejectJobReviewSchema = z.object({
  params: z.object({ id: z.string().uuid('Invalid job id') }),
  body: z.object({
    /** Shown to the employer, who fixes the job and sends it again */
    reason: z
      .string()
      .trim()
      .min(5, 'Say why it is not approved (at least 5 characters): the employer sees it')
      .max(1000),
  }),
});

export type UpdateUserRoleInput = z.infer<typeof updateUserRoleSchema>['body'];
export type AuditLogQueryInput = z.infer<typeof auditLogQuerySchema>['query'];
