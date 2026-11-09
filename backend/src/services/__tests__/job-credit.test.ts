/**
 * A job's paid period (services/job-credit.ts, 9 Nov 2026): going live
 * outside it takes a new credit, edits stay inside it, and boosts, badge and
 * locations follow the plan as posting does.
 */
jest.mock('../entitlement.service', () => ({
  getActiveEntitlementsForUser: jest.fn(),
  consumeResource: jest.fn(),
}));

import { UrgencyLevel } from '@prisma/client';
import {
  applyPlanToEdit,
  applyPlanToRepost,
  clampExpiry,
  effectiveApplicationCap,
  paidPeriodEnd,
  spendJobCredit,
  staffGrantPatch,
  withinPaidPeriod,
  type JobPlanRules,
} from '../job-credit';
import { consumeResource } from '../entitlement.service';

const NOW = new Date('2026-11-09T10:00:00Z');
const days = (n: number) => new Date(NOW.getTime() + n * 24 * 60 * 60 * 1000);

const free: JobPlanRules = {
  canPost: true,
  validityDays: 7,
  locationsCap: 1,
  urgentBadge: false,
  featured: false,
  premium: false,
  applicationCap: 50,
};

describe('the paid period', () => {
  it('runs while paid for and before its end', () => {
    expect(withinPaidPeriod({ jobCreditAt: days(-1), paidUntil: days(6) }, NOW)).toBe(true);
    expect(withinPaidPeriod({ jobCreditAt: days(-8), paidUntil: days(-1) }, NOW)).toBe(false);
    // A copy never paid for
    expect(withinPaidPeriod({ jobCreditAt: null, paidUntil: null }, NOW)).toBe(false);
    // A plan with no validity limit
    expect(withinPaidPeriod({ jobCreditAt: days(-90), paidUntil: null }, NOW)).toBe(true);
  });

  it('lasts the plan validity from when the job goes live', () => {
    expect(paidPeriodEnd(free, NOW)).toEqual(days(7));
    expect(paidPeriodEnd({ validityDays: null }, NOW)).toBeNull();
  });

  it('keeps an edited expiry inside it', () => {
    expect(clampExpiry(days(30).toISOString(), days(7))).toEqual(days(7));
    expect(clampExpiry(days(3).toISOString(), days(7))).toEqual(days(3));
    expect(clampExpiry(null, days(7))).toEqual(days(7));
    expect(clampExpiry(undefined, days(7))).toBeUndefined();
    expect(clampExpiry(days(30).toISOString(), null)).toEqual(days(30));
  });
});

describe('spending a credit to go live again', () => {
  it('refuses without a job plan, and when none are left', async () => {
    await expect(
      spendJobCredit('u1', { canPost: false }, { id: 'j1', title: 'Analyst' })
    ).rejects.toMatchObject({ statusCode: 402, code: 'JOB_CREDIT_REQUIRED' });

    (consumeResource as jest.Mock).mockRejectedValueOnce(
      Object.assign(new Error('Insufficient'), { statusCode: 402 })
    );
    await expect(
      spendJobCredit('u1', { canPost: true }, { id: 'j1', title: 'Analyst' })
    ).rejects.toMatchObject({ statusCode: 402, code: 'JOB_CREDIT_REQUIRED' });
  });

  it('takes one JOB_POST credit for the job', async () => {
    (consumeResource as jest.Mock).mockResolvedValueOnce({ consumed: true });
    await spendJobCredit('u1', { canPost: true }, { id: 'j1', title: 'Analyst' });
    expect(consumeResource).toHaveBeenLastCalledWith(
      expect.objectContaining({ unit: 'JOB_POST', amount: 1, refType: 'JOB_POST', refId: 'j1' })
    );
  });
});

describe('edits follow the plan', () => {
  const job = {
    isFeatured: false,
    isPremium: false,
    urgencyLevel: UrgencyLevel.NORMAL,
    additionalLocations: [] as string[],
  };

  it('turns no boost or badge on without the plan, and turns them off freely', () => {
    const data: Record<string, unknown> = {
      isFeatured: true,
      isPremium: true,
      urgencyLevel: UrgencyLevel.URGENT,
    };
    applyPlanToEdit(data, job, free);
    expect(data).toEqual({ urgencyLevel: UrgencyLevel.NORMAL });

    const off: Record<string, unknown> = { isFeatured: false };
    applyPlanToEdit(off, { ...job, isFeatured: true }, free);
    expect(off).toEqual({ isFeatured: false });
  });

  it('keeps what the job already has', () => {
    const data: Record<string, unknown> = { isFeatured: true, urgencyLevel: UrgencyLevel.URGENT };
    applyPlanToEdit(data, { ...job, isFeatured: true, urgencyLevel: UrgencyLevel.URGENT }, free);
    expect(data).toEqual({ isFeatured: true, urgencyLevel: UrgencyLevel.URGENT });
  });

  it('refuses more locations than the plan allows, unless the job had them', () => {
    expect(() => applyPlanToEdit({ additionalLocations: ['Pune'] }, job, free)).toThrow(
      /1 location per job/
    );
    expect(() =>
      applyPlanToEdit(
        { additionalLocations: ['Pune'] },
        { ...job, additionalLocations: ['Pune'] },
        free
      )
    ).not.toThrow();
  });

  it('a repost takes the current plan', () => {
    const data: Record<string, unknown> = { urgencyLevel: UrgencyLevel.IMMEDIATE };
    applyPlanToRepost(data, { urgencyLevel: null, additionalLocations: [] }, free);
    expect(data).toEqual({
      isFeatured: false,
      isPremium: false,
      urgencyLevel: UrgencyLevel.NORMAL,
    });
    expect(() =>
      applyPlanToRepost({}, { urgencyLevel: null, additionalLocations: ['Pune', 'Delhi'] }, free)
    ).toThrow(/1 location per job/);
  });
});

describe('the application limit', () => {
  it('holds after the plan lapses, and rises with an upgrade', () => {
    expect(effectiveApplicationCap(50, { unlimited: false, cap: null })).toBe(50);
    expect(effectiveApplicationCap(50, { unlimited: false, cap: 250 })).toBe(250);
    expect(effectiveApplicationCap(250, { unlimited: false, cap: 50 })).toBe(250);
    expect(effectiveApplicationCap(50, { unlimited: true, cap: null })).toBeNull();
    // Nothing recorded and no plan: no limit (jobs from before)
    expect(effectiveApplicationCap(null, { unlimited: false, cap: null })).toBeNull();
  });
});

describe('staff putting a job live', () => {
  it('grant a period when none runs, until the expiry they set or the job has', () => {
    const lapsed = { jobCreditAt: days(-20), paidUntil: days(-5), expiresAt: days(-5) };
    expect(staffGrantPatch(lapsed, days(10).toISOString(), NOW)).toEqual({
      jobCreditAt: NOW,
      paidUntil: days(10),
    });
    expect(staffGrantPatch(lapsed, undefined, NOW)).toEqual({ jobCreditAt: NOW, paidUntil: null });
    expect(
      staffGrantPatch({ jobCreditAt: days(-1), paidUntil: days(6), expiresAt: days(6) }, null, NOW)
    ).toEqual({});
  });
});
