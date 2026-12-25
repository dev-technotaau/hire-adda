/**
 * Subscriptions on a custom cycle (subscription.service, 22 Nov 2026): Vendor
 * Connect renews every 15 days. A CUSTOM plan with a validity of a week or
 * more (and no quote) is recurring; Razorpay gets a daily plan with that
 * interval, and a year's worth of cycles (24), not the monthly default of 12.
 * "Get a GST invoice" (23 Nov 2026): the buyer's GSTIN is kept on the
 * subscription for every cycle's invoice, checked before Razorpay is asked.
 */
const prisma = {
  plan: { findUnique: jest.fn(), update: jest.fn() },
  subscription: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
  billingAddress: { findFirst: jest.fn() },
  user: { findUnique: jest.fn() },
};
const plansCreate = jest.fn();
const subscriptionsCreate = jest.fn();

jest.mock('../../config/prisma', () => ({ prisma }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../config/env', () => ({ env: { RAZORPAY_KEY_ID: 'rzp_test_key' } }));
jest.mock('../../config/razorpay', () => ({
  getRazorpayClient: () => ({
    plans: { create: (...a: unknown[]) => plansCreate(...a) },
    subscriptions: { create: (...a: unknown[]) => subscriptionsCreate(...a) },
  }),
  withRazorpaySpan: (_name: string, fn: () => unknown) => fn(),
}));

import { createSubscription, isRecurringPlan } from '../subscription.service';

const VENDOR_CONNECT = {
  id: 'plan-vc',
  code: 'VENDOR_CONNECT',
  name: 'Hire Adda Vendor Connect',
  slug: 'vendor-connect',
  category: 'VENDOR_CONNECT',
  billingCycle: 'CUSTOM',
  basePricePaise: 49_900,
  currency: 'INR',
  gstRatePercent: 18,
  gstInclusive: true,
  hsnCode: '998314',
  validityDays: 15,
  requiresQuote: false,
  status: 'ACTIVE',
  razorpayPlanId: null,
  shortDescription: '30 employer connects',
};

beforeEach(() => {
  jest.clearAllMocks();
  prisma.user.findUnique.mockResolvedValue({ deletionRequestedAt: null });
  prisma.plan.findUnique.mockResolvedValue(VENDOR_CONNECT);
  prisma.subscription.findFirst.mockResolvedValue(null);
  prisma.plan.update.mockResolvedValue({});
  plansCreate.mockResolvedValue({ id: 'plan_rzp_15d' });
  subscriptionsCreate.mockResolvedValue({ id: 'sub_rzp_1', short_url: 'https://rzp.io/x' });
  prisma.subscription.create.mockImplementation(async ({ data }: { data: object }) => ({
    id: 'sub-1',
    ...data,
  }));
});

describe('isRecurringPlan', () => {
  it('a CUSTOM plan with a cycle of a week or more is a subscription', () => {
    expect(
      isRecurringPlan({ billingCycle: 'CUSTOM', validityDays: 15, requiresQuote: false })
    ).toBe(true);
  });
  it('not a quote-only CUSTOM plan (CV Enterprise), nor one under a week or without a cycle', () => {
    expect(
      isRecurringPlan({ billingCycle: 'CUSTOM', validityDays: null, requiresQuote: true })
    ).toBe(false);
    expect(isRecurringPlan({ billingCycle: 'CUSTOM', validityDays: 5, requiresQuote: false })).toBe(
      false
    );
    expect(
      isRecurringPlan({ billingCycle: 'CUSTOM', validityDays: null, requiresQuote: false })
    ).toBe(false);
  });
  it('monthly to yearly as before; one-time never', () => {
    expect(
      isRecurringPlan({ billingCycle: 'MONTHLY', validityDays: 30, requiresQuote: false })
    ).toBe(true);
    expect(
      isRecurringPlan({ billingCycle: 'YEARLY', validityDays: null, requiresQuote: false })
    ).toBe(true);
    expect(
      isRecurringPlan({ billingCycle: 'ONE_TIME', validityDays: 15, requiresQuote: false })
    ).toBe(false);
  });
});

describe('subscribing to Vendor Connect', () => {
  it('creates a Razorpay plan billed every 15 days at ₹499, and runs a year of cycles', async () => {
    await createSubscription({
      userId: 'vendor-owner',
      planCode: 'VENDOR_CONNECT',
      totalCount: null,
    });
    expect(plansCreate.mock.calls[0][0]).toMatchObject({
      period: 'daily',
      interval: 15,
      item: { amount: 49_900, currency: 'INR' },
    });
    expect(prisma.plan.update).toHaveBeenCalledWith({
      where: { id: 'plan-vc' },
      data: { razorpayPlanId: 'plan_rzp_15d' },
    });
    expect(subscriptionsCreate.mock.calls[0][0]).toMatchObject({
      plan_id: 'plan_rzp_15d',
      total_count: 24,
    });
  });

  it('is refused to an account that is being deleted: it would be charged after it is gone', async () => {
    prisma.user.findUnique.mockResolvedValue({ deletionRequestedAt: new Date('2026-12-23') });
    await expect(
      createSubscription({
        userId: 'vendor-owner',
        planCode: 'VENDOR_CONNECT',
        totalCount: null,
      })
    ).rejects.toMatchObject({ code: 'ACCOUNT_DELETION_PENDING' });
    expect(subscriptionsCreate).not.toHaveBeenCalled();
  });

  it('a monthly plan keeps 12 cycles', async () => {
    prisma.plan.findUnique.mockResolvedValue({
      ...VENDOR_CONNECT,
      billingCycle: 'MONTHLY',
      validityDays: 30,
      razorpayPlanId: 'plan_monthly',
    });
    await createSubscription({
      userId: 'vendor-owner',
      planCode: 'VENDOR_CONNECT',
      totalCount: null,
    });
    expect(plansCreate).not.toHaveBeenCalled();
    expect(subscriptionsCreate.mock.calls[0][0]).toMatchObject({
      plan_id: 'plan_monthly',
      total_count: 12,
    });
  });
});

describe('a GST invoice for every cycle (23 Nov 2026)', () => {
  // Made up, with a valid check character
  const ADDRESS = {
    id: 'addr-1',
    userId: 'vendor-owner',
    gstNumber: '27ABCDE1234F1Z0',
    legalName: 'Acme Staffing LLP',
    stateCode: '27',
    stateName: 'Maharashtra',
  };

  it("keeps the address's GSTIN on the subscription, beside its other metadata", async () => {
    prisma.billingAddress.findFirst.mockResolvedValue(ADDRESS);
    await createSubscription({
      userId: 'vendor-owner',
      planCode: 'VENDOR_CONNECT',
      metadata: { source: 'web_checkout' },
      billingAddressId: 'addr-1',
    });
    expect(prisma.billingAddress.findFirst).toHaveBeenCalledWith({
      where: { id: 'addr-1', userId: 'vendor-owner' },
    });
    expect(prisma.subscription.create.mock.calls[0][0].data.metadata).toMatchObject({
      source: 'web_checkout',
      gstInvoice: {
        gstin: '27ABCDE1234F1Z0',
        legalName: 'Acme Staffing LLP',
        stateCode: '27',
        billingAddressId: 'addr-1',
      },
    });
    // the GSTIN stays out of Razorpay's notes
    expect(JSON.stringify(subscriptionsCreate.mock.calls[0][0].notes)).not.toContain('27ABCDE');
  });

  it("an address that can't carry a GST invoice stops it before Razorpay", async () => {
    prisma.billingAddress.findFirst.mockResolvedValue({
      ...ADDRESS,
      stateCode: '03',
      stateName: 'Punjab',
    });
    await expect(
      createSubscription({
        userId: 'vendor-owner',
        planCode: 'VENDOR_CONNECT',
        billingAddressId: 'addr-1',
      })
    ).rejects.toThrow(/registered in Maharashtra/);
    expect(subscriptionsCreate).not.toHaveBeenCalled();
  });

  it('an open checkout it reuses takes the GST details given this time', async () => {
    prisma.billingAddress.findFirst.mockResolvedValue(ADDRESS);
    prisma.subscription.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({
      id: 'sub-open',
      razorpaySubscriptionId: 'sub_rzp_open',
      shortUrl: 'https://rzp.io/open',
      metadata: { source: 'web_checkout' },
    });
    prisma.subscription.update.mockImplementation(async ({ data }: { data: object }) => ({
      id: 'sub-open',
      ...data,
    }));
    const result = await createSubscription({
      userId: 'vendor-owner',
      planCode: 'VENDOR_CONNECT',
      billingAddressId: 'addr-1',
    });
    expect(subscriptionsCreate).not.toHaveBeenCalled();
    expect(prisma.subscription.update.mock.calls[0][0].data.metadata).toMatchObject({
      gstInvoice: { gstin: '27ABCDE1234F1Z0' },
    });
    expect(result.razorpay.shortUrl).toBe('https://rzp.io/open');
  });
});
