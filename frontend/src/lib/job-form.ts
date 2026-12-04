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
import {
  EXPERIENCE_LEVEL_LABELS,
  EXPERIENCE_LEVEL_YEARS,
  experienceLevelsForJobType,
} from '@/constants/enums';
import type {
  CreateJobRequest,
  ScreeningQuestionInput,
  UpdateJobPayload,
  UpdateJobRequest,
} from '@/types/job';
import type { EntitlementSnapshot } from '@/types/entitlement';
import { benefitName, cleanBenefitItems } from '@/lib/benefits-catalog';

/** The job summary's most characters (D8): it doubles as the meta description */
export const JOB_SUMMARY_MAX = 600;

/** The post wizard's input steps, so a problem can open the step that shows it. */
export type JobFormSection = 'basics' | 'description' | 'compensation' | 'skills' | 'screening';

export interface JobFormProblem {
  section: JobFormSection;
  message: string;
  /** The field it's about, when the step shows it further down (to scroll to it) */
  field?: string;
}

/** A check's finding: the message, with the field when it names one. */
type Finding = string | { message: string; field: string } | null;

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
    'role',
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
  description: ['summary', 'description', 'keyTechnicalSkills', 'preferredSkillsText'],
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
    'walkInVenue',
    'contactEmail',
    'contactPhone',
    'contactPersonDesignation',
  ],
  skills: [
    'skillsRequired',
    'languagesRequired',
    'urgencyLevel',
    'applicationDeadline',
    'benefitItems',
  ],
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
  const checks: Array<[JobFormSection, () => Finding]> = [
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
            ['Role', form.role, 100],
            ['Client company', form.clientCompanyName, 200],
            ['Reference code', form.referenceCode, 50],
          ]) ??
          checkNumber('Number of openings', form.numberOfOpenings, { min: 1, int: true }) ??
          checkNumber('Min experience', form.experienceMin, { min: 0, int: true }) ??
          checkNumber('Max experience', form.experienceMax, { min: 0, int: true }) ??
          (form.experienceMin != null &&
          form.experienceMax != null &&
          form.experienceMin > form.experienceMax
            ? 'Min experience must not be more than max experience'
            : null)
        );
      },
    ],
    [
      'description',
      () =>
        form.description !== undefined && plainText(form.description).length < 10
          ? 'Job description must be at least 10 characters'
          : (form.summary ?? '').trim().length > JOB_SUMMARY_MAX
            ? {
                message: `The job summary can be at most ${JOB_SUMMARY_MAX} characters`,
                field: 'summary',
              }
            : null,
    ],
    [
      'compensation',
      () => {
        if (form.salaryMin != null && form.salaryMin <= 0) return 'Min salary must be more than 0';
        if (form.salaryMax != null && form.salaryMax <= 0) return 'Max salary must be more than 0';
        if (form.isWalkIn) {
          if (form.walkInStartDate && !isValidDate(form.walkInStartDate))
            return { message: 'Enter a valid walk-in start date', field: 'walkInStartDate' };
          if (form.walkInEndDate && !isValidDate(form.walkInEndDate))
            return { message: 'Enter a valid walk-in end date', field: 'walkInEndDate' };
        }
        // Applying by walking in needs somewhere to walk in to, and applying
        // by email an address (the job's contact email)
        if (form.applyMethod === 'WALK_IN' && !form.walkInVenue?.trim())
          return {
            message: 'Enter the walk-in venue: candidates apply by walking in',
            field: 'walkInVenue',
          };
        const email = form.contactEmail?.trim();
        if (form.applyMethod === 'EMAIL' && !email)
          return {
            message: 'Enter the contact email: candidates apply by email to it',
            field: 'contactEmail',
          };
        if (email && !isValidEmail(email))
          return { message: 'Enter a valid contact email', field: 'contactEmail' };
        const phoneError = checkLengths([['Contact phone', form.contactPhone, 20]]);
        if (phoneError) return { message: phoneError, field: 'contactPhone' };
        const designationError = checkLengths([
          ['Contact designation', form.contactPersonDesignation, 200],
        ]);
        return designationError
          ? { message: designationError, field: 'contactPersonDesignation' }
          : null;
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
          return {
            message: `Screening question ${badQuestion + 1} must be 3 to 500 characters`,
            field: 'screeningQuestions',
          };
        if (cleanScreeningQuestions(questions).length > 20)
          return { message: 'Add at most 20 screening questions', field: 'screeningQuestions' };
        if (form.applyMethod === 'EXTERNAL_URL') {
          const url = normalizeUrl(form.externalApplyUrl);
          if (!url) return { message: 'Enter the external apply URL', field: 'externalApplyUrl' };
          if (!isValidWebUrl(url))
            return {
              message: 'Enter a valid external apply URL, e.g. https://…',
              field: 'externalApplyUrl',
            };
        }
        if (form.scheduledPublishAt && !isValidDate(form.scheduledPublishAt))
          return { message: 'Enter a valid publish date', field: 'scheduledPublishAt' };
        return null;
      },
    ],
  ];
  for (const [section, check] of checks) {
    if (opts.sections && !opts.sections.includes(section)) continue;
    const finding = check();
    if (finding) {
      return typeof finding === 'string' ? { section, message: finding } : { section, ...finding };
    }
  }
  return null;
}

// ── Locations the plan allows ───────────────────────────────────────────────

/**
 * Over the plan's locations: `count` additional locations when the job may
 * list `maxExtra` (null: no limit). The backend refuses it (402
 * LOCATIONS_LIMIT_EXCEEDED, services/job-credit.ts).
 */
export function extraLocationsProblem(count: number, maxExtra: number | null): string | null {
  if (maxExtra == null || count <= maxExtra) return null;
  return maxExtra === 0
    ? 'Your plan lists a job in one location. Remove the additional locations, or upgrade your plan.'
    : `Your plan allows ${maxExtra} additional location${maxExtra === 1 ? '' : 's'} for this job. Remove ${count - maxExtra}, or upgrade your plan.`;
}

// ── Experience level and years ──────────────────────────────────────────────

export interface ExperienceRange {
  min: number;
  max: number;
}

/**
 * The years a newly chosen level fills in: its usual range, when the range is
 * still empty or is the one a level filled before. A range that was typed
 * stays (null).
 */
export function experienceRangeFor(
  level: string | null | undefined,
  current: { min?: number | null; max?: number | null },
  lastFilled: ExperienceRange | null,
): ExperienceRange | null {
  const range = level ? EXPERIENCE_LEVEL_YEARS[level] : undefined;
  if (!range) return null;
  const min = current.min ?? 0;
  const max = current.max ?? null;
  const empty = min === 0 && max === null;
  const filledBefore = lastFilled !== null && min === lastFilled.min && max === lastFilled.max;
  return empty || filledBefore ? range : null;
}

/**
 * Under the level: the years it usually means, and a warning when the range
 * set is outside them ("Senior" with 0–1 years).
 */
export function experienceLevelHint(
  level: string | null | undefined,
  min: number | null | undefined,
  max: number | null | undefined,
): string | undefined {
  const range = level ? EXPERIENCE_LEVEL_YEARS[level] : undefined;
  if (!level || !range) return undefined;
  const name = EXPERIENCE_LEVEL_LABELS[level] ?? level;
  const usual = `${name} usually means ${range.min}–${range.max} years`;
  const outside = (max != null && max < range.min) || (min != null && min > range.max);
  return outside ? `${usual}; the years set are outside that` : usual;
}

/** The levels a job type takes (an internship: Fresher or Entry); a level saved before stays listed. */
export function experienceLevelOptionsFor(
  type: string | null | undefined,
  current: string | null | undefined,
): { value: string; label: string }[] {
  const keys = experienceLevelsForJobType(type);
  const options = keys.map((value) => ({ value, label: EXPERIENCE_LEVEL_LABELS[value] ?? value }));
  if (current && !keys.includes(current)) {
    options.push({ value: current, label: EXPERIENCE_LEVEL_LABELS[current] ?? current });
  }
  return options;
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
  // A schedule turned off on edit is cleared (null); left out, it would stay
  if (mode === 'update' && form.scheduledPublishAt === '') payload.scheduledPublishAt = null;
  for (const key of CLEARABLE_DROPDOWNS) {
    if ((form[key] as string | undefined) === '')
      payload[key] = mode === 'update' ? null : undefined;
  }
  for (const key of ['type', 'postingVisibility', 'applyMethod', 'currency'] as const) {
    if ((form[key] as string | undefined) === '') payload[key] = undefined;
  }
  if (form.title !== undefined) payload.title = form.title.trim();
  if (form.role !== undefined) payload.role = form.role.trim();
  if (form.summary !== undefined) payload.summary = form.summary.trim();
  // What the job offers (28 Nov 2026): the list as it's stored, and the two
  // switches search reads and the perks' names kept in step with it (the
  // API does the same: services/job-benefits.ts)
  if (form.benefitItems !== undefined) {
    const items = cleanBenefitItems(form.benefitItems, { forJob: true });
    payload.benefitItems = items;
    payload.jobPerks = items.map(benefitName);
    payload.accommodationProvided = items.some((i) => i.key === 'accommodation');
    payload.relocationAssistance = items.some((i) => i.key === 'relocation_assistance');
  }
  if (form.contactEmail !== undefined) payload.contactEmail = form.contactEmail.trim();
  // The work mode decides "remote" (the job search's Remote filter), and a
  // walk-in application shows the walk-in details
  if (form.workMode !== undefined) payload.isRemote = form.workMode === 'REMOTE';
  if (form.applyMethod === 'WALK_IN') payload.isWalkIn = true;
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

// ── Publish schedule and expiry ─────────────────────────────────────────────

const DAY_MS = 24 * 60 * 60 * 1000;

const dayTime = (d: Date) => d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

/**
 * The highest limit the active plans set for a countable feature, as the
 * backend reads it (services/job-credit.ts jobPlanRules). The count is on each
 * entitlement's features (countableLimit), not on snapshot.features. Null: no
 * plan sets a limit.
 */
function planLimitOf(snapshot: EntitlementSnapshot | undefined | null, key: string): number | null {
  const limits = (snapshot?.entitlements ?? [])
    .flatMap((e) => e.features ?? [])
    .filter((f) => f.key === key && f.included && f.countableLimit != null)
    .map((f) => f.countableLimit as number);
  return limits.length > 0 ? Math.max(...limits) : null;
}

/** The longest job validity (feature.job_validity: Free 7 days, Standard 15, Premium 30). */
export function planValidityDaysOf(
  snapshot: EntitlementSnapshot | undefined | null,
): number | null {
  return planLimitOf(snapshot, 'feature.job_validity');
}

/**
 * The locations a job may list, the main one included (feature.job_locations:
 * the Free plan's 1; the paid job plans set none). Null: no limit.
 */
export function planLocationsCapOf(
  snapshot: EntitlementSnapshot | undefined | null,
): number | null {
  return planLimitOf(snapshot, 'feature.job_locations');
}

/**
 * When a job goes live (now, or its scheduled publish time if that's ahead)
 * and the latest expiry the plan allows from then (null: no limit). The
 * plan's validity counts from going live (backend services/job-credit.ts), so
 * a later schedule moves the latest expiry with it.
 */
export function listingWindow(
  scheduledPublishAt: string | null | undefined,
  validityDays: number | null,
  now: number = Date.now(),
): { scheduledFor: Date | null; liveFrom: Date; latestExpiry: Date | null } {
  const parsed = scheduledPublishAt ? new Date(scheduledPublishAt) : null;
  const scheduledFor = parsed && !Number.isNaN(parsed.getTime()) ? parsed : null;
  const liveFrom = scheduledFor && scheduledFor.getTime() > now ? scheduledFor : new Date(now);
  return {
    scheduledFor,
    liveFrom,
    latestExpiry:
      validityDays != null ? new Date(liveFrom.getTime() + validityDays * DAY_MS) : null,
  };
}

/**
 * What's wrong with the publish schedule and the expiry together, for the
 * fields that show it (nothing: no problem):
 * - scheduling on with no time picked, or a time already past;
 * - an application deadline at or before the publish time;
 * - an expiry at or before the publish time, or past the latest allowed
 *   (`limit`: the plan's validity from going live, or the job's paid time).
 */
export function scheduleProblems(
  form: {
    scheduledPublishAt?: string | null;
    expiresAt?: string | null;
    applicationDeadline?: string | null;
  },
  opts: {
    scheduleOn: boolean;
    scheduledFor: Date | null;
    latestExpiry: Date | null;
    limit: { kind: 'plan'; days: number } | { kind: 'paid' } | null;
    now?: number;
  },
): { schedule?: string; expiry?: string } {
  const now = opts.now ?? Date.now();
  const problems: { schedule?: string; expiry?: string } = {};
  const { scheduledFor, latestExpiry } = opts;

  if (opts.scheduleOn && !scheduledFor) {
    problems.schedule = 'Pick when to publish it, or turn scheduling off.';
  } else if (scheduledFor && scheduledFor.getTime() < now - 60_000) {
    problems.schedule =
      'Pick a time in the future, or turn scheduling off to publish it as soon as it is saved.';
  } else if (scheduledFor && form.applicationDeadline) {
    const deadline = new Date(form.applicationDeadline);
    if (!Number.isNaN(deadline.getTime()) && deadline <= scheduledFor) {
      problems.schedule = `The application deadline (${dayTime(deadline)}) comes before this. Publish earlier, or move the deadline later.`;
    }
  }

  const expiry = form.expiresAt ? new Date(form.expiresAt) : null;
  if (expiry && !Number.isNaN(expiry.getTime())) {
    if (scheduledFor && expiry <= scheduledFor) {
      problems.expiry = `Must be after the scheduled publish time (${dayTime(scheduledFor)}).`;
    } else if (latestExpiry) {
      // The picker works in whole days, so the last allowed day counts in full
      const lastDay = new Date(latestExpiry);
      lastDay.setHours(23, 59, 59, 999);
      if (expiry > lastDay) {
        problems.expiry =
          opts.limit?.kind === 'plan'
            ? `Your plan keeps a listing live for up to ${opts.limit.days} days from when it goes live, so the latest is ${dayTime(latestExpiry)}.`
            : `This job's paid time ends ${dayTime(latestExpiry)}, so it can't be later.`;
      }
    }
  }
  return problems;
}

// ── Days instead of dates (a company that isn't verified) ───────────────────

/*
 * A company that isn't verified sends its jobs to our team first, so nobody
 * knows when one goes live: instead of dates, the employer picks days counted
 * from the approval (backend services/job-review.service.ts). It can't
 * schedule either.
 */

/** The live-time choices: common lengths shorter than the plan's validity, and the validity itself. */
export function liveDayOptions(validityDays: number | null): number[] {
  const common = [3, 7, 15, 30, 45, 60, 90];
  if (validityDays == null) return common.filter((d) => d >= 7);
  return [...common.filter((d) => d < validityDays), validityDays];
}

/** Picked by default: as long as the plan allows (30 days when it sets no limit). */
export function defaultLiveDays(validityDays: number | null): number {
  return validityDays ?? 30;
}

/** When applications can close, in days after going live: before the job expires. */
export function deadlineDayOptions(liveDays: number): number[] {
  return [1, 2, 3, 5, 7, 10, 15, 20, 30, 45, 60].filter((d) => d < liveDays);
}

/** "1 day", "15 days" */
export const daysLabel = (days: number) => `${days} day${days === 1 ? '' : 's'}`;

/**
 * A job that goes to our team: the days (the plan's longest by default), not
 * the dates or a schedule, which a draft or template may still hold.
 */
export function forReview<T extends UpdateJobRequest>(form: T, validityDays: number | null): T {
  const out: UpdateJobRequest = { ...form };
  delete out.expiresAt;
  delete out.applicationDeadline;
  delete out.scheduledPublishAt;
  const liveDays = form.liveDays ?? defaultLiveDays(validityDays);
  out.liveDays = liveDays;
  out.deadlineDays =
    form.deadlineDays && form.deadlineDays < liveDays ? form.deadlineDays : undefined;
  return out as T;
}

/** A job that goes live itself: its dates, not days a draft may still hold. */
export function withoutDays<T extends UpdateJobRequest>(form: T): T {
  const out: UpdateJobRequest = { ...form };
  delete out.liveDays;
  delete out.deadlineDays;
  return out as T;
}
