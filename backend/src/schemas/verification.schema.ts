import { z } from 'zod';
import { VerificationDocumentKind, VerificationType, VerificationStatus } from '@prisma/client';

/**
 * The request's details. A multipart form (the document rides along) sends
 * them as a JSON string; a JSON client sends an object. Either becomes an
 * object. Until Oct 2026 the string failed this schema, so no GST request
 * could be submitted at all: the form always sends the GSTIN this way.
 */
const submissionData = z.preprocess(
  (value) => {
    if (typeof value !== 'string') return value;
    if (!value.trim()) return undefined;
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  },
  z
    .record(z.string(), z.unknown(), { error: 'Invalid verification details' })
    .refine((v) => JSON.stringify(v).length <= 8000, 'The details are too long')
    .optional()
);

/** No markup in anything a person types: it reaches emails and the console. */
const plain = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^<>]*$/, 'Remove < and > characters');

const idParams = z.object({ id: z.string().uuid() });

export const requestVerificationSchema = z.object({
  body: z.object({
    type: z.nativeEnum(VerificationType, { error: 'Invalid verification type' }),
    data: submissionData,
  }),
});

export const resubmitVerificationSchema = z.object({
  body: z.object({ data: submissionData }),
  params: idParams,
});

/**
 * Company integrity on approval: the reviewer checked that a company held for
 * an identity check is the business it says it is, which matching unclaimed
 * pages to merge into it, and (over a GST registry red flag) why they
 * approve anyway.
 */
const integrityApproval = {
  integrityConfirmed: z.boolean().optional(),
  mergeUnclaimedIds: z.array(z.string().uuid()).max(10).optional(),
  registryOverride: z.boolean().optional(),
  registryOverrideNote: z.string().trim().max(1000).optional(),
};

export const reviewVerificationSchema = z.object({
  body: z.object({
    status: z.nativeEnum(VerificationStatus, { error: 'Invalid verification status' }),
    comments: z.string().max(2000).optional(),
    ...integrityApproval,
  }),
  params: idParams,
});

export const escalateVerificationSchema = z.object({
  body: z.object({
    reason: z.string().min(1).max(2000),
  }),
  params: idParams,
});

export const revokeVerificationSchema = z.object({
  body: z.object({
    reason: z.string().trim().min(5, 'Give a reason (at least 5 characters)').max(2000),
  }),
  params: idParams,
});

export const revokeCompanyVerificationSchema = z.object({
  body: z.object({
    reason: z.string().trim().min(5, 'Give a reason (at least 5 characters)').max(2000),
  }),
  params: z.object({ userId: z.string().uuid() }),
});

export const verificationIdSchema = z.object({ params: idParams });

const companyParams = z.object({ companyId: z.string().uuid() });

/** A super admin re-checks a verified company's GSTIN with the registry (a paid lookup). */
export const gstRecheckRegistrySchema = z.object({ params: companyParams });

/** A super admin records a GSTIN re-check done by hand on the GST portal. */
export const gstRecheckManualSchema = z.object({
  params: companyParams,
  body: z.object({
    status: z.enum(['ACTIVE', 'CANCELLED', 'SUSPENDED', 'NOT_FOUND', 'OTHER'], {
      error: 'Choose what the GST portal says',
    }),
    note: z
      .string()
      .trim()
      .max(1000)
      .regex(/^[^<>]*$/, 'Remove < and > characters')
      .optional(),
  }),
});

/** A request's document; `kind` opens one of a company's papers instead. */
export const verificationDocumentSchema = z.object({
  params: idParams,
  query: z.object({
    kind: z.nativeEnum(VerificationDocumentKind, { error: 'Unknown document' }).optional(),
  }),
});

export const setSlaDeadlineSchema = z.object({
  body: z.object({
    deadline: z
      .string()
      .min(1, 'Deadline is required')
      .refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid deadline'),
  }),
  params: idParams,
});

export const setApprovalChainSchema = z.object({
  body: z.object({
    chain: z
      .array(
        z.object({
          level: z.number().int().min(1).max(10),
          approverId: z.string().uuid(),
        })
      )
      .min(1, 'Approval chain is required')
      .max(10),
  }),
  params: idParams,
});

export const approveAtLevelSchema = z.object({
  body: z.object({ comments: z.string().max(2000).optional(), ...integrityApproval }),
  params: idParams,
});

export const employmentContactSchema = z.object({
  body: z.object({
    contactName: plain(200),
    contactEmail: z.string().trim().email('Enter a valid email address').max(200),
    companyName: plain(200),
    candidateName: plain(200),
    employmentPeriod: plain(100),
    role: plain(200),
  }),
  params: idParams,
});

export const employmentResponseSchema = z.object({
  body: z.object({
    action: z.enum(['confirm', 'deny'], { error: 'Action must be confirm or deny' }),
    comments: z.string().max(2000).optional(),
  }),
  params: z.object({ token: z.string().regex(/^[a-f0-9]{64}$/i, 'Invalid verification link') }),
});

export const listVerificationsSchema = z.object({
  query: z.object({
    type: z.string().optional(),
    status: z.string().optional(),
    priority: z.string().optional(),
    subject: z.string().optional(),
    search: z.string().max(100).optional(),
    overdue: z.string().optional(),
    page: z.string().optional(),
    limit: z.string().optional(),
  }),
});
