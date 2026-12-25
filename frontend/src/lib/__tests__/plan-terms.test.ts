/** @jest-environment node */
/**
 * One plan sold for several months (lib/plan-terms.ts, 23 Dec 2026): what each
 * length costs, saves and gives, all from the plan's own prices.
 */
import type { PlanFeature, PlanResource } from '@/types/billing';
import {
  bestLonger,
  checkoutHref,
  creditLines,
  featureForTerm,
  monthsParam,
  optionFor,
  orderPlanName,
  priceFor,
  termOptions,
  textForTerm,
} from '../plan-terms';
import { planOffers } from '../plan-offers';
import { CANDIDATE_PREMIUM } from '../llms/__tests__/plan-fixtures';

const THREE_MONTHS = { months: 3, validityDays: 90, pricePaise: 49_900 };
const premium = { ...CANDIDATE_PREMIUM, terms: [THREE_MONTHS] };

const boost = {
  key: 'feature.candidate_profile_boost',
  label: '7 Days Profile Boost',
  description: 'Lift your profile for 7 days, started when you choose',
  kind: 'COUNTABLE',
  included: true,
  countableLimit: 7,
  displayOrder: 1,
} as PlanFeature;
const parses = {
  key: 'feature.resume_parse',
  label: '5 AI Resume Parses a Month',
  kind: 'COUNTABLE',
  included: true,
  countableLimit: 5,
  displayOrder: 2,
} as PlanFeature;
const credits = {
  features: [boost, parses],
  resources: [{ unit: 'BOOST_DAYS', quantity: 7 } as PlanResource],
};

describe('the lengths a plan is sold for', () => {
  it('starts with the plan itself; a longer one is measured against as many single months', () => {
    const [one, three] = termOptions(premium);
    expect(one).toMatchObject({ months: 1, days: 30, pricePaise: 19_900, savingPercent: 0 });
    expect(three).toMatchObject({
      months: 3,
      days: 90,
      pricePaise: 49_900,
      monthByMonthPaise: 59_700,
      savingPaise: 9_800,
    });
    expect(Math.round(three.perMonthPaise / 100)).toBe(166);
  });

  it('never claims more off than the prices show', () => {
    // ₹98 off ₹597 is 16.4%
    expect(bestLonger(premium)?.savingPercent).toBe(16);
    const at495 = { ...premium, terms: [{ ...THREE_MONTHS, pricePaise: 49_500 }] };
    expect(bestLonger(at495)?.savingPercent).toBe(17);
  });

  it('follows a price changed by staff', () => {
    const dearer = { ...premium, basePricePaise: 24_900 };
    expect(bestLonger(dearer)).toMatchObject({ savingPaise: 24_800, savingPercent: 33 });
  });

  it('leaves out an option that is off sale, and has none for the other plans', () => {
    const offSale = { ...premium, terms: [{ ...THREE_MONTHS, isActive: false }] };
    expect(termOptions(offSale)).toHaveLength(1);
    expect(bestLonger(offSale)).toBeNull();
    expect(termOptions({ basePricePaise: 49_900, validityDays: 15 })).toHaveLength(1);
  });

  it('falls back to the plan’s own length for one it isn’t sold for', () => {
    expect(optionFor(premium, 3).months).toBe(3);
    for (const months of [null, undefined, 1, 6]) expect(optionFor(premium, months).months).toBe(1);
  });
});

describe('what a length says', () => {
  it('its price, in words', () => {
    expect(termOptions(premium).map((o) => priceFor(o))).toEqual([
      '₹199 for 30 days',
      '₹499 for 3 months',
    ]);
  });

  it('its credits: boost days three times over, resume parses still by the month', () => {
    expect(creditLines(credits, 1)).toEqual(['7 days of Profile Boost', '5 AI resume parses']);
    expect(creditLines(credits, 3)).toEqual([
      '21 days of Profile Boost',
      '15 AI resume parses, 5 a month',
    ]);
    expect(featureForTerm(boost, 3)).toMatchObject({
      label: '21 Days Profile Boost',
      description: 'Lift your profile for 21 days, started when you choose',
      countableLimit: 21,
    });
    expect(featureForTerm(parses, 3)).toBe(parses);
    expect(featureForTerm(boost, 1)).toBe(boost);
  });

  it('texts written for one month', () => {
    expect(textForTerm('7 days of Profile Boost', credits, 3)).toBe('21 days of Profile Boost');
    expect(textForTerm('5 AI resume parses a month', credits, 3)).toBe(
      '5 AI resume parses a month',
    );
    expect(textForTerm('7 days of Profile Boost', credits, 1)).toBe('7 days of Profile Boost');
  });

  it('the name of what an order bought', () => {
    const plan = { name: 'Candidate Premium' };
    expect(orderPlanName({ plan, termMonths: 3 })).toBe('Candidate Premium, 3 months');
    expect(orderPlanName({ plan, termMonths: null })).toBe('Candidate Premium');
    expect(orderPlanName({ plan })).toBe('Candidate Premium');
    expect(orderPlanName(undefined)).toBeNull();
  });
});

describe('where a length leads', () => {
  it('to the checkout with its months, and back from the address', () => {
    expect(checkoutHref('CAND_PREMIUM')).toBe('/billing/checkout/CAND_PREMIUM');
    expect(checkoutHref('CAND_PREMIUM', 3)).toBe('/billing/checkout/CAND_PREMIUM?months=3');
    expect(monthsParam('3')).toBe(3);
    for (const value of ['1', '0', '2.5', 'three', '99', undefined, null]) {
      expect(monthsParam(value)).toBeNull();
    }
  });

  it('gives search engines the price of each', () => {
    const offers = planOffers(premium);
    expect(offers.map((o) => o.pricePaise)).toEqual([19_900, 49_900]);
  });
});
