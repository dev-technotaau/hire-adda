import { z } from 'zod';
import { skillsList } from './list.schema';
import {
  AssistedHiringCallOutcome,
  AssistedHiringProfileFeedback,
  AssistedHiringStatus,
} from '@prisma/client';
import { cleanLine, stripTags } from '../utils/rich-text';
import {
  CTC_BAND_KEYS,
  EMPLOYMENT_TYPES,
  LEVELS,
  MAX_COMMITTED_PROFILES,
  MAX_ROLES,
  MAX_VACANCIES,
  SCREENING_STEPS,
  WORK_MODES,
} from '../services/assisted-hiring-roles';

/**
 * Assisted Hiring (/api/v1/assisted-hiring, /api/v1/super-admin/assisted-hiring).
 *
 * Bodies with free text arrive as one multipart `payload` field
 * (middleware/multipart-json), which the global sanitiser never sees, so
 * every text here goes through `cleanLine` (one line) or `stripTags`
 * (several lines): tags removed, entities decoded, whitespace tidied and
 * capped. Nothing is ever rendered as HTML; emails escape it again.
 */

/** One line of plain text, at most `max` characters. */
const line = (max: number) =>
  z
    .string()
    .max(max * 4)
    .transform((v) => cleanLine(v, max));

/** Several lines of plain text, at most `max` characters. */
const block = (max: number) =>
  z
    .string()
    .max(max * 4)
    .transform((v) =>
      stripTags(v)
        .replace(/\r\n?/g, '\n')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
        .slice(0, max)
    );

const optLine = (max: number) => line(max).nullable().optional();
const optBlock = (max: number) => block(max).nullable().optional();

const required = (schema: z.ZodType<string>, what: string, min = 1) =>
  schema.refine((v) => v.length >= min, { message: `${what} must be at least ${min} characters` });

const phone = z
  .string()
  .trim()
  .max(20)
  .regex(/^[+0-9 ()-]{7,20}$/, 'Enter a valid phone number');

const httpsUrl = z
  .string()
  .trim()
  .max(500)
  .url('Enter a full link, starting with https://')
  .refine((v) => /^https:\/\//i.test(v), { message: 'Use an https:// link' });

// Each entry split into the skills it holds first ("React, TypeScript")
const skills = skillsList().pipe(z.array(line(60)).max(30, 'Add at most 30 skills'));

export const requestIdParamsSchema = z.object({ id: z.string().uuid() });
export const profileParamsSchema = z.object({
  id: z.string().uuid(),
  profileId: z.string().uuid(),
});
export const staffProfileParamsSchema = z.object({ profileId: z.string().uuid() });
export const roleParamsSchema = z.object({ id: z.string().uuid(), roleId: z.string().uuid() });

// ── A role (27 Nov 2026: a request hires for one or more) ─────────────

/** Lakh a year (the column holds up to 9,999.99) */
const lakh = z.number().min(0).max(9999.99).nullable().optional();

/** A calendar day ("2026-12-15"), as midnight in India */
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date')
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, 'Choose a date')
  .transform((v) => new Date(`${v}T00:00:00+05:30`))
  .nullable()
  .optional();

/** What the employer writes about a role (the team may write it too) */
const roleBriefShape = {
  title: optLine(160),
  requirementText: optBlock(5000),
  mustHaveSkills: skills.optional(),
  niceToHaveSkills: skills.optional(),
  education: optLine(300),
  experienceMin: z.number().int().min(0).max(50).nullable().optional(),
  experienceMax: z.number().int().min(0).max(60).nullable().optional(),
  locations: z.array(line(120)).max(10, 'Add at most 10 locations').optional(),
  workMode: z.enum(WORK_MODES).nullable().optional(),
  employmentType: z.enum(EMPLOYMENT_TYPES).nullable().optional(),
  noticePeriod: optLine(60),
  ctcMin: lakh,
  ctcMax: lakh,
  joinBy: day,
  notes: optBlock(2000),
};

/** What was sold for a role: only the team changes it */
const roleTermsShape = {
  vacancies: z.number().int().min(1).max(MAX_VACANCIES).optional(),
  level: z.enum(LEVELS).nullable().optional(),
  ctcBand: z.enum(CTC_BAND_KEYS).nullable().optional(),
  profilesCommitted: z.number().int().min(1).max(MAX_COMMITTED_PROFILES).optional(),
};

const rangesInOrder = (v: {
  experienceMin?: number | null;
  experienceMax?: number | null;
  ctcMin?: number | null;
  ctcMax?: number | null;
}) =>
  (v.experienceMin == null || v.experienceMax == null || v.experienceMin <= v.experienceMax) &&
  (v.ctcMin == null || v.ctcMax == null || v.ctcMin <= v.ctcMax);

const RANGE_MESSAGE = {
  message: 'The lower figure must not be more than the higher one',
  path: ['experienceMax'],
};

/** The employer's brief for one role */
export const roleBriefBodySchema = z.object(roleBriefShape).refine(rangesInOrder, RANGE_MESSAGE);

/** The team's changes to a role: its brief and what was sold */
export const staffRoleBodySchema = z
  .object({ ...roleBriefShape, ...roleTermsShape })
  .refine(rangesInOrder, RANGE_MESSAGE);

/** A new role (the team adds one, or opens a request with its roles) */
const newRoleObject = z.object({
  ...roleBriefShape,
  ...roleTermsShape,
  title: required(line(160), 'The role', 2),
  vacancies: z.number().int().min(1).max(MAX_VACANCIES).default(1),
});
export const newRoleBodySchema = newRoleObject.refine(rangesInOrder, RANGE_MESSAGE);

// ── The employer ──────────────────────────────────────────────────────

export const requirementBodySchema = z.object({
  roleTitle: optLine(120),
  requirementText: optBlock(5000),
  preferredSkills: skills.optional(),
  preferredLocation: optLine(120),
  budgetRange: optLine(80),
  noticePeriod: optLine(60),
  contactPhone: phone
    .nullable()
    .optional()
    .or(z.literal('').transform(() => null)),
});

export const callPreferencesBodySchema = z.object({
  times: z
    .array(
      z
        .string()
        .datetime({ offset: true })
        .transform((v) => new Date(v))
    )
    .max(3, 'Suggest up to three times'),
  note: optBlock(500),
});

export const messageBodySchema = z.object({
  body: required(block(4000), 'The message'),
});

export const feedbackBodySchema = z.object({
  status: z.nativeEnum(AssistedHiringProfileFeedback).nullable(),
  note: optBlock(1000),
});

export const moreBodySchema = z.object({
  /** The role to have more for (needed when the request has more than one) */
  roleId: z.string().uuid().optional(),
  note: optBlock(1000),
});

/** Which delivered candidates an export holds: one role's, or all */
export const exportQuerySchema = z.object({
  roleId: z.string().uuid().optional(),
  // Past 100 CVs the ZIP comes in parts (27 Nov 2026)
  part: z.coerce.number().int().min(1).max(100).optional(),
});

export const closeBodySchema = z.object({
  rating: z.number().int().min(1).max(5).nullable().optional(),
  feedback: optBlock(2000),
});

export const rateBodySchema = z.object({
  rating: z.number().int().min(1, 'Choose 1 to 5 stars').max(5),
  feedback: optBlock(2000),
});

// ── Hire Adda's team ──────────────────────────────────────────────────

export const queueQuerySchema = z.object({
  status: z.nativeEnum(AssistedHiringStatus).optional(),
  view: z.enum(['open', 'mine', 'unclaimed', 'overdue', 'due_soon', 'closed', 'all']).optional(),
  assignee: z.string().uuid().optional(),
  q: z.string().trim().max(120).optional(),
  sort: z.enum(['priority', 'newest', 'oldest', 'expiry']).optional(),
  page: z.coerce.number().int().min(1).max(100_000).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const searchQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  suggest: z.enum(['true', 'false']).optional(),
  /** Suggest for one role (27 Nov 2026) */
  roleId: z.string().uuid().optional(),
});

export const createRequestBodySchema = z.object({
  companyId: z.string().uuid('Choose a company'),
  reason: required(block(1000), 'The reason', 5),
  roleTitle: optLine(120),
  requirementText: optBlock(5000),
  /** The roles (27 Nov 2026); without them, one role from the title and text above */
  roles: z
    .array(newRoleObject.refine(rangesInOrder, RANGE_MESSAGE))
    .max(MAX_ROLES, `Add at most ${MAX_ROLES} roles`)
    .optional(),
  /** Left out: the default in Settings (5 days since 27 Nov 2026; 7 before) */
  validityDays: z.number().int().min(1).max(60).optional(),
  assignToMe: z.boolean().default(true),
});

export const assignBodySchema = z.object({
  assigneeId: z.string().uuid().nullable(),
  note: optBlock(500),
});

export const scheduleCallBodySchema = z.object({
  callAt: z
    .string()
    .datetime({ offset: true, message: 'Choose the date and time' })
    .transform((v) => new Date(v)),
  durationMinutes: z.number().int().min(10).max(180).default(30),
  meetingLink: httpsUrl
    .nullable()
    .optional()
    .or(z.literal('').transform(() => null)),
  note: optBlock(2000),
});

export const callOutcomeBodySchema = z.object({
  outcome: z.nativeEnum(AssistedHiringCallOutcome),
  summary: optBlock(4000),
});

export const profileBodySchema = z.object({
  /** The role it is put forward for (needed when the request has more than one) */
  roleId: z.string().uuid().nullable().optional(),
  candidateUserId: z.string().uuid().nullable().optional(),
  offPlatformCandidateId: z.string().uuid().nullable().optional(),
  offPlatformResumeId: z.string().uuid().nullable().optional(),
  candidateName: optLine(120),
  candidateHeadline: optLine(200),
  candidateExperience: optLine(80),
  candidateLocation: optLine(120),
  candidateSkills: skills.optional(),
  /** Highest qualification ("B.Tech, IIT Delhi, 2019") */
  qualification: optLine(300),
  /** What the team did with the candidate (27 Nov 2026) */
  screeningSteps: z.array(z.enum(SCREENING_STEPS)).max(SCREENING_STEPS.length).optional(),
  currentCompany: optLine(120),
  currentCtc: optLine(80),
  expectedCtc: optLine(80),
  noticePeriod: optLine(60),
  candidateEmail: z
    .string()
    .trim()
    .toLowerCase()
    .email('Enter a valid email')
    .max(254)
    .nullable()
    .optional()
    .or(z.literal('').transform(() => null)),
  candidatePhone: phone
    .nullable()
    .optional()
    .or(z.literal('').transform(() => null)),
  resumeUrl: httpsUrl
    .nullable()
    .optional()
    .or(z.literal('').transform(() => null)),
  notes: optBlock(2000),
});

// A request's shortlist may run to hundreds across its roles (27 Nov 2026: 20)
export const reorderBodySchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(500),
});

export const deliverBodySchema = z.object({
  profileIds: z.array(z.string().uuid()).max(500).optional(),
  message: optBlock(4000),
});

export const completeBodySchema = z.object({ note: optBlock(1000) });

export const cancelBodySchema = z.object({
  reason: required(block(1000), 'The reason', 5),
});

export const extendBodySchema = z.object({
  days: z.number().int().min(1).max(60),
  reason: required(block(1000), 'The reason', 5),
});

export const noteBodySchema = z.object({
  body: required(block(4000), 'The note'),
});

export const jobPostBodySchema = z.object({
  jobPostId: z.string().uuid().nullable(),
  /** The role it is for (27 Nov 2026); the request's when it has one role */
  roleId: z.string().uuid().nullable().optional(),
});

export const settingsBodySchema = z.record(z.string(), z.unknown());

/** The most an Assisted Hiring budget can be: ₹100 crore */
export const MAX_BUDGET_RUPEES = 1_000_000_000;

/**
 * The Assisted Hiring quote's budget for the service (3 Dec 2026): an amount
 * in whole rupees as typed ("25000", "25,000", "₹25,000"), kept as "₹25,000".
 * Words aren't an amount. The CV Enterprise quote's budget stays a range in
 * words ("₹50k - ₹2 lakh"), as routes/quote.routes.ts contactSchema takes it.
 */
export const rupeeBudgetSchema = z
  .string()
  .trim()
  .max(40)
  .refine(
    (v) => v === '' || /^₹?\s*\d[\d,\s]*$/.test(v),
    'Enter the budget as an amount in rupees, like 25,000'
  )
  .transform((v) => v.replace(/\D/g, ''))
  .refine(
    (digits) => digits === '' || (Number(digits) >= 1 && Number(digits) <= MAX_BUDGET_RUPEES),
    'Enter a budget up to ₹100 crore'
  )
  .transform((digits) => (digits === '' ? undefined : `₹${Number(digits).toLocaleString('en-IN')}`))
  .optional();
