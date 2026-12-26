import { z } from 'zod';
import {
  CompanyIdentityBlockAction,
  CompanyIdentityBlockType,
  CompanyIdentityCaseKind,
  CompanyIdentityCaseSource,
  CompanyIdentityCaseStatus,
  IntegritySeverity,
  TeamRole,
} from '@prisma/client';
import { REPORT_REASONS } from '../services/company-integrity.service';

/** No markup in anything a person types: it reaches emails and the console. */
const PLAIN = /^[^<>]*$/;

const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} must be at most ${max} characters`)
    .regex(PLAIN, `${label} can't contain < or >`)
    .optional()
    .transform((v) => (v ? v : undefined));

const requiredText = (min: number, max: number, label: string) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .min(min, `${label} must be at least ${min} characters`)
    .max(max, `${label} must be at most ${max} characters`)
    .regex(PLAIN, `${label} can't contain < or >`);

export const idParamsSchema = z.object({ id: z.string().uuid() });

// ── Public and employer ─────────────────────────────────────────────────

/** Registration's first step: is this company already on Hire Adda? */
export const identityCheckBodySchema = z.object({
  companyName: z.string().trim().min(2).max(200),
  email: z.string().trim().toLowerCase().email().max(254).optional(),
  website: z.string().trim().max(300).optional(),
});

export const reportCompanyBodySchema = z.object({
  companyId: z.string().uuid('Pick the company to report'),
  reason: z.enum(REPORT_REASONS, { error: 'Choose a reason' }),
  message: optionalText(2000, 'Details'),
  /** Signed-out reporters: where we send the receipt */
  email: z.string().trim().toLowerCase().email('Enter a valid email address').max(254).optional(),
  name: optionalText(100, 'Name'),
});

export const createJoinRequestBodySchema = z.object({
  companyId: z.string().uuid(),
  message: optionalText(500, 'Message'),
  /** Their job title at the company */
  title: optionalText(80, 'Job title'),
});

export const decideJoinRequestBodySchema = z.object({
  decision: z.enum(['APPROVE', 'DECLINE', 'BLOCK']),
  role: z
    .enum([
      TeamRole.ADMIN,
      TeamRole.RECRUITER,
      TeamRole.HIRING_MANAGER,
      TeamRole.BILLING_MANAGER,
      TeamRole.VIEWER,
    ])
    .optional(),
  /** The seat's exact permissions (config/team-permissions.ts); the role's preset when absent */
  permissions: z.array(z.string().max(60)).max(40).optional(),
  title: optionalText(80, 'Job title'),
  note: optionalText(500, 'Note'),
});

export const ownerAlertResponseBodySchema = z.object({
  response: z.enum(['NOT_US', 'KNOWN']),
  message: optionalText(1000, 'Message'),
});

// ── Reviewers ───────────────────────────────────────────────────────────

const csv = <T extends z.ZodTypeAny>(item: T) =>
  z.preprocess(
    (v) => (typeof v === 'string' ? v.split(',').filter(Boolean) : v),
    z.array(item).max(10)
  );

export const listCasesQuerySchema = z.object({
  status: csv(z.nativeEnum(CompanyIdentityCaseStatus)).optional(),
  severity: csv(z.nativeEnum(IntegritySeverity)).optional(),
  kind: csv(z.nativeEnum(CompanyIdentityCaseKind)).optional(),
  source: csv(z.nativeEnum(CompanyIdentityCaseSource)).optional(),
  q: z.string().trim().max(200).optional(),
  companyId: z.string().uuid().optional(),
  sort: z.enum(['newest', 'oldest', 'severity']).default('severity'),
  /** Cases about the same companies as one row (the console since 26 Dec 2026) */
  grouped: z
    .enum(['0', '1'])
    .optional()
    .transform((v) => v === '1'),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  // Every size the console's pager offers
  limit: z.coerce.number().int().min(1).max(200).default(25),
});

export type ListCasesQuery = z.infer<typeof listCasesQuerySchema>;

export const createCaseBodySchema = z.object({
  subjectCompanyId: z.string().uuid(),
  matchedCompanyId: z.string().uuid().optional(),
  kind: z.nativeEnum(CompanyIdentityCaseKind),
  severity: z.nativeEnum(IntegritySeverity),
  note: requiredText(5, 2000, 'The note'),
});

export const caseDecisionBodySchema = z.object({
  action: z.enum(['DISMISS', 'RESOLVE']),
  resolution: z
    .enum(['NOT_DUPLICATE', 'RENAMED', 'JOINED_TEAM', 'VERIFIED_DISTINCT', 'REMOVED', 'OTHER'])
    .optional(),
  note: optionalText(2000, 'Note'),
});

export const caseNoteBodySchema = z.object({ note: requiredText(2, 2000, 'The note') });

export const caseSeverityBodySchema = z.object({ severity: z.nativeEnum(IntegritySeverity) });

export const restrictBodySchema = z.object({
  /** Shown to the employer */
  reason: requiredText(10, 1000, 'The reason'),
  revokeBadge: z.boolean().default(false),
});

export const optionalNoteBodySchema = z.object({ note: optionalText(2000, 'Note') });

export const suspendOwnerBodySchema = z.object({ reason: requiredText(5, 1000, 'The reason') });

export const mergeCaseBodySchema = z.object({
  attachJobs: z.boolean().default(false),
  note: optionalText(1000, 'Note'),
});

export const blockFromCaseBodySchema = z.object({
  types: z
    .array(z.enum(['GSTIN', 'PAN', 'CIN', 'LLPIN', 'DOMAIN', 'EMAIL']))
    .min(1, 'Choose what to block')
    .max(6),
  reason: requiredText(5, 500, 'The reason'),
  expiresAt: z.coerce.date().optional(),
});

export const listBlocksQuerySchema = z.object({
  type: z.nativeEnum(CompanyIdentityBlockType).optional(),
  q: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const addBlockBodySchema = z.object({
  type: z.nativeEnum(CompanyIdentityBlockType),
  value: z.string().trim().min(2).max(300),
  action: z.nativeEnum(CompanyIdentityBlockAction).default('BLOCK'),
  reason: requiredText(5, 500, 'The reason'),
  expiresAt: z.coerce.date().optional(),
});

export const matchesQuerySchema = z.object({
  status: csv(z.enum(['OPEN', 'MERGED', 'DISMISSED'])).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const registryCheckBodySchema = z.object({
  gstin: z.string().trim().min(15).max(20),
  force: z.boolean().default(false),
  businessName: z.string().trim().max(200).optional(),
});
