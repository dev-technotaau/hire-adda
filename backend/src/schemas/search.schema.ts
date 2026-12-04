import { z } from 'zod';
import {
  WorkMode,
  ShiftType,
  ExperienceLevel,
  EducationLevel,
  CompanyType,
  UrgencyLevel,
  WorkStatus,
  NoticePeriod,
  Gender,
  DisabilityType,
} from '@prisma/client';
import { isEnumPicks } from '../lib/filter-picks';

/** One value of an enum, or a sidebar's several picks of them (lib/filter-picks.ts). */
const enumPicks = (values: Record<string, string>, error: string) =>
  z.string({ error }).refine((raw) => isEnumPicks(raw, values), { error });

// --- Job search schema ---

export const searchJobsSchema = z.object({
  query: z.object({
    // Text search
    keyword: z.string().optional(),

    // Location & Work: the location box's entries, "|"-separated, and the
    // picked ones' place ids aligned with them (services/places)
    location: z.string().max(1000).optional(),
    place: z.string().max(1000).optional(),
    panIndia: z.enum(['true', 'false']).optional(),
    type: z.string().optional(), // JobType as string from query
    isRemote: z.string().optional(), // "true"/"false"
    workMode: enumPicks(WorkMode, 'Invalid work mode').optional(),
    shiftType: enumPicks(ShiftType, 'Invalid shift type').optional(),

    // Industry & Department
    industry: z.string().optional(),
    department: z.string().optional(),

    // Experience & Education
    experience: z.string().optional(), // min experience years
    experienceLevel: enumPicks(ExperienceLevel, 'Invalid experience level').optional(),
    educationRequired: enumPicks(EducationLevel, 'Invalid education level').optional(),

    // Salary
    salaryMin: z.string().optional(),
    salaryMax: z.string().optional(),

    // Company filters (denormalized)
    companyType: enumPicks(CompanyType, 'Invalid company type').optional(),
    companySize: z.string().optional(),

    // Date filters
    postedAfter: z.string().optional(), // ISO date
    postedBefore: z.string().optional(), // ISO date

    // Tags & Urgency
    tags: z.string().optional(), // comma-separated
    urgencyLevel: z.nativeEnum(UrgencyLevel, { error: 'Invalid urgency level' }).optional(),
    isFeatured: z.string().optional(), // "true"/"false"
    isWalkIn: z.string().optional(), // "true"/"false"
    // Career-stage lists (STAGE-FEATURES.md, 27 Nov 2026; services/stage-job-filters.ts)
    fresherFriendly: z.enum(['true', 'false']).optional(),
    atLevel: z
      .string()
      .regex(/^\d{1,2}$/, { error: 'Invalid level' })
      .optional(),
    atMyLevel: z.enum(['true', 'false']).optional(),
    returners: z.enum(['true', 'false']).optional(),
    walkInUpcoming: z.enum(['true', 'false']).optional(),
    noticeWithin: z
      .enum(['IMMEDIATE', 'FIFTEEN_DAYS', 'ONE_MONTH', 'TWO_MONTHS', 'THREE_MONTHS', 'NEGOTIABLE'])
      .optional(),
    noticeMine: z.enum(['true', 'false']).optional(),
    openToMe: z.enum(['true', 'false']).optional(),
    easyApply: z.string().optional(), // "true": jobs that take applications on Hire Adda
    origin: z.enum(['NATIVE', 'EXTERNAL']).optional(),
    // The Company filter: a company's id (one that isn't shown finds nothing)
    employer: z.string().max(64).optional(),
    // Benefits (28 Nov 2026): catalogue keys, comma-separated (unknown ones
    // are dropped); benefitsMine: the signed-in candidate's own list
    benefits: z.string().max(2000).optional(),
    benefitsMine: z.enum(['true', 'false']).optional(),

    // Geo-proximity
    latitude: z.string().optional(), // e.g. "28.6139"
    longitude: z.string().optional(), // e.g. "77.2090"
    radiusKm: z.string().optional(), // e.g. "50"

    // Sorting
    sortBy: z.enum(['relevance', 'date', 'salary', 'distance']).optional(),
    // "false": a signed-in candidate's results without personal ranking
    personalized: z.enum(['true', 'false']).optional(),
    // Candidate Premium's match filters (20 Nov 2026): the lowest match, only
    // jobs they qualify for, jobs one profile step away
    minMatch: z
      .string()
      .regex(/^\d{1,2}$/, { error: 'Invalid match' })
      .optional(),
    qualifyOnly: z.enum(['true', 'false']).optional(),
    oneStep: z.enum(['true', 'false']).optional(),

    // Pagination
    page: z.string().optional(),
    limit: z.string().optional(),
  }),
});

// --- Candidate search schema ---

export const searchCandidatesSchema = z.object({
  query: z.object({
    // Text search
    keyword: z.string().optional(),
    keywordScope: z.enum(['all', 'title', 'skills', 'designation', 'company']).optional(),
    excludeKeywords: z.string().optional(), // comma-separated keywords to exclude

    // Location: the location box's entries, "|"-separated, and the picked
    // ones' place ids aligned with them (services/places)
    location: z.string().max(1000).optional(),
    place: z.string().max(1000).optional(),
    panIndia: z.enum(['true', 'false']).optional(),
    excludeLocation: z.string().optional(), // comma-separated locations to exclude

    // Skills
    skills: z.string().optional(), // comma-separated

    // Experience
    experienceMin: z.string().optional(),
    experienceMax: z.string().optional(),
    // Career stage (27 Nov 2026)
    careerStage: z.enum(['FRESHER', 'EXPERIENCED']).optional(),
    studying: z.enum(['true', 'false']).optional(),
    graduationYearMin: z
      .string()
      .regex(/^\d{4}$/)
      .optional(),
    graduationYearMax: z
      .string()
      .regex(/^\d{4}$/)
      .optional(),

    // Salary
    salaryMin: z.string().optional(),
    salaryMax: z.string().optional(),
    salaryCurrency: z.string().optional(), // INR, USD, etc.
    includeSalaryNotDisclosed: z.string().optional(), // "true"/"false"

    // Status & Availability
    workStatus: z.nativeEnum(WorkStatus, { error: 'Invalid work status' }).optional(),
    noticePeriod: z.nativeEnum(NoticePeriod, { error: 'Invalid notice period' }).optional(),
    servingNoticePeriod: z.string().optional(), // "true"/"false"

    // Demographics
    gender: z.nativeEnum(Gender, { error: 'Invalid gender' }).optional(),
    disabilityType: z.nativeEnum(DisabilityType, { error: 'Invalid disability type' }).optional(),
    ageMin: z.string().optional(),
    ageMax: z.string().optional(),

    // Preferences
    willingToRelocate: z.string().optional(), // "true"/"false"
    preferredWorkMode: z.nativeEnum(WorkMode, { error: 'Invalid work mode' }).optional(),
    preferredJobType: z.string().optional(), // JobType enum value

    // Activity
    lastActiveWithin: z.string().optional(), // "7d", "30d", "90d"

    // Company & Role
    currentCompany: z.string().optional(),
    excludeCompany: z.string().optional(), // comma-separated
    designation: z.string().optional(), // current role
    department: z.string().optional(), // current department

    // Industry & Background
    currentIndustry: z.string().optional(),
    hasCareerBreak: z.string().optional(), // "true"/"false"

    // Verification & Resume
    hasResume: z.string().optional(), // "true"/"false"
    verifiedMobile: z.string().optional(), // "true"/"false"
    verifiedEmail: z.string().optional(), // "true"/"false"
    idVerified: z.string().optional(), // "true": only candidates whose ID check stands

    // Registration & Modification
    registeredAfter: z.string().optional(), // ISO date
    modifiedAfter: z.string().optional(), // ISO date

    // Education & Certifications
    education: z.string().optional(), // degree keyword
    educationLevel: z.enum(['UG', 'PG', 'DOCTORATE']).optional(), // structured degree level
    certifications: z.string().optional(), // certification name

    // Keyword matching
    keywordOperator: z.enum(['and', 'or']).optional(), // AND = mandatory, OR = any match

    // IT Skills (nested)
    itSkill: z.string().optional(), // technology name to search in itSkills

    // Work permit / Visa
    workPermit: z.string().optional(), // country or visa status

    // Geo-proximity
    latitude: z.string().optional(),
    longitude: z.string().optional(),
    radiusKm: z.string().optional(),
    sortBy: z.enum(['relevance', 'distance']).optional(),

    // Pagination
    page: z.string().optional(),
    limit: z.string().optional(),
  }),
});
