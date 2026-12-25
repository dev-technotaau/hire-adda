/**
 * The plan editor's requests (23 Dec 2026). An edit changes what it sends and
 * nothing else: until then it was the create schema made partial, and Zod 4
 * applies a default inside an optional field too, so saving any change to a
 * plan arrived with `features: []` and `resources: []` and removed them all.
 */
// The path alias isn't set up for tests
jest.mock('@/constants', () => jest.requireActual('../../constants'), { virtual: true });

import { createPlanSchema, updatePlanSchema } from '../billing.validator';
import { createOrderBodySchema } from '../order.validator';

const NEW_PLAN = {
  code: 'CAND_PREMIUM',
  name: 'Candidate Premium',
  category: 'CANDIDATE_PREMIUM',
  billingCycle: 'ONE_TIME',
  basePricePaise: 19_900,
};

describe('editing a plan', () => {
  it('keeps exactly the fields that were sent', () => {
    expect(updatePlanSchema.parse({ basePricePaise: 24_900 })).toEqual({ basePricePaise: 24_900 });
    expect(updatePlanSchema.parse({})).toEqual({});
  });

  it('takes the longer options, each on sale unless it says otherwise', () => {
    const { terms } = updatePlanSchema.parse({
      terms: [
        { months: 3, validityDays: 90, pricePaise: 49_900 },
        { months: 6, validityDays: 180, pricePaise: 89_900, isActive: false },
      ],
    });
    expect(terms?.map((t) => [t.months, t.isActive])).toEqual([
      [3, true],
      [6, false],
    ]);
  });

  it('refuses an option of one month (the plan itself) or without a price', () => {
    const term = { months: 3, validityDays: 90, pricePaise: 49_900 };
    expect(updatePlanSchema.safeParse({ terms: [{ ...term, months: 1 }] }).success).toBe(false);
    expect(updatePlanSchema.safeParse({ terms: [{ ...term, pricePaise: 0 }] }).success).toBe(false);
  });
});

describe('creating a plan', () => {
  it('still fills in what was left out', () => {
    expect(createPlanSchema.parse(NEW_PLAN)).toMatchObject({
      currency: 'INR',
      gstRatePercent: 18,
      gstInclusive: true,
      status: 'DRAFT',
      isPublic: true,
      features: [],
      resources: [],
      terms: [],
    });
  });
});

describe('ordering a plan', () => {
  it('takes the months, or none for the plan’s own length', () => {
    expect(createOrderBodySchema.parse({ planCode: 'CAND_PREMIUM', months: 3 }).months).toBe(3);
    expect(createOrderBodySchema.parse({ planCode: 'CAND_PREMIUM' })).not.toHaveProperty('months');
    for (const months of [0, 2.5, 25, '3']) {
      expect(createOrderBodySchema.safeParse({ planCode: 'CAND_PREMIUM', months }).success).toBe(
        false
      );
    }
  });
});
