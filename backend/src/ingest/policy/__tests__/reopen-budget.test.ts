/**
 * Closed jobs one run may bring back stay under the mass-change guard: a flat
 * minimum of 10 held every hourly run of a Workable board with 19 live jobs as
 * suspect on 18 Nov 2026 (10 of 19 is 53%, over the guard's 30%).
 */
jest.mock('../../../config/prisma', () => ({ prisma: {} }));
jest.mock('../../../config/redis', () => ({ redis: {} }));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../../persist/lifecycle', () => ({}));
jest.mock('../../warehouse/actions', () => ({}));
jest.mock('../../warehouse/published-over', () => ({}));
jest.mock('../../companies/resolve', () => ({}));

import { JobSourceCategory } from '@prisma/client';
import { MASS_CHANGE_MIN_LIVE, categoryDefaults, reopenBudget } from '../source-policy';
import { suspectReason } from '../../runner/finalize';

/** Why the guard holds a run that only reopens, or null */
const held = (live: number, reopens: number, massChangeSharePct = 30) => {
  const policy = structuredClone(categoryDefaults(JobSourceCategory.CAREERS_SITE));
  policy.expiry.massChangeSharePct = massChangeSharePct;
  return suspectReason({
    complete: true,
    inScope: live + reopens,
    previousInScope: null,
    isBoard: true,
    liveAtStart: live,
    liveChanges: reopens,
    wouldClose: 0,
    policy,
  });
};

describe('reopenBudget', () => {
  it('gives the board held on 18 Nov 2026 three a run, not ten', () => {
    expect(held(19, 10)).toMatch(/10 of 19 live jobs/);
    expect(reopenBudget(19)).toBe(3);
    expect(held(19, reopenBudget(19))).toBeNull();
  });

  it('is 20% of the live jobs where the guard applies, whole numbers exact', () => {
    expect(reopenBudget(10)).toBe(2);
    expect(reopenBudget(30)).toBe(6);
    expect(reopenBudget(1_000)).toBe(200);
  });

  it('allows ten where too few jobs are live for the guard', () => {
    expect(MASS_CHANGE_MIN_LIVE).toBe(10);
    expect(reopenBudget(0)).toBe(10);
    expect(reopenBudget(9)).toBe(10);
    expect(held(9, 10)).toBeNull();
  });

  it('is two thirds of a stricter guard', () => {
    expect(reopenBudget(100, 15)).toBe(10);
    expect(reopenBudget(100, 9)).toBe(6);
  });

  it('never trips the guard by itself, whatever the board size or the guard', () => {
    for (const pct of [30, 15, 50, 100, 7.5, 1]) {
      for (let live = 0; live <= 400; live++) {
        expect(held(live, reopenBudget(live, pct), pct)).toBeNull();
      }
    }
  });
});
