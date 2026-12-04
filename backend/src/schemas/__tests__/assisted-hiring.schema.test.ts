/**
 * Assisted Hiring's request bodies (27 Nov 2026): a role's join-by day is a
 * real calendar day (an impossible one became an Invalid Date and a 500),
 * and a big ZIP is asked for in parts.
 */
jest.mock('../../config/prisma', () => ({ __esModule: true, default: {}, prisma: {} }));
// DOMPurify loads jsdom, an ES module Jest can't require (as skills-list.schema.test)
jest.mock('isomorphic-dompurify', () => ({
  __esModule: true,
  default: { sanitize: (dirty: string) => dirty },
  clearWindow: () => undefined,
}));

import {
  exportQuerySchema,
  roleBriefBodySchema,
  rupeeBudgetSchema,
} from '../assisted-hiring.schema';

describe("a role brief's join-by day", () => {
  it('takes a real calendar day, as midnight in India', () => {
    const parsed = roleBriefBodySchema.safeParse({ joinBy: '2026-12-15' });
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.joinBy?.toISOString()).toBe('2026-12-14T18:30:00.000Z');
  });

  it('refuses a day that does not exist', () => {
    for (const joinBy of ['2026-13-40', '2026-02-30', '2026-00-10', '2026-12-32']) {
      expect(roleBriefBodySchema.safeParse({ joinBy }).success).toBe(false);
    }
  });

  it('takes a leap day only in a leap year', () => {
    expect(roleBriefBodySchema.safeParse({ joinBy: '2028-02-29' }).success).toBe(true);
    expect(roleBriefBodySchema.safeParse({ joinBy: '2027-02-29' }).success).toBe(false);
  });
});

describe('the CVs ZIP', () => {
  it('reads which part from the query string', () => {
    expect(exportQuerySchema.parse({ part: '2' })).toEqual({ part: 2 });
    expect(exportQuerySchema.parse({})).toEqual({});
    expect(exportQuerySchema.safeParse({ part: '0' }).success).toBe(false);
  });
});

describe("the Assisted Hiring quote's budget for the service", () => {
  it('takes an amount in rupees however it is written, and keeps it grouped as in India', () => {
    expect(rupeeBudgetSchema.parse('25000')).toBe('₹25,000');
    expect(rupeeBudgetSchema.parse('2,50,000')).toBe('₹2,50,000');
    expect(rupeeBudgetSchema.parse(' ₹ 1,00,00,000 ')).toBe('₹1,00,00,000');
  });

  it('leaves out an empty budget', () => {
    expect(rupeeBudgetSchema.parse('')).toBeUndefined();
    expect(rupeeBudgetSchema.parse(undefined)).toBeUndefined();
  });

  it('refuses words, nothing and more than ₹100 crore', () => {
    for (const bad of ['twenty thousand', '25k', '₹50k - ₹2 lakh', '0', '10,00,00,00,001']) {
      expect(rupeeBudgetSchema.safeParse(bad).success).toBe(false);
    }
  });
});
