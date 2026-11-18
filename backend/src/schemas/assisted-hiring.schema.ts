import { z } from 'zod';
import { skillsList } from './list.schema';
import {
  AssistedHiringCallOutcome,
  AssistedHiringProfileFeedback,
  AssistedHiringStatus,
} from '@prisma/client';
import { cleanLine, stripTags } from '../utils/rich-text';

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

export const moreBodySchema = z.object({ note: optBlock(1000) });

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
});

export const createRequestBodySchema = z.object({
  companyId: z.string().uuid('Choose a company'),
  reason: required(block(1000), 'The reason', 5),
  roleTitle: optLine(120),
  requirementText: optBlock(5000),
  validityDays: z.number().int().min(1).max(60).default(7),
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
  candidateUserId: z.string().uuid().nullable().optional(),
  offPlatformCandidateId: z.string().uuid().nullable().optional(),
  offPlatformResumeId: z.string().uuid().nullable().optional(),
  candidateName: optLine(120),
  candidateHeadline: optLine(200),
  candidateExperience: optLine(80),
  candidateLocation: optLine(120),
  candidateSkills: skills.optional(),
  currentCompany: optLine(120),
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

export const reorderBodySchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(20),
});

export const deliverBodySchema = z.object({
  profileIds: z.array(z.string().uuid()).max(20).optional(),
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
});

export const settingsBodySchema = z.record(z.string(), z.unknown());
