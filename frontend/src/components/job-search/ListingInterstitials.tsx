'use client';

/**
 * What sits between the job cards of a job listing (12 Nov 2026): a salary
 * suggestion, the relevance question and a work-mode suggestion, at the same
 * places on the public listing (PublicJobListingShell) and on a signed-in
 * candidate's Find Jobs (/candidate/jobs), so the two never drift apart.
 * Guests on the public listing also get the signup card after every 8th card
 * (the shell places it).
 */

import { WORK_MODE_LABELS } from '@/constants/enums';
import ListingQuickFilterCta from './ListingQuickFilterCta';
import { SalaryArt, WorkModeArt } from './cta/Illustrations';

/**
 * After so many cards: the salary suggestion after the 4th, the relevance
 * question after the 12th (or after the last of a list of 3 to 11), the
 * work-mode suggestion after the 18th.
 */
const SALARY_CTA_AFTER = 4;
const RELEVANCE_AFTER = 12;
const RELEVANCE_MIN_RESULTS = 3;
const WORK_MODE_CTA_AFTER = 18;
/** The salary suggestion's floors, in lakh a year */
const SALARY_FLOORS_LPA = [3, 6, 10, 15, 25];

export type ListingInterstitial = 'salary' | 'relevance' | 'work-mode';

/**
 * What goes after the card at `shown` (counting from 1) in a list of `count`:
 * never a filter suggestion after the last card, nor one whose filter is
 * already set (`open`).
 */
export function interstitialsAfter(
  shown: number,
  count: number,
  open: { salary: boolean; workMode: boolean },
): ListingInterstitial[] {
  const out: ListingInterstitial[] = [];
  const last = shown === count;
  if (shown === SALARY_CTA_AFTER && open.salary && !last) out.push('salary');
  const relevanceAfter = count >= RELEVANCE_MIN_RESULTS ? Math.min(RELEVANCE_AFTER, count) : 0;
  if (shown === relevanceAfter) out.push('relevance');
  if (shown === WORK_MODE_CTA_AFTER && open.workMode && !last) out.push('work-mode');
  return out;
}

/** "Looking for better pay?": a salary floor, as `salaryMin` in rupees a year */
export function SalaryFilterCta({ onPick }: { onPick: (salaryMin: string) => void }) {
  return (
    <ListingQuickFilterCta
      id="salary"
      tone="success"
      art={<SalaryArt className="h-16 w-20" />}
      title="Looking for better pay?"
      description="Show only jobs that pay at least:"
      options={SALARY_FLOORS_LPA.map((lpa) => ({
        label: `₹${lpa} LPA+`,
        value: String(lpa * 100_000),
      }))}
      onPick={onPick}
    />
  );
}

/** "How do you like to work?": a work mode, as `workMode` */
export function WorkModeFilterCta({ onPick }: { onPick: (workMode: string) => void }) {
  return (
    <ListingQuickFilterCta
      id="work-mode"
      tone="accent"
      art={<WorkModeArt className="h-16 w-20" />}
      title="How do you like to work?"
      description="See only the jobs that work your way:"
      options={Object.entries(WORK_MODE_LABELS).map(([value, label]) => ({ label, value }))}
      onPick={onPick}
    />
  );
}
