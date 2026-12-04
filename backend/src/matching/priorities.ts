/**
 * A candidate's priorities (20 Nov 2026, Candidate Premium): what matters
 * most to them, in order (better pay, remote work, close to them, a step up,
 * using their skills, the newest jobs, easy apply). Their recommendations
 * and their search's best-match order lean toward jobs that do well on
 * those, the first most. Never the match score: that stays how well the job
 * fits their profile, on every page and for every employer.
 *
 * Pure: no database.
 */
import type { CandidateFeatures, JobFeatures } from './features';
import type { MatchResult } from './score';

export const MATCH_PRIORITIES = [
  'pay',
  'remote',
  'nearby',
  'growth',
  'skills',
  'fresh',
  'easyApply',
] as const;
export type MatchPriority = (typeof MATCH_PRIORITIES)[number];

/** How many a candidate may pick. */
export const MAX_PRIORITIES = 3;

/**
 * The benefits that matter to them (28 Nov 2026, D12): not one of the three
 * they pick, but one more whenever they've marked any in their Preferences.
 * Jobs offering more of them move up a little; a job that lists none isn't
 * pushed down for it (most jobs list no benefits).
 */
export const BENEFITS_PRIORITY = 'benefits' as const;
export type RankingPriority = MatchPriority | typeof BENEFITS_PRIORITY;
const BENEFITS_WEIGHT = 0.6;

/** How much of a candidate's benefits a job offers, 0 (none) to 1 (all) */
export function benefitsValue(job: JobFeatures, c: CandidateFeatures): number {
  const wanted = c.preferredBenefits ?? [];
  if (!wanted.length || !job.benefitKeys?.length) return 0;
  const offered = new Set(job.benefitKeys);
  const hits = wanted.filter((key) => offered.has(key)).length;
  // Half of them is most of the way: a job seldom offers every one
  return Math.min(1, hits / Math.max(1, Math.min(wanted.length, 4)));
}

export const PRIORITY_OPTIONS: ReadonlyArray<{ key: MatchPriority; label: string; hint: string }> =
  [
    { key: 'pay', label: 'Better pay', hint: 'Jobs that pay what you expect, or more' },
    { key: 'remote', label: 'Remote work', hint: 'Remote jobs first, then hybrid' },
    { key: 'nearby', label: 'Close to me', hint: 'Jobs in or near the places you want' },
    { key: 'growth', label: 'A step up', hint: 'Roles asking a little more experience than yours' },
    { key: 'skills', label: 'Use my skills', hint: 'Jobs asking for the skills you have' },
    { key: 'fresh', label: 'Newest jobs', hint: 'Jobs posted in the last few days' },
    { key: 'easyApply', label: 'Easy apply', hint: 'Jobs you apply to here, in one step' },
  ];

/** The points a job may move for the first priority; the next ones count less. */
const PRIORITY_POINTS = 8;
const PRIORITY_WEIGHTS = [1, 0.7, 0.5];

/** Saved priorities as known keys, each once, at most MAX_PRIORITIES. */
export function cleanPriorities(value: unknown): MatchPriority[] {
  if (!Array.isArray(value)) return [];
  const out: MatchPriority[] = [];
  for (const v of value) {
    if (
      typeof v === 'string' &&
      (MATCH_PRIORITIES as readonly string[]).includes(v) &&
      !out.includes(v as MatchPriority)
    ) {
      out.push(v as MatchPriority);
    }
    if (out.length >= MAX_PRIORITIES) break;
  }
  return out;
}

const part = (match: MatchResult, key: string): number | null =>
  match.dimensions.find((d) => d.key === key)?.score ?? null;

/** How well a job does on one priority, −1 (against it) to 1 (just right); 0 unknown. */
export function priorityValue(
  priority: MatchPriority,
  job: JobFeatures,
  match: MatchResult,
  c: CandidateFeatures,
  now = Date.now()
): number {
  switch (priority) {
    case 'pay': {
      const s = part(match, 'salary');
      if (s === null) return 0;
      const top = job.salaryMax ?? job.salaryMin;
      const more =
        c.expectedAnnual !== null && top !== null && top >= 1.2 * c.expectedAnnual ? 0.4 : 0;
      return Math.min(1, (s - 0.5) * 2 + more);
    }
    case 'remote':
      if (job.remote || job.workMode === 'REMOTE') return 1;
      if (job.workMode === 'HYBRID') return 0.5;
      return job.workMode === 'ON_SITE' ? -0.6 : 0;
    case 'nearby': {
      const s = part(match, 'location');
      return s === null ? 0 : (s - 0.5) * 2;
    }
    case 'growth': {
      if (job.expMin === null) return 0;
      const y = c.years;
      if (job.expMin > y && job.expMin <= y + 2.5) return 1;
      if (job.expMin >= y - 1 && job.expMin <= y) return 0.3;
      if (job.expMin < y - 3) return -0.6;
      return job.expMin > y + 2.5 ? -0.3 : 0;
    }
    case 'skills': {
      const s = part(match, 'skills');
      return s === null ? 0 : (s - 0.5) * 2;
    }
    case 'fresh': {
      if (!job.postedAt) return 0;
      const days = (now - job.postedAt.getTime()) / 86_400_000;
      if (days <= 2) return 1;
      if (days <= 7) return 0.6;
      if (days <= 14) return 0.2;
      return days <= 30 ? -0.1 : -0.6;
    }
    case 'easyApply':
      return job.origin === 'NATIVE' ? 1 : -0.4;
  }
}

/** The points a job's place moves by for a candidate's priorities (its score never). */
export function priorityBoost(
  priorities: readonly RankingPriority[],
  job: JobFeatures,
  match: MatchResult,
  c: CandidateFeatures,
  now = Date.now()
): number {
  let points = 0;
  priorities
    .filter((p): p is MatchPriority => p !== BENEFITS_PRIORITY)
    .slice(0, MAX_PRIORITIES)
    .forEach((priority, i) => {
      points += PRIORITY_POINTS * PRIORITY_WEIGHTS[i] * priorityValue(priority, job, match, c, now);
    });
  if (priorities.includes(BENEFITS_PRIORITY)) {
    points += PRIORITY_POINTS * BENEFITS_WEIGHT * benefitsValue(job, c);
  }
  return points;
}
