/**
 * A candidate's career stage (27 Nov 2026; docs/candidate-career-stage/PLAN.md)
 *
 * The frontend's copy of backend/src/services/career-stage.ts: one meaning of
 * "fresher" for the profile page, the dashboard, onboarding and the resume
 * builder. Both run the same cases
 * (backend/src/services/__tests__/career-stage.fixtures.json), so they can't
 * drift: change one, change the other.
 *
 * - experienceLevel FRESHER is a fresher; any other level is experienced. A
 *   profile without a level is read from its jobs (none, or internships only
 *   and under a year: a fresher) and says so (`set: false`).
 * - The finer stage (a student, a graduate, back after a break) is wording.
 * - A contradiction is reported, never fixed: the candidate answers it.
 */

import { educationTitle } from '@/utils/education';

export type CareerStage = 'FRESHER' | 'EXPERIENCED';
export type CareerStageDetail = 'STUDENT' | 'GRADUATE' | 'EXPERIENCED' | 'RETURNING';
export type CareerStageConflict =
  | 'FRESHER_EMPLOYED'
  | 'FRESHER_WITH_JOB'
  | 'EXPERIENCED_INTERNSHIPS_ONLY';

export interface CareerStageInput {
  experienceLevel?: string | null;
  experienceYears?: number | null;
  totalExperienceMonths?: number | null;
  workStatus?: string | null;
  hasCareerBreak?: boolean | null;
  experience?: unknown;
  education?: unknown;
}

export interface CareerStageView {
  stage: CareerStage;
  detail: CareerStageDetail;
  /** The candidate chose it (false: read from their jobs until they do) */
  set: boolean;
  conflicts: CareerStageConflict[];
  /** The year their latest qualification ends, or is expected to */
  graduationYear: number | null;
  /** A qualification ends after today: still studying */
  studying: boolean;
  internships: number;
  jobs: number;
}

/** An internship, by its type or its title (the word, not "Internal" or "International") */
const INTERNSHIP = /\bintern(?:ship)?\b/i;

const text = (v: unknown): string => (typeof v === 'string' ? v : '');

const entries = (v: unknown): Array<Record<string, unknown>> =>
  Array.isArray(v)
    ? v.filter((e): e is Record<string, unknown> => !!e && typeof e === 'object')
    : [];

/** A work-history entry that is an internship (its type, or its title) */
export function isInternshipEntry(entry: {
  employmentType?: unknown;
  title?: unknown;
  role?: unknown;
}): boolean {
  return INTERNSHIP.test(`${text(entry.employmentType)} ${text(entry.title ?? entry.role)}`);
}

function monthOf(value: unknown): number | null {
  const m = /^(\d{4})(?:-(\d{1,2}))?/.exec(text(value).trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = m[2] ? Number(m[2]) : 6;
  if (year < 1900 || year > 2200 || month < 1 || month > 12) return null;
  return year * 12 + (month - 1);
}

/** When their latest qualification ends, and whether that's still to come */
export function educationTimeline(
  education: unknown,
  now = new Date(),
): { graduationYear: number | null; studying: boolean } {
  const today = now.getUTCFullYear() * 12 + now.getUTCMonth();
  let latest: number | null = null;
  for (const e of entries(education)) {
    const end = monthOf(e.endDate);
    if (end !== null && (latest === null || end > latest)) latest = end;
  }
  return {
    graduationYear: latest === null ? null : Math.floor(latest / 12),
    studying: latest !== null && latest > today,
  };
}

/** The candidate's career stage, how sure it is, and what doesn't fit it */
export function careerStage(input: CareerStageInput, now = new Date()): CareerStageView {
  const work = entries(input.experience);
  const internships = work.filter(isInternshipEntry).length;
  const jobs = work.length - internships;
  const months =
    typeof input.totalExperienceMonths === 'number' && input.totalExperienceMonths > 0
      ? input.totalExperienceMonths
      : Math.round((typeof input.experienceYears === 'number' ? input.experienceYears : 0) * 12);
  const level = text(input.experienceLevel) || null;
  const set = level !== null;
  const stage: CareerStage =
    level === 'FRESHER'
      ? 'FRESHER'
      : level
        ? 'EXPERIENCED'
        : jobs === 0 && months < 12
          ? 'FRESHER'
          : 'EXPERIENCED';
  const { graduationYear, studying } = educationTimeline(input.education, now);
  const detail: CareerStageDetail =
    stage === 'FRESHER'
      ? input.workStatus === 'STUDENT' || studying
        ? 'STUDENT'
        : 'GRADUATE'
      : input.hasCareerBreak
        ? 'RETURNING'
        : 'EXPERIENCED';

  const conflicts: CareerStageConflict[] = [];
  if (set && stage === 'FRESHER' && input.workStatus === 'EMPLOYED') {
    conflicts.push('FRESHER_EMPLOYED');
  }
  if (set && stage === 'FRESHER' && jobs > 0) conflicts.push('FRESHER_WITH_JOB');
  if (set && stage === 'EXPERIENCED' && jobs === 0 && internships > 0 && months < 12) {
    conflicts.push('EXPERIENCED_INTERNSHIPS_ONLY');
  }

  return { stage, detail, set, conflicts, graduationYear, studying, internships, jobs };
}

// ── Wording ──────────────────────────────────────────────────────────

/** "Student or fresher" / "Work experience": the two choices */
export const CAREER_STAGE_CHOICE: Record<CareerStage, { label: string; hint: string }> = {
  FRESHER: {
    label: 'Student or fresher',
    hint: 'Still studying, or looking for my first job. Internships count here.',
  },
  EXPERIENCED: {
    label: 'I have work experience',
    hint: 'I’ve held a job (full-time, part-time or contract).',
  },
};

/** How the stage reads in a line: "Fresher · final year", "Experienced · back after a break" */
export const CAREER_STAGE_DETAIL_LABEL: Record<CareerStageDetail, string> = {
  STUDENT: 'Student',
  GRADUATE: 'Fresher',
  EXPERIENCED: 'Experienced',
  RETURNING: 'Back after a break',
};

/** Work statuses a fresher may hold (no "Employed": that's experience) */
export const FRESHER_WORK_STATUSES = ['STUDENT', 'UNEMPLOYED', 'FREELANCER'] as const;

/** How a fresher's work status reads */
export const FRESHER_WORK_STATUS_LABEL: Record<string, string> = {
  STUDENT: 'Student',
  UNEMPLOYED: 'Graduated, looking for work',
  FREELANCER: 'Freelancing',
};

/** The level to start from when a fresher switches to experienced */
export function levelForExperience(years: number): string {
  if (years < 2) return 'ENTRY';
  if (years < 5) return 'MID';
  if (years < 8) return 'SENIOR';
  if (years < 12) return 'LEAD';
  return 'EXECUTIVE';
}

/** What a candidate card or an employer's view knows (the index adds the counts) */
export interface StageLineInput extends CareerStageInput {
  /** From the candidate index (backend search.service careerStageFields) */
  careerStage?: CareerStage | null;
  graduationYear?: number | null;
  studying?: boolean | null;
  internshipCount?: number | null;
  projectCount?: number | null;
  /** The profile's projects, when there is no count */
  projects?: unknown;
}

const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** The latest qualification (by its end date), as a title: "B.Tech in Computer Science" */
function latestQualification(education: unknown): string | null {
  let best: { title: string; end: number } | null = null;
  for (const e of entries(education)) {
    const title = educationTitle(e as Parameters<typeof educationTitle>[0]);
    if (!title) continue;
    const end = monthOf(e.endDate) ?? -1;
    if (!best || end > best.end) best = { title, end };
  }
  return best?.title ?? null;
}

/**
 * How an employer reads a fresher at a glance (27 Nov 2026): "Fresher ·
 * B.Tech in Computer Science, 2024 · 2 internships · 3 projects", or
 * "Student · B.Com · graduating 2027", in place of "0 yrs exp". Null for an
 * experienced candidate: their years say it.
 */
export function fresherLine(c: StageLineInput, now = new Date()): string | null {
  const fromIndex = c.careerStage ?? null;
  const view = fromIndex ? null : careerStage(c, now);
  const stage = fromIndex ?? view?.stage;
  if (stage !== 'FRESHER') return null;
  const timeline = c.graduationYear === undefined ? educationTimeline(c.education, now) : null;
  const year = c.graduationYear ?? view?.graduationYear ?? timeline?.graduationYear ?? null;
  const studying = c.studying ?? view?.studying ?? timeline?.studying ?? false;
  const internships = c.internshipCount ?? view?.internships ?? 0;
  const projects = c.projectCount ?? (Array.isArray(c.projects) ? c.projects.length : 0);
  const degree = latestQualification(c.education);
  return [
    studying ? 'Student' : 'Fresher',
    studying
      ? [degree, year ? `graduating ${year}` : null].filter(Boolean).join(' · ') || null
      : degree
        ? `${degree}${year ? `, ${year}` : ''}`
        : year
          ? `graduated ${year}`
          : null,
    internships ? count(internships, 'internship') : null,
    projects ? count(projects, 'project') : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** The fresher line's first word, for a small card: "Fresher" or "Student" */
export function fresherShort(c: StageLineInput, now = new Date()): string | null {
  const line = fresherLine(c, now);
  return line ? line.split(' · ')[0] : null;
}
