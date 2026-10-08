/**
 * Rules and payload shaping shared by the job forms (the employer post wizard
 * and the employer and admin edit forms), matching the API's job schema
 * (backend/src/schemas/job.schema.ts).
 *
 * The forms used to check only a few required fields, so a mistake such as an
 * age of 16, a blank screening question or a cleared dropdown came back as a
 * bare "Validation failed". `findJobFormProblem` names it on the form, and
 * `buildJobPayload` sends every value in the shape the API takes.
 */
import {
  checkLengths,
  checkNumber,
  isValidDate,
  isValidEmail,
  isValidWebUrl,
  normalizeUrl,
} from '@/lib/form-fields';
import type {
  CreateJobRequest,
  ScreeningQuestionInput,
  UpdateJobPayload,
  UpdateJobRequest,
} from '@/types/job';

/** The post wizard's input steps, so a problem can open the step that shows it. */
export type JobFormSection = 'basics' | 'description' | 'compensation' | 'skills' | 'screening';

export interface JobFormProblem {
  section: JobFormSection;
  message: string;
}

/**
 * Optional dropdowns that can be cleared. On edit a cleared one is sent as
 * null, which clears the stored value; a new job just leaves it out. Job type,
 * visibility and apply method always have a value, so those can't be cleared.
 */
const CLEARABLE_DROPDOWNS = [
  'workMode',
  'shiftType',
  'experienceLevel',
  'educationRequired',
  'salaryType',
  'urgencyLevel',
  'functionalArea',
  'ugRequired',
  'pgRequired',
  'drivingLicenseRequired',
  'genderPreference',
] as const;

/** Picker dates: local "yyyy-MM-ddTHH:mm" in the form, ISO timestamps for the API. */
const DATE_FIELDS = [
  'applicationDeadline',
  'expiresAt',
  'walkInStartDate',
  'walkInEndDate',
  'scheduledPublishAt',
] as const;

/** The fields with API rules each wizard step shows. */
const SECTION_FIELDS: Record<JobFormSection, readonly string[]> = {
  basics: [
    'title',
    'clientCompanyName',
    'type',
    'experienceLevel',
    'experienceMin',
    'experienceMax',
    'numberOfOpenings',
    'educationRequired',
    'specificDegrees',
    'functionalArea',
    'referenceCode',
    'ugRequired',
    'pgRequired',
  ],
  description: ['description'],
  compensation: [
    'salaryMin',
    'salaryMax',
    'salaryType',
    'currency',
    'location',
    'workMode',
    'shiftType',
    'walkInStartDate',
    'walkInEndDate',
    'contactEmail',
    'contactPhone',
    'contactPersonDesignation',
  ],
  skills: ['skillsRequired', 'languagesRequired', 'urgencyLevel', 'applicationDeadline'],
  screening: [
    'ageMin',
    'ageMax',
    'genderPreference',
    'drivingLicenseRequired',
    'bondDetails',
    'screeningQuestions',
    'postingVisibility',
    'applyMethod',
    'externalApplyUrl',
    'scheduledPublishAt',
    'expiresAt',
  ],
};

/** The wizard step showing a field the API refused, e.g. "screeningQuestions.0.question". */
export function jobFieldSection(field: string): JobFormSection | null {
  const root = field.split('.')[0];
  const sections = Object.keys(SECTION_FIELDS) as JobFormSection[];
  return sections.find((section) => SECTION_FIELDS[section].includes(root)) ?? null;
}

/** The text of a rich-text value. An emptied editor still holds "<p></p>". */
function plainText(html: string | undefined): string {
  return (html ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .trim();
}

/** Screening questions without unused (blank) ones, numbered in order. */
export function cleanScreeningQuestions(
  questions: ScreeningQuestionInput[] | undefined,
): ScreeningQuestionInput[] {
  return (questions ?? [])
    .filter((q) => q.question?.trim())
    .map((q, i) => ({
      ...q,
      question: q.question.trim(),
      questionType: q.questionType || 'TEXT',
      displayOrder: i,
    }));
}

/**
 * The first value the API would refuse, with the wizard step that shows it.
 * Required fields stay with each form's own checks; these are the API's
 * format and range rules. `requireOpenings` is for a new job, which the API
 * refuses without a number of openings.
 */
export function findJobFormProblem(
  form: UpdateJobRequest,
  opts: { sections?: readonly JobFormSection[]; requireOpenings?: boolean } = {},
): JobFormProblem | null {
  const checks: Array<[JobFormSection, () => string | null]> = [
    [
      'basics',
      () => {
        const title = form.title?.trim();
        if (title !== undefined && (title.length < 3 || title.length > 200))
          return 'Job title must be 3 to 200 characters';
        if (opts.requireOpenings && form.numberOfOpenings == null)
          return 'Number of openings is required';
        return (
          checkLengths([
            ['Client company', form.clientCompanyName, 200],
            ['Reference code', form.referenceCode, 50],
          ]) ??
          checkNumber('Number of openings', form.numberOfOpenings, { min: 1, int: true }) ??
          checkNumber('Min experience', form.experienceMin, { min: 0, int: true }) ??
          checkNumber('Max experience', form.experienceMax, { min: 0, int: true })
        );
      },
    ],
    [
      'description',
      () =>
        form.description !== undefined && plainText(form.description).length < 10
          ? 'Job description must be at least 10 characters'
          : null,
    ],
    [
      'compensation',
      () => {
        if (form.salaryMin != null && form.salaryMin <= 0) return 'Min salary must be more than 0';
        if (form.salaryMax != null && form.salaryMax <= 0) return 'Max salary must be more than 0';
        if (form.isWalkIn) {
          if (form.walkInStartDate && !isValidDate(form.walkInStartDate))
            return 'Enter a valid walk-in start date';
          if (form.walkInEndDate && !isValidDate(form.walkInEndDate))
            return 'Enter a valid walk-in end date';
        }
        const email = form.contactEmail?.trim();
        if (email && !isValidEmail(email)) return 'Enter a valid contact email';
        return checkLengths([
          ['Contact phone', form.contactPhone, 20],
          ['Contact designation', form.contactPersonDesignation, 200],
        ]);
      },
    ],
    [
      'screening',
      () => {
        const ageError =
          checkNumber('Min age', form.ageMin, { min: 18, max: 65, int: true }) ??
          checkNumber('Max age', form.ageMax, { min: 18, max: 65, int: true });
        if (ageError) return ageError;
        if (form.ageMin && form.ageMax && form.ageMin > form.ageMax)
          return 'Min age must not be more than max age';
        const bondError = checkLengths([
          ['Bond / service agreement details', form.bondDetails, 500],
        ]);
        if (bondError) return bondError;
        // Blank questions are dropped on save; any other must be 3-500 characters.
        const questions = form.screeningQuestions ?? [];
        const badQuestion = questions.findIndex((q) => {
          const text = q.question?.trim() ?? '';
          return text !== '' && (text.length < 3 || text.length > 500);
        });
        if (badQuestion >= 0)
          return `Screening question ${badQuestion + 1} must be 3 to 500 characters`;
        if (cleanScreeningQuestions(questions).length > 20)
          return 'Add at most 20 screening questions';
        if (form.applyMethod === 'EXTERNAL_URL') {
          const url = normalizeUrl(form.externalApplyUrl);
          if (!url) return 'Enter the external apply URL';
          if (!isValidWebUrl(url)) return 'Enter a valid external apply URL, e.g. https://…';
        }
        if (form.scheduledPublishAt && !isValidDate(form.scheduledPublishAt))
          return 'Enter a valid publish date';
        return null;
      },
    ],
  ];
  for (const [section, check] of checks) {
    if (opts.sections && !opts.sections.includes(section)) continue;
    const message = check();
    if (message) return { section, message };
  }
  return null;
}

/** A picker's local "yyyy-MM-ddTHH:mm" (or a date) as the ISO timestamp the API wants. */
export function toIsoTimestamp(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/**
 * An ISO timestamp from the API as the local "yyyy-MM-ddTHH:mm" a date-time
 * picker edits. Cutting the ISO string instead (`slice(0, 16)`) gave the UTC
 * clock time, which the picker then read as local, so each save moved the
 * date by the timezone offset.
 */
export function toLocalDateTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * The form as the API takes it:
 * - dates as ISO timestamps (the pickers give local time with no zone, which
 *   the API refuses),
 * - a cleared dropdown as null on edit (clearing it) or left out on a new job,
 * - the external apply URL only with that apply method, with https:// added,
 * - blank screening questions dropped (on edit an empty list removes them all).
 */
export function buildJobPayload(form: CreateJobRequest, mode: 'create'): CreateJobRequest;
export function buildJobPayload(form: UpdateJobRequest, mode: 'update'): UpdateJobPayload;
export function buildJobPayload(
  form: UpdateJobRequest,
  mode: 'create' | 'update',
): UpdateJobPayload {
  const payload: UpdateJobPayload = { ...form };
  for (const key of DATE_FIELDS) payload[key] = toIsoTimestamp(form[key]);
  for (const key of CLEARABLE_DROPDOWNS) {
    if ((form[key] as string | undefined) === '')
      payload[key] = mode === 'update' ? null : undefined;
  }
  for (const key of ['type', 'postingVisibility', 'applyMethod', 'currency'] as const) {
    if ((form[key] as string | undefined) === '') payload[key] = undefined;
  }
  if (form.title !== undefined) payload.title = form.title.trim();
  if (form.contactEmail !== undefined) payload.contactEmail = form.contactEmail.trim();
  payload.externalApplyUrl =
    form.applyMethod === 'EXTERNAL_URL'
      ? normalizeUrl(form.externalApplyUrl)
      : mode === 'update'
        ? ''
        : undefined;
  if (form.screeningQuestions !== undefined) {
    const questions = cleanScreeningQuestions(form.screeningQuestions);
    payload.screeningQuestions = questions.length > 0 || mode === 'update' ? questions : undefined;
  }
  return payload;
}
