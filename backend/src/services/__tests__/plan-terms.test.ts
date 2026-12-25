/**
 * One plan sold for several months (plan-terms.ts, 23 Dec 2026): Candidate
 * Premium for ₹199, or for 3 months at ₹499. An order of the longer option is
 * priced, discounted, sent to Razorpay and kept at that option's price and
 * days; the plan's own length is bought as before.
 */
const prisma = {
  user: { findUnique: jest.fn() },
  order: { findUnique: jest.fn(), create: jest.fn() },
  plan: { findUnique: jest.fn() },
  planTerm: { findUnique: jest.fn() },
  paymentAttempt: { create: jest.fn() },
  $transaction: jest.fn(),
};
const ordersCreate = jest.fn();
const pickBestCouponForOrder = jest.fn();
const sendBillingNotification = jest.fn();

jest.mock('../../config/prisma', () => ({ prisma }));
// The path alias isn't set up for tests
jest.mock('@/constants', () => jest.requireActual('../../constants'), { virtual: true });
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../config/env', () => ({
  env: {
    RAZORPAY_KEY_ID: 'rzp_test_key',
    BILLING_ORDER_EXPIRY_MINUTES: 30,
    HA_PLACE_OF_SUPPLY_DEFAULT_STATE: '03',
    HA_BILLING_STATE_CODE: '03',
  },
}));
jest.mock('../../config/razorpay', () => ({
  getRazorpayClient: () => ({ orders: { create: (...a: unknown[]) => ordersCreate(...a) } }),
  withRazorpaySpan: (_name: string, fn: () => unknown) => fn(),
}));
jest.mock('../receipt-sequence.service', () => ({
  nextReceiptNumber: async () => ({ formatted: 'HA-ORD/2627/0001' }),
}));
jest.mock('../coupon.service', () => ({
  validateCoupon: jest.fn(),
  recordRedemption: jest.fn(),
  pickBestCouponForOrder: (...a: unknown[]) => pickBestCouponForOrder(...a),
}));
jest.mock('../billing-notification.service', () => ({
  sendBillingNotification: (...a: unknown[]) => sendBillingNotification(...a),
  formatINR: (paise: number) => `₹${paise / 100}`,
}));
jest.mock('../audit.service', () => ({ AuditService: { log: jest.fn() } }));
jest.mock('../../kafka/producer', () => ({ publishEvent: jest.fn() }));
jest.mock('../../jobs/payment-status-poll.queue', () => ({ enqueuePaymentStatusPoll: jest.fn() }));

import { createOrder } from '../order.service';
import { longerOptionLine } from '../plan-expiry-notices';
import { assertTermsFit, planNameOf, termOfOrder, termSaving } from '../plan-terms';

const PREMIUM = {
  id: 'plan-premium',
  code: 'CAND_PREMIUM',
  name: 'Candidate Premium',
  slug: 'candidate-premium',
  category: 'CANDIDATE_PREMIUM',
  billingCycle: 'ONE_TIME',
  status: 'ACTIVE',
  basePricePaise: 19_900,
  currency: 'INR',
  gstRatePercent: 18,
  gstInclusive: true,
  validityDays: 30,
  isCustom: false,
  requiresQuote: false,
};
const THREE_MONTHS = { months: 3, validityDays: 90, pricePaise: 49_900, isActive: true };

const buy = (over: Partial<Parameters<typeof createOrder>[0]> = {}) =>
  createOrder({
    userId: 'candidate-1',
    planCode: 'CAND_PREMIUM',
    idempotencyKey: 'key-1',
    ...over,
  } as Parameters<typeof createOrder>[0]);

/** What was kept as the order */
const kept = () => prisma.order.create.mock.calls[0][0].data;
/** Work started without waiting (messages, records) has run */
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  jest.clearAllMocks();
  prisma.user.findUnique.mockResolvedValue({ deletionRequestedAt: null });
  prisma.order.findUnique.mockResolvedValue(null);
  prisma.plan.findUnique.mockResolvedValue(PREMIUM);
  prisma.planTerm.findUnique.mockResolvedValue(THREE_MONTHS);
  prisma.$transaction.mockImplementation((run: (tx: typeof prisma) => unknown) => run(prisma));
  prisma.order.create.mockImplementation(async ({ data }: { data: object }) => ({
    id: 'order-1',
    ...data,
  }));
  pickBestCouponForOrder.mockResolvedValue(null);
  ordersCreate.mockResolvedValue({ id: 'order_rzp_1', amount: 0, currency: 'INR' });
});

describe('buying 3 months of Candidate Premium', () => {
  it('charges the option’s price and keeps its months and days on the order', async () => {
    const { order, razorpay } = await buy({ months: 3 });
    expect(order.totalPaise).toBe(49_900);
    expect(razorpay.amount).toBe(49_900);
    expect(kept()).toMatchObject({
      termMonths: 3,
      quantity: 1,
      totalPaise: 49_900,
      planSnapshot: { code: 'CAND_PREMIUM', basePricePaise: 49_900, validityDays: 90 },
    });
    // GST is inside the price: the parts add up to it
    expect(kept().taxableAmountPaise + kept().taxPaise).toBe(49_900);
    expect(ordersCreate.mock.calls[0][0]).toMatchObject({
      amount: 49_900,
      notes: { planCode: 'CAND_PREMIUM', planName: 'Candidate Premium, 3 months', months: 3 },
    });
  });

  it('measures a coupon against the option’s price, not the plan’s', async () => {
    await buy({ months: 3 });
    expect(pickBestCouponForOrder).toHaveBeenCalledWith(
      expect.objectContaining({ planCode: 'CAND_PREMIUM', orderAmountPaise: 49_900 })
    );
  });

  it('tells the buyer what the order is for and how long it lasts', async () => {
    await buy({ months: 3 });
    await settled();
    expect(sendBillingNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Complete your payment of ₹499 for Candidate Premium, 3 months.',
        metadata: expect.objectContaining({
          planName: 'Candidate Premium, 3 months',
          validityDays: 90,
        }),
      })
    );
  });

  it('refuses a length the plan isn’t sold for, before Razorpay is asked', async () => {
    prisma.planTerm.findUnique.mockResolvedValue(null);
    await expect(buy({ months: 6 })).rejects.toThrow(/isn't sold for 6 months/);
    // Taken off sale since the page was opened
    prisma.planTerm.findUnique.mockResolvedValue({ ...THREE_MONTHS, isActive: false });
    await expect(buy({ months: 3 })).rejects.toThrow(/isn't sold for 3 months/);
    expect(ordersCreate).not.toHaveBeenCalled();
  });

  it('never returns the one-month order to a request for three', async () => {
    prisma.order.findUnique.mockResolvedValue({
      razorpayOrderId: 'order_rzp_0',
      quantity: 1,
      termMonths: null,
      plan: PREMIUM,
    });
    await expect(buy({ months: 3 })).rejects.toThrow(/already used for a different plan/);
    await expect(buy()).resolves.toMatchObject({ razorpay: { orderId: 'order_rzp_0' } });
  });
});

describe('buying one month', () => {
  it.each([{}, { months: 1 }])('is the plan itself, as before (%o)', async (over) => {
    await buy(over);
    expect(prisma.planTerm.findUnique).not.toHaveBeenCalled();
    expect(kept()).toMatchObject({
      termMonths: null,
      totalPaise: 19_900,
      planSnapshot: { basePricePaise: 19_900, validityDays: 30 },
    });
    expect(ordersCreate.mock.calls[0][0].notes).not.toHaveProperty('months');
  });
});

describe('what an option saves, in the words the messages use', () => {
  it('is worked out from the prices, to the nearest whole percent', () => {
    // 3 × ₹199 = ₹597; ₹98 less is 16.4%
    expect(termSaving(PREMIUM, THREE_MONTHS)).toEqual({ paise: 9_800, percent: 16 });
    expect(termSaving(PREMIUM, { months: 3, pricePaise: 49_500 }).percent).toBe(17);
    expect(termSaving(PREMIUM, { months: 3, pricePaise: 70_000 })).toEqual({
      paise: 0,
      percent: 0,
    });
  });

  it('goes in the reminder of a plan that has a longer option, and in no other', () => {
    const plan = { ...PREMIUM, category: 'CANDIDATE_PREMIUM' as const, terms: [THREE_MONTHS] };
    expect(longerOptionLine(plan)).toBe('Take 3 months for ₹499 and save ₹98 (16%).');
    expect(longerOptionLine({ ...plan, terms: [] })).toBeNull();
  });
});

describe('an order’s option', () => {
  it('is read from the order itself, whatever the plan is sold for today', () => {
    expect(termOfOrder({ termMonths: 3, planSnapshot: { validityDays: 92 } })).toEqual({
      months: 3,
      validityDays: 92,
    });
    expect(termOfOrder({ termMonths: 3, planSnapshot: null })?.validityDays).toBe(90);
    expect(termOfOrder({ termMonths: null, planSnapshot: { validityDays: 30 } })).toBeNull();
  });

  it('is in the plan’s name on invoices and messages', () => {
    const plan = { name: 'Candidate Premium' };
    expect(planNameOf({ termMonths: 3, plan })).toBe('Candidate Premium, 3 months');
    expect(planNameOf({ termMonths: null, plan })).toBe('Candidate Premium');
  });
});

describe('the options staff may set', () => {
  const plan = {
    billingCycle: 'ONE_TIME' as const,
    basePricePaise: 19_900,
    validityDays: 30,
    requiresQuote: false,
    isCustom: false,
  };

  it('takes a longer one that saves the buyer money', () => {
    expect(() => assertTermsFit(plan, [THREE_MONTHS])).not.toThrow();
  });

  it('refuses one that saves nothing, isn’t longer, or is listed twice', () => {
    expect(() => assertTermsFit(plan, [{ ...THREE_MONTHS, pricePaise: 59_700 }])).toThrow(
      /must cost less than 3 times/
    );
    expect(() => assertTermsFit(plan, [{ ...THREE_MONTHS, validityDays: 30 }])).toThrow(
      /must last longer/
    );
    expect(() => assertTermsFit(plan, [THREE_MONTHS, THREE_MONTHS])).toThrow(/listed twice/);
  });

  it('leaves one that is off sale alone when the plan’s price goes down', () => {
    const cheaper = { ...plan, basePricePaise: 15_000 };
    expect(() => assertTermsFit(cheaper, [THREE_MONTHS])).toThrow(/must cost less/);
    expect(() => assertTermsFit(cheaper, [{ ...THREE_MONTHS, isActive: false }])).not.toThrow();
  });

  it('refuses them on a plan that renews, is free or is sold by quote', () => {
    for (const over of [
      { billingCycle: 'MONTHLY' as const },
      { basePricePaise: 0 },
      { requiresQuote: true },
      { isCustom: true },
    ]) {
      expect(() => assertTermsFit({ ...plan, ...over }, [THREE_MONTHS])).toThrow(/one-time plan/);
      expect(() => assertTermsFit({ ...plan, ...over }, [])).not.toThrow();
    }
  });
});
