import { EducationLevel, ExperienceLevel, FunctionalArea, JobType, WorkMode } from '@prisma/client';
import type { MappingEngine } from './mapping';

/**
 * Enum fields from the source's own words, through the mapping rules
 * (master §9.6). What no rule matches is left unknown and recorded as
 * "unmapped", so the Review page lists it for a rule to be written; the only
 * fallbacks are explicit words ("Intern" in a title is an internship).
 */

const JOB_TYPES = new Set<string>(Object.values(JobType));
const WORK_MODES = new Set<string>(Object.values(WorkMode));
const LEVELS = new Set<string>(Object.values(ExperienceLevel));
const AREAS = new Set<string>(Object.values(FunctionalArea));

function enumFrom<T extends string>(set: Set<string>, value: unknown): T | null {
  return typeof value === 'string' && set.has(value) ? (value as T) : null;
}

export interface Classification {
  jobType: JobType;
  jobTypeKnown: boolean;
  workMode: WorkMode | null;
  experienceLevelFromSource: ExperienceLevel | null;
  educationRequired: EducationLevel | null;
  functionalArea: FunctionalArea | null;
  department: string | null;
  roleCategory: string | null;
  unmapped: Record<string, string>;
}

const EDUCATION_WORDS: Array<[RegExp, EducationLevel]> = [
  [/\b(ph\.?\s?d|doctorate|doctoral)\b/i, EducationLevel.PHD],
  [/\b(post[-\s]?doc)/i, EducationLevel.POST_DOCTORAL],
  [
    /\b(master'?s?|m\.?\s?tech|mba|m\.?\s?sc|m\.?\s?com|post[-\s]?graduate|pg)\b/i,
    EducationLevel.MASTERS,
  ],
  [
    /\b(bachelor'?s?|b\.?\s?tech|b\.?\s?e\.?|b\.?\s?sc|b\.?\s?com|graduate|degree|undergraduate)\b/i,
    EducationLevel.BACHELORS,
  ],
  [/\b(diploma|iti|polytechnic)\b/i, EducationLevel.DIPLOMA],
  [/\b(12th|xii|higher\s+secondary|intermediate|hsc)\b/i, EducationLevel.TWELFTH],
  [/\b(10th|x\b|ssc|matric(ulation)?)\b/i, EducationLevel.TENTH],
];

/**
 * The functional area, from the job's own title first: a source's labels are
 * often its org chart ("Product Development" over a bank's sales role), and a
 * title says what the job is. A rule may also match the source's category,
 * department or team when the title names nothing.
 */
function matchArea(
  mapping: MappingEngine,
  input: {
    title: string;
    category?: string | null;
    department?: string | null;
    team?: string | null;
  }
) {
  return mapping.matchAny('functionalArea', [
    input.title,
    input.category,
    input.department,
    input.team,
  ]);
}

/** The area alone, for records already normalised (pipeline/reclassify.ts). */
export function functionalAreaOf(
  mapping: MappingEngine,
  input: {
    title: string;
    category?: string | null;
    department?: string | null;
    team?: string | null;
  }
): FunctionalArea | null {
  return enumFrom<FunctionalArea>(AREAS, matchArea(mapping, input)?.target.functionalArea);
}

export function classify(
  mapping: MappingEngine,
  input: {
    title: string;
    employmentType?: string | null;
    workplaceType?: string | null;
    remote?: boolean | null;
    locationTexts: string[];
    experienceLevel?: string | null;
    educationText?: string | null;
    category?: string | null;
    department?: string | null;
    team?: string | null;
  }
): Classification {
  const unmapped: Record<string, string> = {};

  // Job type: the source's employment type, else an explicit word in the title.
  let jobType: JobType | null = null;
  if (input.employmentType) {
    jobType = enumFrom<JobType>(
      JOB_TYPES,
      mapping.match('jobType', input.employmentType)?.target.jobType
    );
    if (!jobType) unmapped.jobType = input.employmentType;
  }
  if (!jobType && /\b(intern|internship|trainee programme)\b/i.test(input.title)) {
    jobType = JobType.INTERNSHIP;
  }
  if (!jobType && /\b(part[-\s]?time)\b/i.test(input.title)) jobType = JobType.PART_TIME;
  if (!jobType && /\b(contract|contractual|freelance)\b/i.test(input.title)) {
    jobType = /freelance/i.test(input.title) ? JobType.FREELANCE : JobType.CONTRACT;
  }

  // Work mode: the source's workplace type, its remote flag, then the place.
  let workMode: WorkMode | null = null;
  if (input.workplaceType && !/^(unspecified|unknown|none|n\/a)$/i.test(input.workplaceType)) {
    workMode = enumFrom<WorkMode>(
      WORK_MODES,
      mapping.match('workMode', input.workplaceType)?.target.workMode
    );
    if (!workMode) unmapped.workMode = input.workplaceType;
  }
  if (!workMode && input.remote === true) workMode = WorkMode.REMOTE;
  if (!workMode) {
    workMode = enumFrom<WorkMode>(
      WORK_MODES,
      mapping.matchAny('workMode', [...input.locationTexts, input.title])?.target.workMode
    );
  }

  // Seniority, from the source's own value only (years decide otherwise).
  let experienceLevelFromSource: ExperienceLevel | null = null;
  if (input.experienceLevel) {
    experienceLevelFromSource = enumFrom<ExperienceLevel>(
      LEVELS,
      mapping.match('experienceLevel', input.experienceLevel)?.target.experienceLevel
    );
    if (!experienceLevelFromSource && !/^not applicable$/i.test(input.experienceLevel)) {
      unmapped.experienceLevel = input.experienceLevel;
    }
  }

  // Education, from the source's education field only.
  let educationRequired: EducationLevel | null = null;
  if (input.educationText) {
    const ruled = mapping.match('education', input.educationText)?.target.education;
    educationRequired =
      typeof ruled === 'string' && (Object.values(EducationLevel) as string[]).includes(ruled)
        ? (ruled as EducationLevel)
        : (EDUCATION_WORDS.find(([re]) => re.test(input.educationText ?? ''))?.[1] ?? null);
  }

  const areaHit = matchArea(mapping, input);
  const functionalArea = enumFrom<FunctionalArea>(AREAS, areaHit?.target.functionalArea);
  if (!functionalArea) {
    const raw = input.category ?? input.department ?? input.team;
    if (raw) unmapped.category = raw;
  }
  const targetDepartment =
    typeof areaHit?.target.department === 'string' ? areaHit.target.department : null;
  const targetRole =
    typeof areaHit?.target.roleCategory === 'string' ? areaHit.target.roleCategory : null;

  return {
    jobType: jobType ?? JobType.FULL_TIME,
    jobTypeKnown: jobType !== null,
    workMode,
    experienceLevelFromSource,
    educationRequired,
    functionalArea,
    department: targetDepartment ?? clean(input.department ?? input.team),
    roleCategory: targetRole ?? clean(input.category),
    unmapped,
  };
}

function clean(value: string | null | undefined): string | null {
  const v = value?.replace(/\s+/g, ' ').trim();
  return v ? v.slice(0, 120) : null;
}
