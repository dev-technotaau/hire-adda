'use client';

/**
 * Lines on a job card about the job against the candidate (27 Nov 2026;
 * docs/candidate-career-stage/STAGE-FEATURES.md E1, F1, EP1):
 *  - its level: "Asks 8+ years; you have 4", "Below your level", or for a
 *    fresher "Asks 2+ years". Only from experience the job states (never the
 *    0 a job that says nothing is stored with), and a year either way is no
 *    mismatch. Stops wasted applications both ways.
 *  - Candidate Premium's career toolkit: its pay against their current CTC,
 *    "+25–40% over your current ₹8 LPA", on jobs that state pay.
 */

import type { ReactNode } from 'react';
import { payVsCurrent, type JobPayInput } from '@/lib/job-pay';
import type { Job } from '@/types/job';

export interface StageCandidate {
  /** Years of experience; 0 for a fresher */
  years: number;
  fresher: boolean;
  /** Their current pay a year in rupees (experienced, INR); null when not given */
  currentPay?: number | null;
  /** They hold the career toolkit: show pay against their current CTC */
  comparePay?: boolean;
}

type JobLevel = Pick<Job, 'experienceMin' | 'experienceMax'> & { experienceKnown?: boolean };

/** The job's level against the candidate's years (backend services/stage-job-filters.ts levelFit). */
export function levelFit(job: JobLevel, years: number): 'ABOVE' | 'BELOW' | 'FITS' | null {
  if (job.experienceKnown === false) return null;
  const min = typeof job.experienceMin === 'number' ? job.experienceMin : null;
  const max = typeof job.experienceMax === 'number' ? job.experienceMax : null;
  if (min === null && max === null) return null;
  if (min !== null && min > years + 1) return 'ABOVE';
  if (max !== null && max < years - 1) return 'BELOW';
  return 'FITS';
}

function yearsText(years: number): string {
  const y = Math.round(years * 10) / 10;
  return `${y} year${y === 1 ? '' : 's'}`;
}

const PAY_TONE = {
  up: 'text-emerald-700',
  level: 'text-[var(--text-secondary)]',
  down: 'text-[var(--text-muted)]',
} as const;

export default function StageFitNote({
  job,
  candidate,
  className,
}: {
  job: JobLevel & JobPayInput;
  candidate?: StageCandidate | null;
  className?: string;
}) {
  if (!candidate) return null;
  const fit = levelFit(job, candidate.years);
  const pay = candidate.comparePay ? payVsCurrent(job, candidate.currentPay) : null;
  let level: ReactNode = null;
  if (fit === 'ABOVE') {
    const min = job.experienceMin ?? 0;
    level = (
      <p className={className ?? 'mt-0.5 text-[11px] font-medium text-amber-700'}>
        Asks {min}+ year{min === 1 ? '' : 's'}
        {candidate.fresher ? '' : `; you have ${yearsText(candidate.years)}`}
      </p>
    );
  } else if (fit === 'BELOW' && !candidate.fresher) {
    level = (
      <p className={className ?? 'mt-0.5 text-[11px] text-[var(--text-muted)]'}>
        Below your level: asks up to {job.experienceMax} year{job.experienceMax === 1 ? '' : 's'}
      </p>
    );
  }
  if (!level && !pay) return null;
  return (
    <>
      {level}
      {pay && <p className={`mt-0.5 text-[11px] font-medium ${PAY_TONE[pay.tone]}`}>{pay.text}</p>}
    </>
  );
}
