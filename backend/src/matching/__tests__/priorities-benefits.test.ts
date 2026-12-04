/**
 * The candidate's benefits as one more priority (28 Nov 2026, D12): a Premium
 * list leans toward jobs offering more of them; a job listing none isn't
 * pushed down; the match score never changes.
 */
import type { CandidateFeatures, JobFeatures } from '../features';
import type { MatchResult } from '../score';
import { BENEFITS_PRIORITY, benefitsValue, priorityBoost } from '../priorities';

const candidate = (preferredBenefits: string[]) =>
  ({ preferredBenefits }) as unknown as CandidateFeatures;
const job = (benefitKeys: string[] | undefined) => ({ benefitKeys }) as unknown as JobFeatures;
const match = { score: 70, dimensions: [] } as unknown as MatchResult;

describe('benefitsValue', () => {
  it('counts the share of their benefits a job offers, half of four being most of the way', () => {
    const c = candidate(['pf', 'esi', 'cab_pickup_drop', 'free_meals', 'creche']);
    expect(benefitsValue(job(['pf', 'esi', 'gratuity']), c)).toBe(0.5);
    expect(benefitsValue(job(['pf', 'esi', 'cab_pickup_drop', 'free_meals']), c)).toBe(1);
    expect(benefitsValue(job(['gratuity']), c)).toBe(0);
  });

  it('is nothing without a list on either side', () => {
    expect(benefitsValue(job(undefined), candidate(['pf']))).toBe(0);
    expect(benefitsValue(job(['pf']), candidate([]))).toBe(0);
  });
});

describe('priorityBoost with their benefits', () => {
  it('leans only when the benefits are one of the priorities', () => {
    const c = candidate(['pf', 'esi']);
    const offers = job(['pf', 'esi']);
    expect(priorityBoost([BENEFITS_PRIORITY], offers, match, c)).toBeCloseTo(8 * 0.6);
    expect(priorityBoost([], offers, match, c)).toBe(0);
    expect(priorityBoost([BENEFITS_PRIORITY], job([]), match, c)).toBe(0);
  });
});
