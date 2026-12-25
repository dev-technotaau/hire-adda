import { z } from 'zod';
import { skillsList } from './list.schema';
import {
  JobType,
  JobStatus,
  ApplicationStatus,
  WorkMode,
  ShiftType,
  ExperienceLevel,
  EducationLevel,
  SalaryType,
  UrgencyLevel,
  LanguageProficiency,
  NoticePeriodPreference,
  FunctionalArea,
  SpecificDegree,
  GenderPreference,
  DrivingLicenseType,
  PostingVisibility,
  ApplyMethod,
  ScreeningQuestionType,
} from '@prisma/client';
import { CURRENCY_CODES } from '../constants';
import { jobBenefitItemsSchema } from './benefits.schema';

// --- Reusable sub-schemas ---

// The posting forms send bare names ("English") and have no proficiency
// picker, so a name is stored as `{ language }` with no proficiency. Requiring
// one (and objects only) used to reject every job that listed a language.
const languageRequiredSchema = z.preprocess(
  (value) => (typeof value === 'string' ? { language: value.trim() } : value),
  z.object({
    language: z.string().min(1),
    proficiency: z
      .nativeEnum(LanguageProficiency, { error: 'Invalid proficiency level' })
      .optional(),
  })
);

const walkInDetailsSchema = z.object({
  date: z.string().optional(),
  time: z.string().optional(),
  venue: z.string().optional(),
  contactPerson: z.string().optional(),
  contactPhone: z.string().optional(),
});

const screeningQuestionSchema = z.object({
  question: z.string().min(3).max(500),
  questionType: z.nativeEnum(ScreeningQuestionType).default(ScreeningQuestionType.TEXT),
  isRequired: z.boolean().optional().default(false),
  isDealBreaker: z.boolean().optional().default(false),
  options: z.array(z.string()).optional(),
  idealAnswer: z.string().optional(),
  displayOrder: z.number().int().min(0).optional().default(0),
});

const screeningAnswerSchema = z.object({
  questionId: z.string().uuid(),
  answer: z.string().min(1),
});

// --- The job fields and offer of 28 Nov 2026 (docs/benefits-and-job-fields/PLAN.md) ---

const jobFields = {
  // Another name for the role, beside the title ("Backend Developer" for
  // "Senior Software Engineer - Payments"): the facts block, and the match
  // engine (D9)
  role: z.string().trim().max(100, 'The role can be at most 100 characters').optional(),
  // Plain text: the top of the description, the page's meta description and
  // share text (D8)
  summary: z.string().trim().max(600, 'The job summary can be at most 600 characters').optional(),
  // Rich text (JOB_RICH_TEXT)
  keyTechnicalSkills: z.string().optional(),
  preferredSkillsText: z.string().optional(),
  // What this job offers (benefits.schema.ts); jobPerks follows it
  benefitItems: jobBenefitItemsSchema.optional(),
};

// --- Shared enterprise fields ---

const enterpriseFields = {
  // Classification
  functionalArea: z.nativeEnum(FunctionalArea, { error: 'Invalid functional area' }).optional(),

  // Education (UG/PG separation + specific degrees)
  ugRequired: z.nativeEnum(EducationLevel, { error: 'Invalid UG level' }).optional(),
  pgRequired: z.nativeEnum(EducationLevel, { error: 'Invalid PG level' }).optional(),
  specificDegrees: z.array(z.nativeEnum(SpecificDegree)).optional(),
  degreeSpecializations: z.array(z.string()).optional(),
  // Years of passing the job is open to ("2025 and 2026 batch"; STAGE-FEATURES H3)
  eligibleBatches: z
    .array(
      z
        .number({ error: 'Invalid year' })
        .int({ error: 'Invalid year' })
        .min(1990, { error: 'Invalid year' })
        .max(2100, { error: 'Invalid year' })
    )
    .max(12, { error: 'At most 12 batches' })
    .optional(),

  // Compensation
  salaryNegotiable: z.boolean().optional(),

  // Notice period
  noticePeriodPreference: z.array(z.nativeEnum(NoticePeriodPreference)).optional(),

  // Posting identity
  isConfidential: z.boolean().optional(),
  referenceCode: z.string().max(50).optional(),

  // Multi-location
  additionalLocations: z.array(z.string()).optional(),
  accommodationProvided: z.boolean().optional(),

  // Walk-in structured fields
  walkInStartDate: z.string().date().or(z.string().datetime()).optional(),
  walkInEndDate: z.string().date().or(z.string().datetime()).optional(),
  walkInTime: z.string().optional(),
  walkInVenue: z.string().optional(),
  walkInContactPerson: z.string().optional(),
  walkInContactPhone: z.string().optional(),
  walkInInstructions: z.string().optional(),

  // Diversity & Inclusion
  diversityTags: z.array(z.string()).optional(),

  // Compliance & Requirements
  visaSponsorshipAvailable: z.boolean().optional(),
  backgroundCheckRequired: z.boolean().optional(),
  isPwdFriendly: z.boolean().optional(),
  passportRequired: z.boolean().optional(),
  bondDetails: z.string().max(500).optional(),
  drivingLicenseRequired: z
    .nativeEnum(DrivingLicenseType, { error: 'Invalid driving license type' })
    .optional(),

  // Age & Gender
  ageMin: z.number().int().min(18).max(65).optional(),
  ageMax: z.number().int().min(18).max(65).optional(),
  genderPreference: z
    .nativeEnum(GenderPreference, { error: 'Invalid gender preference' })
    .optional(),

  // Posting Control
  postingVisibility: z.nativeEnum(PostingVisibility, { error: 'Invalid visibility' }).optional(),
  applyMethod: z.nativeEnum(ApplyMethod, { error: 'Invalid apply method' }).optional(),
  externalApplyUrl: z.string().url().optional().or(z.literal('')),
  // null turns a draft's schedule off (the edit form's "Schedule for later")
  scheduledPublishAt: z.string().datetime().nullable().optional(),
  // Days instead of dates (job-review.service.ts): how long the job stays
  // live and when applications close, counted from when it goes live. A
  // company that isn't verified picks these, because its job goes live when
  // our team approves it. null on edit: when it expires (deadlineDays).
  liveDays: z.number().int().min(1).max(365).nullable().optional(),
  deadlineDays: z.number().int().min(1).max(365).nullable().optional(),

  // Screening Questions
  screeningQuestions: z.array(screeningQuestionSchema).max(20).optional(),
};

// --- Create job schema ---

export const createJobSchema = z.object({
  body: z
    .object({
      // Core
      title: z.string().min(3).max(200),
      description: z.string().min(10),
      clientCompanyName: z.string().max(200).optional(),
      requirements: z.string().optional(),
      benefits: z.string().optional(),
      keyResponsibilities: z.string().optional(),
      type: z.nativeEnum(JobType).default(JobType.FULL_TIME),
      industry: z.string().optional(),
      department: z.string().optional(),
      roleCategory: z.string().optional(),

      // Location & Work arrangement
      location: z.string().min(1),
      isRemote: z.boolean().optional().default(false),
      workMode: z.nativeEnum(WorkMode, { error: 'Invalid work mode' }).optional(),
      shiftType: z.nativeEnum(ShiftType, { error: 'Invalid shift type' }).optional(),

      // Experience & Education
      experienceMin: z.number().int().min(0).optional().default(0),
      experienceMax: z.number().int().optional(),
      experienceLevel: z
        .nativeEnum(ExperienceLevel, { error: 'Invalid experience level' })
        .optional(),
      educationRequired: z
        .nativeEnum(EducationLevel, { error: 'Invalid education level' })
        .optional(),
      preferredEducationField: z.string().optional(),

      // Compensation (Prisma Decimal fields serialize as strings)
      salaryMin: z.coerce.number().positive().optional(),
      salaryMax: z.coerce.number().positive().optional(),
      currency: z.enum(CURRENCY_CODES).default('INR'),
      salaryType: z.nativeEnum(SalaryType, { error: 'Invalid salary type' }).optional(),
      salaryDisclosed: z.boolean().optional(),
      jobPerks: z.array(z.string()).optional(),

      // Skills
      // REQUIRED on create. Both posting forms already refuse to submit
      // without a skill (the employer wizard's step-3 gate, and the
      // super-admin quick-create's own check), but the schema accepted an
      // empty array — so any other caller could create a job the AI matcher
      // has nothing to match on. This closes that gap; `updateJobSchema`
      // deliberately keeps it optional so partial updates still work, and the
      // clone path bypasses this schema so legacy jobs still duplicate.
      // Each entry split into the skills it holds ("React, TypeScript", a pasted column)
      skillsRequired: skillsList().pipe(
        z.array(z.string()).min(1, 'At least one required skill is needed')
      ),
      niceToHaveSkills: skillsList().optional(),
      certificationsRequired: z.array(z.string()).optional(),
      languagesRequired: z.array(languageRequiredSchema).optional(),

      // Tags & SEO
      tags: z.array(z.string()).optional(),

      // Vacancy & Urgency
      // REQUIRED on create. The column defaults to 1, so an employer hiring
      // for 5 seats who skipped the field silently advertised a single
      // opening — and the auto-close then fired after one hire. Update stays
      // optional so partial edits keep working.
      numberOfOpenings: z.number().int().min(1, 'At least one opening is required'),
      urgencyLevel: z.nativeEnum(UrgencyLevel, { error: 'Invalid urgency level' }).optional(),
      isFeatured: z.boolean().optional(),
      isPremium: z.boolean().optional(),

      // Travel & Relocation
      travelRequired: z.boolean().optional(),
      relocationAssistance: z.boolean().optional(),

      // Application & Interview
      expiresAt: z.string().date().or(z.string().datetime()).optional(),
      applicationDeadline: z.string().date().or(z.string().datetime()).optional(),
      interviewProcess: z.string().optional(),
      isWalkIn: z.boolean().optional(),
      walkInDetails: walkInDetailsSchema.optional(),
      contactPerson: z.string().optional(),
      contactEmail: z.string().email().optional().or(z.literal('')),
      // Internal recruiter mobile — stripped from public payloads by
      // sanitiseJobForPublic. Loose validation: Indian mobiles arrive with and
      // without +91 / spaces, and over-strict input rules here reject valid numbers.
      contactPhone: z.string().max(20).optional().or(z.literal('')),
      // Recruiter's designation, shown with contactPerson as the hiring team.
      contactPersonDesignation: z.string().max(200).optional(),
      // "Call HR / WhatsApp HR" switch — see recruiter-contact.service.
      allowDirectHrContact: z.boolean().optional(),

      // Role, summary, the two skills texts and what the job offers
      ...jobFields,

      // Enterprise features
      ...enterpriseFields,
    })
    .refine((data) => !data.ageMin || !data.ageMax || data.ageMin <= data.ageMax, {
      message: 'Minimum age must be less than or equal to maximum age',
      path: ['ageMax'],
    })
    .refine(
      (data) =>
        data.applyMethod !== 'EXTERNAL_URL' ||
        (data.externalApplyUrl && data.externalApplyUrl.length > 0),
      {
        message: 'External apply URL is required when apply method is EXTERNAL_URL',
        path: ['externalApplyUrl'],
      }
    )
    // Applications by email go to the contact email; without it candidates
    // are told the address is unavailable
    .refine((data) => data.applyMethod !== 'EMAIL' || Boolean(data.contactEmail?.trim()), {
      message: 'A contact email is required when candidates apply by email',
      path: ['contactEmail'],
    })
    // A walk-in job tells candidates where to go
    .refine((data) => data.applyMethod !== 'WALK_IN' || Boolean(data.walkInVenue?.trim()), {
      message: 'A walk-in venue is required when candidates apply by walking in',
      path: ['walkInVenue'],
    }),
});

// --- Update job schema ---

export const updateJobSchema = z.object({
  body: z
    .object({
      // Core
      title: z.string().min(3).max(200).optional(),
      description: z.string().min(10).optional(),
      clientCompanyName: z.string().max(200).optional(),
      requirements: z.string().optional(),
      benefits: z.string().optional(),
      keyResponsibilities: z.string().optional(),
      type: z.nativeEnum(JobType).optional(),
      // Not PAUSED: that is the external jobs engine's soft-hide.
      status: z
        .enum([JobStatus.OPEN, JobStatus.CLOSED, JobStatus.DRAFT, JobStatus.EXPIRED])
        .optional(),
      industry: z.string().optional(),
      department: z.string().optional(),
      roleCategory: z.string().optional(),

      // Location & Work arrangement
      // On the optional dropdowns below, null clears the stored value (the
      // edit forms send it when one is cleared); undefined leaves it as is.
      location: z.string().min(1).optional(),
      isRemote: z.boolean().optional(),
      workMode: z.nativeEnum(WorkMode, { error: 'Invalid work mode' }).nullable().optional(),
      shiftType: z.nativeEnum(ShiftType, { error: 'Invalid shift type' }).nullable().optional(),

      // Experience & Education
      experienceMin: z.number().int().min(0).optional(),
      experienceMax: z.number().int().optional(),
      experienceLevel: z
        .nativeEnum(ExperienceLevel, { error: 'Invalid experience level' })
        .nullable()
        .optional(),
      educationRequired: z
        .nativeEnum(EducationLevel, { error: 'Invalid education level' })
        .nullable()
        .optional(),
      preferredEducationField: z.string().optional(),

      // Compensation (Prisma Decimal fields serialize as strings)
      salaryMin: z.coerce.number().positive().optional(),
      salaryMax: z.coerce.number().positive().optional(),
      // Missing here before, so a currency change on edit was silently dropped.
      currency: z.enum(CURRENCY_CODES).optional(),
      salaryType: z.nativeEnum(SalaryType, { error: 'Invalid salary type' }).nullable().optional(),
      salaryDisclosed: z.boolean().optional(),
      jobPerks: z.array(z.string()).optional(),

      // Skills
      skillsRequired: skillsList().optional(),
      niceToHaveSkills: skillsList().optional(),
      certificationsRequired: z.array(z.string()).optional(),
      languagesRequired: z.array(languageRequiredSchema).optional(),

      // Tags & SEO
      tags: z.array(z.string()).optional(),

      // Vacancy & Urgency
      numberOfOpenings: z.number().int().min(1).optional(),
      urgencyLevel: z
        .nativeEnum(UrgencyLevel, { error: 'Invalid urgency level' })
        .nullable()
        .optional(),
      isFeatured: z.boolean().optional(),
      isPremium: z.boolean().optional(),

      // Travel & Relocation
      travelRequired: z.boolean().optional(),
      relocationAssistance: z.boolean().optional(),

      // Application & Interview
      expiresAt: z.string().date().or(z.string().datetime()).optional(),
      applicationDeadline: z.string().date().or(z.string().datetime()).optional(),
      interviewProcess: z.string().optional(),
      isWalkIn: z.boolean().optional(),
      walkInDetails: walkInDetailsSchema.optional(),
      contactPerson: z.string().optional(),
      contactEmail: z.string().email().optional().or(z.literal('')),
      // Internal recruiter mobile — stripped from public payloads by
      // sanitiseJobForPublic. Loose validation: Indian mobiles arrive with and
      // without +91 / spaces, and over-strict input rules here reject valid numbers.
      contactPhone: z.string().max(20).optional().or(z.literal('')),
      // Recruiter's designation, shown with contactPerson as the hiring team.
      contactPersonDesignation: z.string().max(200).optional(),
      // "Call HR / WhatsApp HR" switch — see recruiter-contact.service.
      allowDirectHrContact: z.boolean().optional(),

      // Role, summary, the two skills texts and what the job offers
      ...jobFields,

      // Enterprise features
      ...enterpriseFields,
      // Their optional dropdowns can be cleared on edit too (see above).
      functionalArea: enterpriseFields.functionalArea.nullable(),
      ugRequired: enterpriseFields.ugRequired.nullable(),
      pgRequired: enterpriseFields.pgRequired.nullable(),
      drivingLicenseRequired: enterpriseFields.drivingLicenseRequired.nullable(),
      genderPreference: enterpriseFields.genderPreference.nullable(),
    })
    .refine((data) => !data.ageMin || !data.ageMax || data.ageMin <= data.ageMax, {
      message: 'Minimum age must be less than or equal to maximum age',
      path: ['ageMax'],
    })
    .refine(
      (data) =>
        data.applyMethod !== 'EXTERNAL_URL' ||
        !data.applyMethod ||
        (data.externalApplyUrl && data.externalApplyUrl.length > 0),
      {
        message: 'External apply URL is required when apply method is EXTERNAL_URL',
        path: ['externalApplyUrl'],
      }
    )
    // As on create, but only for a value the edit sends: a partial update
    // that leaves the email or venue out keeps the saved one.
    .refine(
      (data) =>
        data.applyMethod !== 'EMAIL' ||
        data.contactEmail === undefined ||
        Boolean(data.contactEmail.trim()),
      {
        message: 'A contact email is required when candidates apply by email',
        path: ['contactEmail'],
      }
    )
    .refine(
      (data) =>
        data.applyMethod !== 'WALK_IN' ||
        data.walkInVenue === undefined ||
        Boolean(data.walkInVenue.trim()),
      {
        message: 'A walk-in venue is required when candidates apply by walking in',
        path: ['walkInVenue'],
      }
    ),
});

// --- Super-admin job schemas (post/edit on behalf of a company) ---
// Reuse the EXACT employer body schema (refines included) and just require a
// target `companyId`. `.and()` (not `.extend()`) because the employer body is
// a ZodEffects from its `.refine()` chain and can't be extended directly.
export const superAdminCreateJobSchema = z.object({
  body: createJobSchema.shape.body.and(
    z.object({ companyId: z.string().uuid('A valid companyId is required') })
  ),
});

export const superAdminUpdateJobSchema = z.object({
  // `expectedUpdatedAt` carries the `updatedAt` the client loaded, so a
  // concurrent edit by another admin is caught at write time and refused
  // with 409 instead of silently overwriting their work. Optional because
  // scripted/backfill callers legitimately opt out; when present it MUST
  // match. See utils/optimistic-lock.ts.
  body: updateJobSchema.shape.body.and(
    z.object({ expectedUpdatedAt: z.string().datetime({ offset: true }).optional() })
  ),
  params: z.object({ id: z.string().uuid('Invalid job id') }),
});

// --- Apply with screening answers ---

export const applyToJobSchema = z.object({
  body: z.object({
    coverLetter: z.string().optional(),
    screeningAnswers: z.array(screeningAnswerSchema).optional(),
  }),
});

// --- Save a job ---

/**
 * `saved`: true saves it, false takes it off the list. Without it (or without
 * a body, as pages opened before 22 Dec 2026 ask) it's the other way round
 * from now.
 */
export const saveJobSchema = z.object({
  body: z.object({ saved: z.boolean().optional() }).optional(),
});

// --- Application status update schema ---

export const updateApplicationStatusSchema = z.object({
  body: z.object({
    status: z.nativeEnum(ApplicationStatus, { error: 'Invalid application status' }),
    interviewDate: z.string().date().or(z.string().datetime()).optional(),
    interviewNotes: z.string().max(2000).optional(),
    rejectionReason: z.string().max(2000).optional(),
  }),
});

export type CreateJobInput = z.infer<typeof createJobSchema>['body'];
export type UpdateJobInput = z.infer<typeof updateJobSchema>['body'];

/** Employer records hires made off-platform for a posting (absolute count). */
export const updateOfflineHiresSchema = z.object({
  params: z.object({ id: z.string().uuid('A valid job id is required') }),
  body: z.object({
    offlineHiresCount: z.number().int().min(0, 'Offline hires cannot be negative'),
  }),
});

/** Candidate reveals the HR number on a "Call HR / WhatsApp HR" job. */
export const revealHrContactSchema = z.object({
  params: z.object({ id: z.string().uuid('A valid job id is required') }),
  body: z.object({
    // Which button was pressed; recorded on the reveal log.
    channel: z.enum(['CALL', 'WHATSAPP']),
  }),
});
