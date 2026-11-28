/** Where a pay sits against a benchmark (STAGE-FEATURES H4 Premium). */
jest.mock('../../config/prisma', () => ({ prisma: {} }));
jest.mock('../../config/redis', () => ({ redis: {} }));
jest.mock('../search.service', () => ({ searchService: {} }));
jest.mock('../stage-insights.service', () => ({
  stageSearchContext: jest.fn(),
  bandFor: jest.fn(),
  bandClauses: jest.fn(),
}));

import { MIN_PAY_JOBS, positionOf } from '../pay-insights.service';
import { payMidpoint, yearlyPay } from '../job-pay';

describe('positionOf', () => {
  const range = { low: 400_000, median: 500_000, high: 600_000 };
  it('reads below, the two middle quarters and above', () => {
    expect(positionOf(350_000, range)).toBe('BELOW');
    expect(positionOf(450_000, range)).toBe('LOWER_MIDDLE');
    expect(positionOf(550_000, range)).toBe('UPPER_MIDDLE');
    expect(positionOf(650_000, range)).toBe('ABOVE');
  });

  it('needs 20 jobs behind a figure', () => {
    expect(MIN_PAY_JOBS).toBe(20);
  });
});

describe('yearlyPay', () => {
  it('makes a job’s salary yearly, else takes its description’s, rupees only', () => {
    expect(
      yearlyPay({ salaryMin: '20000.00', salaryMax: '25000.00', salaryType: 'MONTHLY' })
    ).toEqual({ min: 240_000, max: 300_000, from: 'SALARY' });
    expect(
      yearlyPay({ salaryDisclosed: false, descriptionPayMin: 300_000, descriptionPayMax: 500_000 })
    ).toEqual({ min: 300_000, max: 500_000, from: 'DESCRIPTION' });
    expect(yearlyPay({ salaryMin: 1000, salaryType: 'ANNUAL', currency: 'USD' })).toBeNull();
    expect(payMidpoint({ min: 300_000, max: 500_000 })).toBe(400_000);
    expect(payMidpoint({ min: null, max: 500_000 })).toBe(500_000);
  });
});
