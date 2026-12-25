/**
 * "My goal for 2027" (GoalCard.tsx, user, 25 Dec 2026): each goal is a job
 * alert, kept where every alert is, so it goes on after January and its owner
 * finds it, edits it and turns it off on the Job Alerts page. The card knows
 * it by its name.
 */
import type { CreateJobAlertRequest, JobAlert } from '@/types/candidate';

export type GoalKey =
  | 'FIRST_JOB'
  | 'INTERNSHIP'
  | 'NEW_JOB'
  | 'BETTER_PAY'
  | 'WORK_FROM_HOME'
  | 'NEAR_HOME';

interface Goal {
  label: string;
  /** What it adds to the search */
  filters: Record<string, string>;
  /** What the search needs from them */
  needs?: 'role' | 'place' | 'pay';
}

export const GOALS: Record<GoalKey, Goal> = {
  FIRST_JOB: { label: 'My first job', filters: { experienceLevel: 'FRESHER,ENTRY' } },
  INTERNSHIP: { label: 'An internship', filters: { type: 'INTERNSHIP' } },
  NEW_JOB: { label: 'A new job', filters: {}, needs: 'role' },
  BETTER_PAY: { label: 'Better pay', filters: {}, needs: 'pay' },
  WORK_FROM_HOME: { label: 'Work from home', filters: { workMode: 'REMOTE' } },
  NEAR_HOME: { label: 'A job close to home', filters: {}, needs: 'place' },
};

/** The goals offered, by career stage */
export const goalsFor = (fresher: boolean): GoalKey[] =>
  fresher
    ? ['FIRST_JOB', 'INTERNSHIP', 'WORK_FROM_HOME', 'NEAR_HOME']
    : ['NEW_JOB', 'BETTER_PAY', 'WORK_FROM_HOME', 'NEAR_HOME'];

export interface GoalDetails {
  role: string;
  /** The place box's entries, "|"-separated, and their ids (lib/places) */
  location: string;
  place: string;
  /** Rupees a year */
  pay: string;
}

const NAME = 'My goal for 2027: ';

/** Null when it lacks what its search needs */
export function alertFor(key: GoalKey, details: GoalDetails): CreateJobAlertRequest | null {
  const { label, filters, needs } = GOALS[key];
  const role = details.role.trim();
  if (
    (needs === 'role' && !role) ||
    (needs === 'place' && !details.location) ||
    (needs === 'pay' && !(Number(details.pay) > 0))
  ) {
    return null;
  }
  return {
    name: NAME + label,
    frequency: 'DAILY',
    filters: {
      ...filters,
      ...(role && { keyword: role }),
      // Work from home is searched everywhere
      ...(key !== 'WORK_FROM_HOME' &&
        details.location && {
          location: details.location,
          ...(details.place && { place: details.place }),
        }),
      ...(needs === 'pay' && { salaryMin: Number(details.pay) }),
    },
  };
}

/** Their goal among their job alerts, the newest one: which alert it is, and what it is called */
export function goalAmong(alerts: JobAlert[]): { alert: JobAlert; label: string } | null {
  const alert = alerts.find((a) => a.name.startsWith(NAME));
  return alert ? { alert, label: alert.name.slice(NAME.length) } : null;
}
