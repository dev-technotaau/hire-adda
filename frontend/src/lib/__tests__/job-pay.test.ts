/**
 * A job's pay made yearly, and against a candidate's current pay (27 Nov 2026;
 * docs/candidate-career-stage/STAGE-FEATURES.md EP1, F5, H4).
 */
import { lpa, lpaRange, payVsCurrent, yearlyPayOf } from '../job-pay';

describe('yearlyPayOf', () => {
  it('prefers the search’s yearly pay, then the salary made yearly, then the description’s', () => {
    expect(yearlyPayOf({ payYearlyMin: 400_000, payYearlyMax: 600_000 })).toEqual({
      min: 400_000,
      max: 600_000,
    });
    expect(yearlyPayOf({ salaryMin: 20_000, salaryMax: 25_000, salaryType: 'MONTHLY' })).toEqual({
      min: 240_000,
      max: 300_000,
    });
    expect(
      yearlyPayOf({ salaryDisclosed: false, descriptionPayMin: 300_000, descriptionPayMax: null }),
    ).toEqual({ min: 300_000, max: null });
    expect(yearlyPayOf({ salaryMin: 50, salaryType: 'HOURLY' })).toBeNull();
    expect(yearlyPayOf({ salaryMin: 90_000, currency: 'USD' })).toBeNull();
  });
});

describe('payVsCurrent (EP1)', () => {
  const current = 800_000;
  it('says how much more a job pays', () => {
    expect(payVsCurrent({ payYearlyMin: 1_000_000, payYearlyMax: 1_120_000 }, current)?.text).toBe(
      '+25–40% over your current ₹8 LPA',
    );
    expect(payVsCurrent({ payYearlyMin: null, payYearlyMax: 1_000_000 }, current)?.text).toBe(
      'Up to 25% over your current ₹8 LPA',
    );
    expect(payVsCurrent({ payYearlyMin: 700_000, payYearlyMax: 1_000_000 }, current)?.text).toBe(
      'Up to 25% over your current ₹8 LPA',
    );
  });

  it('says when a job pays less or about the same', () => {
    expect(payVsCurrent({ payYearlyMin: 500_000, payYearlyMax: 700_000 }, current)?.tone).toBe(
      'down',
    );
    expect(payVsCurrent({ payYearlyMin: 800_000, payYearlyMax: 820_000 }, current)?.text).toBe(
      'About your current ₹8 LPA',
    );
  });

  it('says nothing without both figures', () => {
    expect(payVsCurrent({}, current)).toBeNull();
    expect(payVsCurrent({ payYearlyMin: 900_000 }, null)).toBeNull();
  });
});

describe('lpa', () => {
  it('writes rupees a year in lakhs', () => {
    expect(lpa(450_000)).toBe('₹4.5 LPA');
    expect(lpa(1_250_000)).toBe('₹13 LPA');
    expect(lpaRange(400_000, 600_000)).toBe('₹4–6 LPA');
  });
});
