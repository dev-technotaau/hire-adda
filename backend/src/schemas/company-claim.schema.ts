import { z } from 'zod';
import { CompanyClaimRelationship, CompanyClaimRequestStatus } from '@prisma/client';
import { e164Phone, e164PhoneOptional } from './phone.schema';
import { personName } from './name.schema';

/**
 * Company claims: what a claimant sends, what a reviewer decides
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The claim and the information round arrive as multipart forms, so every
 * field is a string there: booleans are "true"/"false" and an empty field is
 * "". The schemas below accept both shapes and normalise them.
 */

/** The states and union territories the company address may be in (as the claim form lists them). */
export const INDIAN_STATES = [
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chhattisgarh',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
  'Chandigarh',
  'Delhi',
  'Jammu & Kashmir',
  'Ladakh',
  'Puducherry',
  'Andaman & Nicobar Islands',
  'Lakshadweep',
  'Dadra & Nagar Haveli and Daman & Diu',
] as const;

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const CIN_REGEX = /^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/;
export const LLPIN_REGEX = /^[A-Z]{3}-[0-9]{4}$/;

/** No markup in anything a person types: it reaches emails and the console. */
const PLAIN = /^[^<>]*$/;

const text = (min: number, max: number, label: string) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .min(min, min <= 1 ? `${label} is required` : `${label} must be at least ${min} characters`)
    .max(max, `${label} must be at most ${max} characters`)
    .regex(PLAIN, `${label} can't contain < or >`);

/** An optional field: "" and whitespace read as not given. */
const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} must be at most ${max} characters`)
    .regex(PLAIN, `${label} can't contain < or >`)
    .optional()
    .transform((v) => (v ? v : undefined));

/** A form boolean: true/false, or "true"/"false" from a multipart form. */
const booleanish = z
  .union([z.boolean(), z.enum(['true', 'false'])])
  .transform((v) => v === true || v === 'true');

const mustAgree = (message: string) => booleanish.refine((v) => v === true, { message });

const upper = (v: unknown) => (typeof v === 'string' ? v.trim().toUpperCase() : v);

const optionalCode = (regex: RegExp, message: string) =>
  z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : upper(v)),
    z.string().regex(regex, message).optional()
  );

const httpUrl = (label: string) =>
  z
    .string()
    .trim()
    .max(300, `${label} must be at most 300 characters`)
    .refine((v) => {
      try {
        const u = new URL(v);
        return u.protocol === 'https:' || u.protocol === 'http:';
      } catch {
        return false;
      }
    }, `${label} must be a full web address, e.g. https://example.com`);

const optionalUrl = (label: string) =>
  z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    httpUrl(label).optional()
  );

// ── The claim ───────────────────────────────────────────────────────────

export const submitClaimBodySchema = z
  .object({
    companyId: z.string().uuid('Pick the company to claim'),

    // You
    firstName: personName('First name'),
    lastName: personName('Last name'),
    email: z
      .string({ error: 'Email is required' })
      .trim()
      .toLowerCase()
      .email('Enter a valid email address')
      .max(254, 'Email must be at most 254 characters'),
    mobileNumber: e164Phone,
    designation: text(2, 100, 'Designation'),
    relationship: z.nativeEnum(CompanyClaimRelationship, {
      error: 'Choose your role at the company',
    }),
    linkedinUrl: optionalUrl('LinkedIn profile').refine(
      (v) => !v || /(^|\.)linkedin\.com$/i.test(new URL(v).hostname),
      'Enter a LinkedIn profile address (linkedin.com/in/…)'
    ),

    // The company
    legalName: text(2, 200, 'Registered company name'),
    hasGst: booleanish,
    gstNumber: optionalCode(GSTIN_REGEX, 'Enter a valid 15-character GSTIN, e.g. 22AAAAA0000A1Z5'),
    noGstReason: optionalText(500, 'Reason'),
    panNumber: z.preprocess(
      upper,
      z
        .string({ error: 'Company PAN is required' })
        .regex(PAN_REGEX, 'Enter a valid PAN, e.g. AAAAA1234A')
    ),
    cinNumber: optionalCode(CIN_REGEX, 'Enter a valid 21-character CIN'),
    llpinNumber: optionalCode(LLPIN_REGEX, 'Enter a valid LLPIN, e.g. AAB-1234'),
    website: optionalUrl('Company website'),
    addressLine1: text(3, 200, 'Address'),
    addressLine2: optionalText(200, 'Address line 2'),
    city: text(2, 100, 'City'),
    state: z.enum(INDIAN_STATES, { error: 'Choose the state' }),
    pincode: z
      .string({ error: 'PIN code is required' })
      .trim()
      .regex(/^[1-9][0-9]{5}$/, 'Enter a valid 6-digit PIN code'),
    message: optionalText(2000, 'Message'),

    declaration: mustAgree('Confirm that you are authorised to act for the company'),
    acceptTerms: mustAgree('Agree to the Terms of Service and Privacy Policy'),
  })
  .superRefine((v, ctx) => {
    if (v.hasGst && !v.gstNumber) {
      ctx.addIssue({ code: 'custom', path: ['gstNumber'], message: 'GSTIN is required' });
    }
    if (!v.hasGst && (!v.noGstReason || v.noGstReason.length < 10)) {
      ctx.addIssue({
        code: 'custom',
        path: ['noGstReason'],
        message: 'Tell us why the company has no GST registration (at least 10 characters)',
      });
    }
    // Characters 3–12 of a GSTIN are the holder's PAN.
    if (v.hasGst && v.gstNumber && v.gstNumber.slice(2, 12) !== v.panNumber) {
      ctx.addIssue({
        code: 'custom',
        path: ['panNumber'],
        message: "The PAN doesn't match the one inside the GSTIN",
      });
    }
  })
  .transform((v) => ({
    ...v,
    gstNumber: v.hasGst ? v.gstNumber : undefined,
    noGstReason: v.hasGst ? undefined : v.noGstReason,
  }));

export type SubmitClaimInput = z.infer<typeof submitClaimBodySchema>;

// ── Links the claimant receives ─────────────────────────────────────────

export const claimTokenParamsSchema = z.object({
  token: z
    .string()
    .regex(/^[a-f0-9]{64}$/, 'This link is invalid')
    .length(64, 'This link is invalid'),
});

/** The information round: text answers by item id (documents arrive as files). */
export const infoResponseBodySchema = z.object({
  responses: z
    .preprocess(
      (v) => {
        if (typeof v !== 'string') return v ?? {};
        if (v.trim() === '') return {};
        try {
          return JSON.parse(v);
        } catch {
          return null;
        }
      },
      z.record(
        z.string().max(40),
        z
          .string()
          .trim()
          .max(2000, 'An answer must be at most 2000 characters')
          .regex(PLAIN, "An answer can't contain < or >")
      )
    )
    .default({}),
});

export const startOnboardingBodySchema = z.object({
  firstName: personName('First name'),
  lastName: personName('Last name'),
  email: z
    .string({ error: 'Email is required' })
    .trim()
    .toLowerCase()
    .email('Enter a valid email address')
    .max(254, 'Email must be at most 254 characters'),
  mobileNumber: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    e164PhoneOptional
  ),
  password: z
    .string({ error: 'Password is required' })
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password must be at most 128 characters'),
  acceptTerms: mustAgree('You must agree to terms'),
});

export type StartOnboardingInput = z.infer<typeof startOnboardingBodySchema>;

export const verifyOnboardingBodySchema = z.object({
  otp: z
    .string({ error: 'Enter the code' })
    .trim()
    .regex(/^[0-9]{4,8}$/, 'Enter the code from the email'),
});

// ── Reviewers ───────────────────────────────────────────────────────────

const STATUS_LIST = z.preprocess(
  (v) => (typeof v === 'string' ? v.split(',').filter(Boolean) : v),
  z.array(z.nativeEnum(CompanyClaimRequestStatus)).max(10)
);

export const listClaimsQuerySchema = z.object({
  status: STATUS_LIST.optional(),
  subject: z.enum(['UNCLAIMED_PROFILE', 'REGISTERED_ACCOUNT']).optional(),
  q: z.string().trim().max(200).optional(),
  companyId: z.string().uuid().optional(),
  sort: z.enum(['oldest', 'newest']).default('oldest'),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export type ListClaimsQuery = z.infer<typeof listClaimsQuerySchema>;

export const claimIdParamsSchema = z.object({ id: z.string().uuid() });

export const claimDocumentParamsSchema = z.object({
  id: z.string().uuid(),
  documentId: z.string().uuid(),
});

const requestedItemSchema = z.object({
  type: z.enum(['DOCUMENT', 'TEXT']),
  label: text(3, 120, 'What you need'),
  hint: optionalText(300, 'Hint'),
});

export const decideClaimBodySchema = z.discriminatedUnion('decision', [
  z.object({
    decision: z.literal('APPROVE'),
    /** Shown to the claimant in the approval email (optional) */
    message: optionalText(1000, 'Message'),
    /** A registered company: revoke its current team seats and invites */
    removeTeamMembers: z.boolean().default(true),
    note: optionalText(2000, 'Internal note'),
    /** Approve although the GST registry says the GSTIN was never issued or isn't active */
    registryOverride: z.boolean().default(false),
    /** Why (kept in the claim's history) */
    registryOverrideNote: optionalText(1000, 'Why you approve anyway'),
  }),
  z.object({
    decision: z.literal('REJECT'),
    message: text(10, 1000, 'The reason'),
    note: optionalText(2000, 'Internal note'),
  }),
  z.object({
    decision: z.literal('REQUEST_INFO'),
    message: text(10, 1000, 'The message'),
    items: z
      .array(requestedItemSchema)
      .min(1, 'Ask for at least one thing')
      .max(10, 'Ask for at most 10 things'),
    note: optionalText(2000, 'Internal note'),
  }),
]);

export type DecideClaimInput = z.infer<typeof decideClaimBodySchema>;

export const claimNoteBodySchema = z.object({
  note: text(2, 2000, 'The note'),
});
