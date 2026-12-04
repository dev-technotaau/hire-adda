import type { CreateJobRequest } from '@/types/job';
import type { JobDraftCoachFields } from '@/types/match';

/** A number the form holds (a number, a numeric string, or empty) as the API takes it. */
function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * The job form's matching fields, as the job coach reads a job being written
 * (20 Nov 2026; POST /recommendations/employer/job-coach). The post and edit
 * forms share it; `jobId` on an edit, so that job's plan counts.
 */
export function coachFieldsFromForm(
  form: Partial<CreateJobRequest>,
  jobId?: string,
): JobDraftCoachFields {
  return {
    ...(jobId ? { jobId } : {}),
    title: (form.title ?? '').trim(),
    // Another name for the role, read as the title (D9, 28 Nov 2026)
    role: form.role?.trim().slice(0, 100) || null,
    roleCategory: form.roleCategory || null,
    department: form.department || null,
    skillsRequired: (form.skillsRequired ?? []).filter(Boolean).slice(0, 50),
    niceToHaveSkills: (form.niceToHaveSkills ?? []).filter(Boolean).slice(0, 50),
    location: form.location || null,
    additionalLocations: (form.additionalLocations ?? []).filter(Boolean).slice(0, 30),
    workMode: form.workMode || null,
    experienceMin: num(form.experienceMin),
    experienceMax: num(form.experienceMax),
    experienceLevel: form.experienceLevel || null,
    salaryMin: num(form.salaryMin),
    salaryMax: num(form.salaryMax),
    salaryType: form.salaryType || null,
    salaryDisclosed: form.salaryDisclosed ?? null,
    currency: form.currency || null,
    type: form.type || null,
    functionalArea: form.functionalArea || null,
    industry: form.industry || null,
    educationRequired: form.educationRequired || null,
    specificDegrees: (form.specificDegrees ?? []).slice(0, 30),
    shiftType: form.shiftType || null,
    noticePeriodPreference: (form.noticePeriodPreference ?? []).slice(0, 10),
    languagesRequired: (form.languagesRequired ?? [])
      .filter(Boolean)
      .slice(0, 20)
      .map((language) => ({ language })),
    drivingLicenseRequired: form.drivingLicenseRequired || null,
  };
}
