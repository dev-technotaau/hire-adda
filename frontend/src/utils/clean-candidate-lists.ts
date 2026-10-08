/**
 * The candidate's list fields (experience, education, certifications…)
 * shaped to what the profile API accepts (backend/src/schemas/candidate.schema.ts),
 * for the onboarding wizard's save.
 *
 * Most of these lists are filled only by the resume parser, with no wizard
 * step to correct them, so a value the API would refuse is dropped here
 * rather than failing the whole save. Rows missing what the API requires (a
 * certification without a name, an untouched "Add" row) are left out. Each
 * function gives undefined for an empty list, as the wizard sent before.
 */
import type {
  AwardEntry,
  CertificationEntry,
  CourseCompletionEntry,
  EducationEntry,
  ExperienceEntry,
  ITSkillEntry,
  LanguageEntry,
  MembershipEntry,
  PatentEntry,
  PublicationEntry,
  ReferenceEntry,
  SkillWithProficiency,
  TestScoreEntry,
  VolunteerEntry,
} from '@/types/candidate';
import {
  cleanEmail,
  cleanEnum,
  cleanNumber,
  cleanRows,
  cleanStrings,
  cleanText,
  cleanUrl,
} from '@/lib/form-fields';

const SKILL_LEVELS = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED', 'EXPERT'] as const;
const LANGUAGE_LEVELS = ['BASIC', 'INTERMEDIATE', 'FLUENT', 'NATIVE'] as const;
const EDUCATION_LEVELS = [
  'TENTH',
  'TWELFTH',
  'DIPLOMA',
  'BACHELORS',
  'MASTERS',
  'PHD',
  'POST_DOCTORAL',
] as const;
const GRADE_TYPES = ['PERCENTAGE', 'CGPA', 'GPA'] as const;
const COURSE_TYPES = ['FULL_TIME', 'PART_TIME', 'DISTANCE', 'CORRESPONDENCE'] as const;
const PATENT_STATUSES = ['FILED', 'PUBLISHED', 'GRANTED'] as const;

/** A text field the API requires: a string, even an empty one. */
const str = (value: unknown): string => (typeof value === 'string' ? value : '');

export const cleanExperience = (rows: readonly ExperienceEntry[]) =>
  cleanRows(rows, (r) =>
    cleanText(r.company) || cleanText(r.role)
      ? {
          ...r,
          company: str(r.company),
          role: str(r.role),
          startDate: str(r.startDate),
          keyAchievements: cleanStrings(r.keyAchievements),
          teamSize: cleanNumber(r.teamSize, { min: 0 }),
          annualCtc: cleanNumber(r.annualCtc, { min: 0 }),
        }
      : null,
  );

export const cleanEducation = (rows: readonly EducationEntry[]) =>
  cleanRows(rows, (r) =>
    cleanText(r.institution) || cleanText(r.degree)
      ? {
          ...r,
          institution: str(r.institution),
          degree: str(r.degree),
          educationLevel: cleanEnum(r.educationLevel, EDUCATION_LEVELS),
          gradeType: cleanEnum(r.gradeType, GRADE_TYPES),
          courseType: cleanEnum(r.courseType, COURSE_TYPES),
        }
      : null,
  );

export const cleanSkillsWithProficiency = (rows: readonly SkillWithProficiency[]) =>
  cleanRows(rows, (r) =>
    cleanText(r.skill)
      ? {
          ...r,
          proficiency: cleanEnum(r.proficiency, SKILL_LEVELS) ?? 'INTERMEDIATE',
          yearsOfExperience: cleanNumber(r.yearsOfExperience, { min: 0 }),
        }
      : null,
  );

export const cleanItSkills = (rows: readonly ITSkillEntry[]) =>
  cleanRows(rows, (r) =>
    cleanText(r.technology)
      ? {
          ...r,
          experienceYears: cleanNumber(r.experienceYears, { min: 0 }),
          proficiency: cleanEnum(r.proficiency, SKILL_LEVELS),
        }
      : null,
  );

export const cleanLanguages = (rows: readonly LanguageEntry[]) =>
  cleanRows(rows, (r) =>
    cleanText(r.language)
      ? { ...r, proficiency: cleanEnum(r.proficiency, LANGUAGE_LEVELS) ?? 'INTERMEDIATE' }
      : null,
  );

export const cleanCertifications = (rows: readonly CertificationEntry[]) =>
  cleanRows(rows, (r) => (cleanText(r.name) ? r : null));

export const cleanAwards = (rows: readonly AwardEntry[]) =>
  cleanRows(rows, (r) => (cleanText(r.title) ? r : null));

export const cleanCourses = (rows: readonly CourseCompletionEntry[]) =>
  cleanRows(rows, (r) => (cleanText(r.name) ? { ...r, url: cleanUrl(r.url) } : null));

export const cleanTestScores = (rows: readonly TestScoreEntry[]) =>
  cleanRows(rows, (r) =>
    cleanText(r.testName)
      ? { ...r, score: str(r.score), description: cleanText(r.description, 500) }
      : null,
  );

export const cleanPublications = (rows: readonly PublicationEntry[]) =>
  cleanRows(rows, (r) =>
    cleanText(r.title)
      ? { ...r, url: cleanUrl(r.url), description: cleanText(r.description, 1000) }
      : null,
  );

export const cleanPatents = (rows: readonly PatentEntry[]) =>
  cleanRows(rows, (r) =>
    cleanText(r.title)
      ? {
          ...r,
          status: cleanEnum(r.status, PATENT_STATUSES),
          url: cleanUrl(r.url),
          description: cleanText(r.description, 1000),
        }
      : null,
  );

export const cleanVolunteering = (rows: readonly VolunteerEntry[]) =>
  cleanRows(rows, (r) =>
    cleanText(r.organization) || cleanText(r.role)
      ? {
          ...r,
          organization: str(r.organization),
          role: str(r.role),
          description: cleanText(r.description, 1000),
        }
      : null,
  );

export const cleanMemberships = (rows: readonly MembershipEntry[]) =>
  cleanRows(rows, (r) =>
    cleanText(r.organization) ? { ...r, description: cleanText(r.description, 500) } : null,
  );

export const cleanReferences = (rows: readonly ReferenceEntry[]) =>
  cleanRows(rows, (r) => (cleanText(r.name) ? { ...r, email: cleanEmail(r.email) } : null));
