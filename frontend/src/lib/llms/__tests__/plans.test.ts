/** @jest-environment node */
/**
 * The plans as llms.txt tells them (lib/llms/plans.ts): priced as the plan
 * cards price them, in the pricing pages' order, with their own features.
 */
import type { Plan } from '@/types/billing';
import {
  gstClause,
  planAudience,
  planFeatureLines,
  planPriceLine,
  priceOnRequest,
  sortedPlans,
} from '../plans';
import {
  ASSISTED_HIRING,
  CANDIDATE_PREMIUM,
  CV_ENTERPRISE,
  EMPLOYER_FREE,
  EMPLOYER_STANDARD,
  PLANS,
  plan,
  VENDOR_CONNECT,
} from './plan-fixtures';

describe('planPriceLine', () => {
  it('says what the price buys: free, once for some days, renewing, or by quote', () => {
    expect(planPriceLine(EMPLOYER_FREE)).toBe('Free, for 7 days');
    expect(planPriceLine(CANDIDATE_PREMIUM)).toBe('₹199, paid once, for 30 days');
    expect(planPriceLine(EMPLOYER_STANDARD)).toBe('₹499, paid once, for 15 days');
    // A custom cycle of a week or more renews (types/billing.ts customCycleDays)
    expect(planPriceLine(VENDOR_CONNECT)).toBe('₹499 every 15 days, renewing automatically');
    // Sold by quote, whatever its list price
    expect(planPriceLine(ASSISTED_HIRING)).toBe('Priced on request');
    expect(planPriceLine(CV_ENTERPRISE)).toBe('Priced on request');
  });

  it('names a renewing cycle, a free trial and GST left out of the price', () => {
    const monthly = plan({
      code: 'X',
      name: 'X',
      slug: 'x',
      category: 'EMPLOYER_JOB_POST',
      billingCycle: 'MONTHLY',
      basePricePaise: 99_900,
      trialDays: 7,
      gstInclusive: false,
    });
    expect(planPriceLine(monthly)).toBe(
      '₹999 a month, renewing automatically, with a 7-day free trial, plus 18% GST',
    );
    expect(planPriceLine({ ...CANDIDATE_PREMIUM, validityDays: null })).toBe('₹199, paid once');
  });

  it('adds a longer option of the same plan, with what it saves', () => {
    const terms = [{ months: 3, validityDays: 90, pricePaise: 49_900 }];
    expect(planPriceLine({ ...CANDIDATE_PREMIUM, terms })).toBe(
      '₹199, paid once, for 30 days, or ₹499 for 90 days (3 months, 16% less, credits 3 times over)',
    );
  });

  it('knows a plan sold by quote', () => {
    expect(priceOnRequest(CV_ENTERPRISE)).toBe(true);
    expect(priceOnRequest(ASSISTED_HIRING)).toBe(true);
    expect(priceOnRequest(VENDOR_CONNECT)).toBe(false);
  });
});

describe('gstClause', () => {
  it('says once what every priced plan says, and nothing with no price to go by', () => {
    expect(gstClause(PLANS)).toBe('include 18% GST');
    expect(gstClause([EMPLOYER_FREE, CV_ENTERPRISE])).toBeNull();
    expect(gstClause([CANDIDATE_PREMIUM, { ...EMPLOYER_STANDARD, gstInclusive: false }])).toBe(
      'include GST, unless a plan says "plus GST"',
    );
  });
});

describe('the order and the audience', () => {
  it('puts the plans in the pricing pages’ order', () => {
    expect(sortedPlans(PLANS).map((p) => p.code)).toEqual([
      'CAND_PREMIUM',
      'EMP_FREE',
      'EMP_STANDARD',
      'CVDB_ENTERPRISE',
      'ASSIST_HIRING',
      'VENDOR_CONNECT',
    ]);
  });

  it('knows who each plan is for, and leaves a kind it doesn’t know to the end', () => {
    expect(planAudience(CANDIDATE_PREMIUM)).toBe('candidates');
    expect(planAudience(ASSISTED_HIRING)).toBe('employers');
    expect(planAudience(VENDOR_CONNECT)).toBe('agencies');
    const unknown = { ...EMPLOYER_STANDARD, category: 'SOMETHING_NEW' } as unknown as Plan;
    expect(planAudience(unknown)).toBeNull();
    expect(sortedPlans([unknown, CANDIDATE_PREMIUM]).map((p) => p.code)).toEqual([
      'CAND_PREMIUM',
      'EMP_STANDARD',
    ]);
  });
});

describe('planFeatureLines', () => {
  it('lists what the plan includes, in its order, each with what it does', () => {
    expect(planFeatureLines(CANDIDATE_PREMIUM)).toEqual([
      'Match Coach on every job: On every job: each requirement checked.',
      'Verified Badge: Once your ID is verified (a free, one-time check).',
    ]);
    expect(planFeatureLines(EMPLOYER_FREE)).toEqual(['1 Job Post']);
    expect(planFeatureLines({ features: [] })).toEqual([]);
  });
});
