/**
 * A candidate's career stage (27 Nov 2026; docs/candidate-career-stage/PLAN.md)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * One meaning of "fresher" for the whole backend. Before this, four places
 * each had their own: the completion score and the resume checkup read the
 * level, the resume layout read the jobs, employer search read the years.
 * The score, the checkup, the layout, the candidate index and the reminders
 * read it here now. The frontend's copy is frontend/src/lib/career-stage.ts;
 * both run the same cases (services/__tests__/career-stage.fixtures.json).
 *
 * - Stored as it always was: experienceLevel FRESHER is a fresher, any other
 *   level is experienced. A profile without a level is read from its jobs
 *   (none, or internships only and under a year of experience: a fresher)
 *   and says so (`set: false`), so the candidate is asked to choose.
 * - The finer stage (a student, a graduate, back after a break) is for the
 *   wording only: nothing else depends on it.
 * - A contradiction is reported, never fixed: the candidate answers it.
 */

export type CareerStage = 'FRESHER' | 'EXPERIENCED';

/** For the wording: who they are within their stage */
export type CareerStageDetail = 'STUDENT' | 'GRADUATE' | 'EXPERIENCED' | 'RETURNING';

/** What the profile says that its stage doesn't fit */
export type CareerStageConflict =
  /** A fresher whose work status is Employed */
  | 'FRESHER_EMPLOYED'
  /** A fresher with a job that isn't an internship in their work history */
  | 'FRESHER_WITH_JOB'
  /** Experienced, with only internships and under a year of experience */
  | 'EXPERIENCED_INTERNSHIPS_ONLY';

export interface CareerStageInput {
  experienceLevel?: string | null;
  experienceYears?: number | null;
  totalExperienceMonths?: number | null;
  workStatus?: string | null;
  hasCareerBreak?: boolean | null;
  /** The work history (CandidateProfile.experience, or a resume's roles) */
  experience?: unknown;
  /** CandidateProfile.education */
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
  /** Entries in their work history that are internships */
  internships: number;
  /** …and the rest (jobs) */
  jobs: number;
}

/**
 * An internship, by its type or its title, as the resume's "Internships"
 * heading reads one too (resume-view). The word itself: until 27 Nov 2026
 * "intern" anywhere matched, so an "Internal Auditor" or an "International
 * Sales Manager" read as an internship.
 */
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

/**
 * A date as a month count (year × 12 + month), from "2026-05", "2026-05-31"
 * or an ISO time. A year alone counts as June, when most courses end.
 */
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
  now = new Date()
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
