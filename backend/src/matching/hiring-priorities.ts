/**
 * A job's hiring priorities (20 Nov 2026, the employer job plans): what
 * matters most to the employer for one job, in order (people who can join
 * soon, who live close, whose pay expectation fits the budget, more
 * experience, a verified identity, recently active, every must-have skill).
 * The job's applicants by best match, its matched candidates and close fits,
 * and the CV search ranked for it lean toward people who do well on those,
 * the first most. Never the match score: that stays how well the person fits
 * the job, for everyone and on every page (priorities.ts is the candidate's
 * side of the same idea).
 *
 * Pure: no database.
 */
import type { CandidateFeatures, JobFeatures } from './features';
import { NOTICE_DAYS } from './features';
import type { MatchResult } from './score';

export const HIRING_PRIORITIES = [
  'joinSoon',
  'nearby',
  'withinBudget',
  'experienced',
  'verified',
  'recentlyActive',
  'mustHaves',
] as const;
export type HiringPriority = (typeof HIRING_PRIORITIES)[number];

/** How many a job may have. */
export const MAX_HIRING_PRIORITIES = 3;

export const HIRING_PRIORITY_OPTIONS: ReadonlyArray<{
  key: HiringPriority;
  label: string;
  hint: string;
}> = [
  { key: 'joinSoon', label: 'Can join soon', hint: 'Notice periods of a month or less first' },
  { key: 'nearby', label: 'Close to the job', hint: 'People who live or want to work nearby' },
  {
    key: 'withinBudget',
    label: 'Within your budget',
    hint: 'Expected pay within what the job pays',
  },
  { key: 'experienced', label: 'More experience', hint: 'The top of your experience range first' },
  { key: 'verified', label: 'Verified identity', hint: 'People whose ID check stands' },
  { key: 'recentlyActive', label: 'Recently active', hint: 'Profiles updated in the last weeks' },
  {
    key: 'mustHaves',
    label: 'Every must-have skill',
    hint: 'People who list all the skills you ask',
  },
];

/** The points a person may move for the first priority; the next ones count less. */
const PRIORITY_POINTS = 8;
const PRIORITY_WEIGHTS = [1, 0.7, 0.5];

const DAY_MS = 86_400_000;

/** Saved priorities as known keys, each once, at most MAX_HIRING_PRIORITIES. */
export function cleanHiringPriorities(value: unknown): HiringPriority[] {
  if (!Array.isArray(value)) return [];
  const out: HiringPriority[] = [];
  for (const v of value) {
    if (
      typeof v === 'string' &&
      (HIRING_PRIORITIES as readonly string[]).includes(v) &&
      !out.includes(v as HiringPriority)
    ) {
      out.push(v as HiringPriority);
    }
    if (out.length >= MAX_HIRING_PRIORITIES) break;
  }
  return out;
}

/** What the priorities read beside the profile: the identity check, the last profile update. */
export interface HiringExtras {
  /** Their identity check stands (candidate-trust.ts) */
  verified?: boolean;
  /** When the profile was last updated */
  updatedAt?: Date | null;
}

const part = (match: MatchResult, key: string): number | null =>
  match.dimensions.find((d) => d.key === key)?.score ?? null;

/** How well a person does on one priority, −1 (against it) to 1 (just right); 0 unknown. */
export function hiringPriorityValue(
  priority: HiringPriority,
  c: CandidateFeatures,
  job: JobFeatures,
  match: MatchResult,
  extras: HiringExtras = {},
  now = Date.now()
): number {
  switch (priority) {
    case 'joinSoon': {
      const days = c.notice ? NOTICE_DAYS[c.notice] : undefined;
      if (days === undefined) return 0;
      if (days === 0) return 1;
      if (days <= 15) return 0.8;
      if (days <= 30) return 0.5;
      if (days <= 60) return -0.3;
      return days <= 90 ? -0.6 : -0.8;
    }
    case 'nearby': {
      if (job.remote) return 0;
      const s = part(match, 'location');
      return s === null ? 0 : (s - 0.5) * 2;
    }
    case 'withinBudget': {
      const top = job.salaryMax ?? job.salaryMin;
      if (top === null || c.expectedAnnual === null) return 0;
      const ratio = c.expectedAnnual / top;
      if (ratio <= 0.85) return 1;
      if (ratio <= 1) return 0.6;
      if (ratio <= 1.15) return -0.3;
      return -0.8;
    }
    case 'experienced': {
      const y = c.years;
      const min = job.expMin ?? 0;
      const max = job.expMax;
      if (job.expMin === null && max === null) return y >= 5 ? 0.5 : y >= 2 ? 0.2 : -0.2;
      if (y < min) return -0.6;
      if (max === null) return y >= min + 3 ? 1 : 0.4;
      if (y >= max) return 1;
      return y >= (min + max) / 2 ? 0.6 : 0;
    }
    case 'verified':
      return extras.verified ? 1 : -0.2;
    case 'recentlyActive': {
      if (!extras.updatedAt) return 0;
      const days = (now - extras.updatedAt.getTime()) / DAY_MS;
      if (days <= 14) return 1;
      if (days <= 30) return 0.5;
      return days <= 90 ? 0 : -0.5;
    }
    case 'mustHaves': {
      if (!job.skills.length || !c.skills.length) return 0;
      const missing = match.missingSkills.length;
      if (missing === 0) return 1;
      return missing === 1 ? 0 : -0.6;
    }
  }
}

/** The points a person's place moves by for a job's priorities (their score never). */
export function hiringPriorityBoost(
  priorities: readonly HiringPriority[],
  c: CandidateFeatures,
  job: JobFeatures,
  match: MatchResult,
  extras: HiringExtras = {},
  now = Date.now()
): number {
  let points = 0;
  priorities.slice(0, MAX_HIRING_PRIORITIES).forEach((priority, i) => {
    points +=
      PRIORITY_POINTS *
      PRIORITY_WEIGHTS[i] *
      hiringPriorityValue(priority, c, job, match, extras, now);
  });
  return points;
}
