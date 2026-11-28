/**
 * CV Enterprise quotes and offers, 23 Nov 2026 (quote.service):
 *   - offers: unlimited CV unlocks, "+ GST" prices, extras left out, notes;
 *     a plan per offer (a second offer used to fail on the quote's code), and
 *     a new offer replaces the ones the customer could still act on;
 *   - withdrawing an offer; rejecting or marking a quote contacted keeps the
 *     customer's own notes; assigning only to staff, without undoing progress;
 *   - only the quote's company can buy an offer's plan, once accepted and
 *     once; paying converts the quote; checkout can read the hidden plan;
 *   - guest quotes join the account that signs up with their email;
 *   - the customer reads their offer without staff's internal note.
 */
import { Prisma } from '@prisma/client';

const tx = {
  plan: { create: jest.fn(), update: jest.fn() },
  customPlanOffer: {
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    findMany: jest.fn(),
  },
  quoteRequest: { update: jest.fn() },
};
const notificationSend = jest.fn();
const prisma = {
  plan: { findUnique: jest.fn() },
  planFeature: { findMany: jest.fn() },
  quoteRequest: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    findUniqueOrThrow: jest.fn(),
  },
  customPlanOffer: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    update: jest.fn(),
    findUniqueOrThrow: jest.fn(),
  },
  user: { findFirst: jest.fn(), findMany: jest.fn() },
  entitlement: { findMany: jest.fn() },
  $transaction: jest.fn(),
};
const sendBillingNotification = jest.fn();
const auditLog = jest.fn();
const resolveBillingUserId = jest.fn();
const getPlanDtoById = jest.fn();

jest.mock('../../config/prisma', () => ({ prisma }));
jest.mock('../../config/env', () => ({ env: { BILLING_CUSTOM_OFFER_EXPIRY_DAYS: 7 } }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../staff-work-items', () => ({ workItem: jest.fn() }));
jest.mock('../billing-notification.service', () => ({
  sendBillingNotification: (...a: unknown[]) => sendBillingNotification(...a),
}));
jest.mock('../audit.service', () => ({
  AuditService: { log: (...a: unknown[]) => auditLog(...a) },
}));
jest.mock('../entitlement.service', () => ({
  resolveBillingUserId: (...a: unknown[]) => resolveBillingUserId(...a),
}));
jest.mock('../plan.service', () => ({
  getPlanDtoById: (...a: unknown[]) => getPlanDtoById(...a),
}));
jest.mock('../notification.service', () => ({
  notificationService: { send: (...a: unknown[]) => notificationSend(...a) },
}));

import {
  acceptOffer,
  assertOfferPlanPurchasable,
  assignQuote,
  createCustomPlanOffer,
  enterpriseOfferFeatures,
  getOfferPlanForUser,
  getQuoteForUser,
  linkGuestQuotesToUser,
  linkQuoteToAccount,
  markOfferPaid,
  markQuoteContacted,
  offerTotalPaise,
  rejectQuote,
  withdrawOffer,
} from '../quote.service';
import { customPlanOfferEmail } from '../../templates/email/billing';
import { BadRequestError, ConflictError, NotFoundError } from '../../exceptions';

const QUOTE_ID = 'abcdef12-0000-4000-8000-000000000001';

const TEMPLATE_FEATURES = [
  { key: 'feature.cv_db_access', label: 'CV Database Access', kind: 'BOOLEAN', displayOrder: 5 },
  {
    key: 'feature.cv_unlock_unlimited',
    label: '1000+ CV Access / Custom',
    kind: 'TEXT',
    displayOrder: 10,
  },
  {
    key: 'feature.search_unlimited',
    label: 'Custom Search Quota',
    kind: 'BOOLEAN',
    displayOrder: 20,
  },
  { key: 'feature.multi_seat', label: 'Team accounts', kind: 'BOOLEAN', displayOrder: 30 },
  { key: 'feature.bulk_download', label: 'Bulk CV Download', kind: 'BOOLEAN', displayOrder: 40 },
  { key: 'feature.webhooks_api', label: 'Webhooks & API', kind: 'BOOLEAN', displayOrder: 45 },
  {
    key: 'feature.dedicated_support',
    label: 'Dedicated Support',
    kind: 'BOOLEAN',
    displayOrder: 50,
  },
].map((f) => ({
  countableLimit: null,
  enumValue: null,
  textValue: null,
  included: true,
  description: null,
  ...f,
}));

const keysOf = (features: Array<{ key: string }>) => features.map((f) => f.key);

async function flush(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setImmediate(resolve));
}

function offerRow(over: Record<string, unknown> = {}) {
  return {
    id: 'offer-old',
    quoteRequestId: QUOTE_ID,
    planId: 'plan-old',
    status: 'SENT',
    acceptedOrderId: null,
    acceptedAt: null,
    metadata: null,
    ...over,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  prisma.plan.findUnique.mockResolvedValue({ features: TEMPLATE_FEATURES });
  prisma.planFeature.findMany.mockResolvedValue([{ label: 'CV Database Access' }]);
  prisma.quoteRequest.findUnique.mockResolvedValue({
    id: QUOTE_ID,
    companyName: 'Example Co',
    userId: 'owner-1',
    status: 'CONTACTED',
    metadata: null,
    user: { id: 'owner-1' },
    offers: [],
  });
  prisma.$transaction.mockImplementation(async (arg: unknown) =>
    Array.isArray(arg) ? Promise.all(arg) : (arg as (t: typeof tx) => unknown)(tx)
  );
  tx.plan.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    id: 'plan-new',
    code: data.code,
  }));
  tx.customPlanOffer.create.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => ({ id: 'offer-new', ...data })
  );
  tx.customPlanOffer.update.mockResolvedValue({});
  tx.customPlanOffer.updateMany.mockResolvedValue({ count: 1 });
  tx.customPlanOffer.findMany.mockResolvedValue([]);
  tx.plan.update.mockResolvedValue({});
  notificationSend.mockResolvedValue(undefined);
  tx.quoteRequest.update.mockResolvedValue({});
  sendBillingNotification.mockResolvedValue(undefined);
  resolveBillingUserId.mockImplementation(async (id: string) => id);
});

describe('offer features', () => {
  it('sells unlimited CV unlocks as the unlimited feature, without a number', async () => {
    const features = await enterpriseOfferFeatures({
      cvUnlocks: 0,
      cvUnlocksUnlimited: true,
      seats: 3,
    });
    const unlimited = features.filter((f) => f.key === 'feature.cv_unlock_unlimited');
    expect(unlimited).toEqual([
      expect.objectContaining({ label: 'Unlimited CV Unlocks', kind: 'BOOLEAN', included: true }),
    ]);
    expect(keysOf(features)).not.toContain('feature.cv_unlock');
    // The public plan's "1000+ CV Access / Custom" line is never copied
    expect(features.some((f) => f.label === '1000+ CV Access / Custom')).toBe(false);
  });

  it('leaves out the extras switched off, keeping the rest', async () => {
    const features = await enterpriseOfferFeatures({
      cvUnlocks: 100,
      seats: 3,
      extras: { webhooksApi: false, dedicatedSupport: false },
    });
    expect(keysOf(features)).toContain('feature.bulk_download');
    expect(keysOf(features)).not.toContain('feature.webhooks_api');
    expect(keysOf(features)).not.toContain('feature.dedicated_support');
  });
});

describe('createCustomPlanOffer', () => {
  const base = {
    quoteRequestId: QUOTE_ID,
    basePricePaise: 75_000_00,
    validityDays: 365,
    cvUnlocks: 5000,
    seats: 10,
    createdById: 'admin-1',
  };

  it('gives every offer its own plan code, so a revised offer works', async () => {
    await createCustomPlanOffer(base);
    await createCustomPlanOffer(base);
    const [first, second] = tx.plan.create.mock.calls.map((c) => c[0].data);
    expect(first.code).toMatch(/^ENT_ABCDEF12_[0-9A-F]{6}$/);
    expect(first.slug).toMatch(/^enterprise-abcdef12-[0-9a-f]{6}$/);
    expect(first.code).not.toBe(second.code);
  });

  it('tries a fresh code once when one clashes', async () => {
    let calls = 0;
    prisma.$transaction.mockImplementation(async (fn: (t: typeof tx) => unknown) => {
      calls += 1;
      if (calls === 1) {
        throw new Prisma.PrismaClientKnownRequestError('dup', {
          code: 'P2002',
          clientVersion: 'test',
        });
      }
      return fn(tx);
    });
    const result = await createCustomPlanOffer(base);
    expect(calls).toBe(2);
    expect(result.offer.id).toBe('offer-new');
  });

  it('adds GST on top when asked: the plan, the offer and what the customer is told', async () => {
    await createCustomPlanOffer({ ...base, gstInclusive: false });
    expect(tx.plan.create.mock.calls[0][0].data).toMatchObject({
      gstInclusive: false,
      gstRatePercent: 18,
    });
    expect(tx.customPlanOffer.create.mock.calls[0][0].data).toMatchObject({ gstInclusive: false });
    await flush();
    const sent = sendBillingNotification.mock.calls[0][0];
    expect(sent.metadata).toMatchObject({
      basePricePaise: 75_000_00,
      totalPaise: 88_500_00,
      gstInclusive: false,
    });
    expect(sent.message).toContain('+ GST');
  });

  it('keeps GST inside the price by default, as before', async () => {
    await createCustomPlanOffer(base);
    expect(tx.plan.create.mock.calls[0][0].data.gstInclusive).toBe(true);
  });

  it('unlimited CV unlocks: no CV_UNLOCK pool, 0 on the offer, flagged', async () => {
    await createCustomPlanOffer({ ...base, cvUnlocksUnlimited: true });
    const planData = tx.plan.create.mock.calls[0][0].data;
    expect(planData.resources.create.map((r: { unit: string }) => r.unit)).not.toContain(
      'CV_UNLOCK'
    );
    expect(tx.customPlanOffer.create.mock.calls[0][0].data).toMatchObject({
      cvUnlocks: 0,
      cvUnlocksUnlimited: true,
    });
  });

  it('keeps both notes and the extras on the offer', async () => {
    await createCustomPlanOffer({
      ...base,
      customerNote: '  Price holds for a year.  ',
      internalNote: 'Discount approved by finance',
      extras: { bulkDownload: false },
    });
    expect(tx.customPlanOffer.create.mock.calls[0][0].data.metadata).toMatchObject({
      customerNote: 'Price holds for a year.',
      internalNote: 'Discount approved by finance',
      extras: { bulkDownload: false, webhooksApi: true, dedicatedSupport: true },
    });
    await flush();
    expect(sendBillingNotification.mock.calls[0][0].metadata).toMatchObject({
      customerNote: 'Price holds for a year.',
    });
    expect(sendBillingNotification.mock.calls[0][0].metadata).not.toHaveProperty('internalNote');
  });

  it('replaces the offers the customer could still act on, and archives their plans', async () => {
    prisma.quoteRequest.findUnique.mockResolvedValue({
      id: QUOTE_ID,
      companyName: 'Example Co',
      userId: 'owner-1',
      status: 'NEGOTIATING',
      offers: [
        offerRow({ id: 'sent', planId: 'p-sent', status: 'SENT' }),
        offerRow({ id: 'accepted-unpaid', planId: 'p-acc', status: 'ACCEPTED' }),
        offerRow({ id: 'paid', planId: 'p-paid', status: 'ACCEPTED', acceptedOrderId: 'order-1' }),
        offerRow({ id: 'expired', planId: 'p-exp', status: 'EXPIRED' }),
      ],
    });
    const result = await createCustomPlanOffer(base);
    expect(result.replaced).toBe(2);
    const ended = tx.customPlanOffer.update.mock.calls.map((c) => c[0]);
    expect(ended.map((u) => u.where.id)).toEqual(['sent', 'accepted-unpaid']);
    for (const u of ended) {
      expect(u.data.status).toBe('EXPIRED');
      expect(u.data.metadata).toMatchObject({ replacedById: 'offer-new' });
    }
    expect(tx.plan.update.mock.calls.map((c) => [c[0].where.id, c[0].data.status])).toEqual([
      ['p-sent', 'ARCHIVED'],
      ['p-acc', 'ARCHIVED'],
    ]);
    expect(tx.customPlanOffer.create.mock.calls[0][0].data.metadata).toMatchObject({
      replaces: ['sent', 'accepted-unpaid'],
    });
  });

  it('takes no offers on a finished quote', async () => {
    prisma.quoteRequest.findUnique.mockResolvedValue({
      id: QUOTE_ID,
      companyName: 'Example Co',
      userId: 'owner-1',
      status: 'REJECTED',
      offers: [],
    });
    await expect(createCustomPlanOffer(base)).rejects.toBeInstanceOf(ConflictError);
    expect(tx.plan.create).not.toHaveBeenCalled();
  });
});

describe('withdrawOffer', () => {
  it('ends an offer still open and archives its plan; an accepted quote negotiates again', async () => {
    prisma.customPlanOffer.findUnique.mockResolvedValue({
      ...offerRow({ status: 'ACCEPTED' }),
      quoteRequest: { id: QUOTE_ID, status: 'ACCEPTED' },
    });
    prisma.customPlanOffer.findUniqueOrThrow.mockResolvedValue({ id: 'offer-old' });
    await withdrawOffer({ offerId: 'offer-old', actorId: 'admin-1', reason: 'Wrong price' });
    const update = tx.customPlanOffer.update.mock.calls[0][0];
    expect(update.data.status).toBe('EXPIRED');
    expect(update.data.metadata).toMatchObject({
      withdrawnById: 'admin-1',
      withdrawnReason: 'Wrong price',
    });
    expect(tx.plan.update.mock.calls[0][0]).toMatchObject({
      where: { id: 'plan-old' },
      data: { status: 'ARCHIVED' },
    });
    expect(tx.quoteRequest.update.mock.calls[0][0].data).toEqual({ status: 'NEGOTIATING' });
  });

  it('refuses a paid offer', async () => {
    prisma.customPlanOffer.findUnique.mockResolvedValue({
      ...offerRow({ status: 'ACCEPTED', acceptedOrderId: 'order-1' }),
      quoteRequest: { id: QUOTE_ID, status: 'CONVERTED' },
    });
    await expect(withdrawOffer({ offerId: 'offer-old', actorId: 'a' })).rejects.toBeInstanceOf(
      ConflictError
    );
  });
});

describe('quote actions keep what the customer wrote', () => {
  it('rejecting keeps their notes, records the reason for them, and ends open offers', async () => {
    prisma.quoteRequest.findUnique.mockResolvedValue({
      id: QUOTE_ID,
      status: 'NEGOTIATING',
      additionalNotes: 'We hire mostly in Pune',
      metadata: null,
      offers: [offerRow()],
    });
    await rejectQuote(QUOTE_ID, 'Budget too low', 'admin-1');
    const data = tx.quoteRequest.update.mock.calls[0][0].data;
    expect(data).not.toHaveProperty('additionalNotes');
    expect(data.status).toBe('REJECTED');
    expect(data.metadata).toMatchObject({ rejectionReason: 'Budget too low' });
    expect(tx.customPlanOffer.update.mock.calls[0][0].data.metadata).toMatchObject({
      withdrawnReason: 'Quote rejected',
    });
  });

  it("won't reject a quote whose offer was accepted", async () => {
    prisma.quoteRequest.findUnique.mockResolvedValue({
      id: QUOTE_ID,
      status: 'ACCEPTED',
      offers: [],
    });
    await expect(rejectQuote(QUOTE_ID, 'x')).rejects.toBeInstanceOf(ConflictError);
  });

  it('marking contacted keeps their notes and the status of a quote further along', async () => {
    prisma.quoteRequest.findUnique.mockResolvedValue({ status: 'NEGOTIATING', metadata: null });
    prisma.quoteRequest.update.mockResolvedValue({});
    await markQuoteContacted(QUOTE_ID, undefined, 'admin-1');
    const data = prisma.quoteRequest.update.mock.calls[0][0].data;
    expect(data).not.toHaveProperty('additionalNotes');
    expect(data).not.toHaveProperty('status');
    expect(data.contactedAt).toBeInstanceOf(Date);
    expect(data.metadata.staffNotes[0]).toMatchObject({ kind: 'contacted', by: 'admin-1' });
  });

  it('marking a new quote contacted moves it to contacted', async () => {
    prisma.quoteRequest.findUnique.mockResolvedValue({ status: 'NEW', metadata: null });
    prisma.quoteRequest.update.mockResolvedValue({});
    await markQuoteContacted(QUOTE_ID);
    expect(prisma.quoteRequest.update.mock.calls[0][0].data.status).toBe('CONTACTED');
  });
});

describe('assignQuote', () => {
  it('assigns only to active staff', async () => {
    prisma.quoteRequest.findUnique.mockResolvedValue({ status: 'NEW' });
    prisma.user.findFirst.mockResolvedValue(null);
    await expect(assignQuote(QUOTE_ID, 'not-staff')).rejects.toBeInstanceOf(BadRequestError);
  });

  it('moves a new quote to review, keeps one further along, and can unassign', async () => {
    prisma.user.findFirst.mockResolvedValue({ id: 'admin-2' });
    prisma.quoteRequest.update.mockResolvedValue({});

    prisma.quoteRequest.findUnique.mockResolvedValue({ status: 'NEW' });
    await assignQuote(QUOTE_ID, 'admin-2');
    expect(prisma.quoteRequest.update.mock.calls[0][0].data).toEqual({
      assignedToId: 'admin-2',
      status: 'IN_REVIEW',
    });

    prisma.quoteRequest.findUnique.mockResolvedValue({ status: 'NEGOTIATING' });
    await assignQuote(QUOTE_ID, 'admin-2');
    expect(prisma.quoteRequest.update.mock.calls[1][0].data).toEqual({ assignedToId: 'admin-2' });

    await assignQuote(QUOTE_ID, null);
    expect(prisma.quoteRequest.update.mock.calls[2][0].data).toEqual({ assignedToId: null });
  });
});

describe('buying an offer plan', () => {
  it('is only for the quote’s company, after accepting, and only once', async () => {
    prisma.customPlanOffer.findFirst.mockResolvedValue(null);
    await expect(assertOfferPlanPurchasable('plan-x', 'anyone')).resolves.toBeUndefined();

    const offer = {
      status: 'ACCEPTED',
      acceptedOrderId: null,
      quoteRequest: { userId: 'owner-1' },
    };
    prisma.customPlanOffer.findFirst.mockResolvedValue(offer);
    await expect(assertOfferPlanPurchasable('p', 'owner-1')).resolves.toBeUndefined();
    await expect(assertOfferPlanPurchasable('p', 'someone-else')).rejects.toMatchObject({
      statusCode: 403,
    });

    prisma.customPlanOffer.findFirst.mockResolvedValue({ ...offer, status: 'SENT' });
    await expect(assertOfferPlanPurchasable('p', 'owner-1')).rejects.toBeInstanceOf(
      BadRequestError
    );

    prisma.customPlanOffer.findFirst.mockResolvedValue({ ...offer, acceptedOrderId: 'order-1' });
    await expect(assertOfferPlanPurchasable('p', 'owner-1')).rejects.toBeInstanceOf(ConflictError);
  });

  it('checkout reads an accepted offer’s hidden plan for its company only', async () => {
    prisma.customPlanOffer.findFirst.mockResolvedValue({
      planId: 'plan-1',
      plan: { status: 'ACTIVE' },
    });
    getPlanDtoById.mockResolvedValue({ id: 'plan-1', code: 'ENT_X' });
    await expect(getOfferPlanForUser('ENT_X', 'owner-1')).resolves.toMatchObject({ code: 'ENT_X' });
    expect(prisma.customPlanOffer.findFirst.mock.calls[0][0].where).toMatchObject({
      plan: { code: 'ENT_X', isCustom: true },
      quoteRequest: { userId: 'owner-1' },
      status: 'ACCEPTED',
      acceptedOrderId: null,
    });

    prisma.customPlanOffer.findFirst.mockResolvedValue(null);
    await expect(getOfferPlanForUser('ENT_X', 'someone-else')).rejects.toBeInstanceOf(
      NotFoundError
    );
  });

  const QUOTE_ON_OFFER = {
    id: QUOTE_ID,
    kind: 'CV_ENTERPRISE',
    companyName: 'Example Co',
    assignedToId: 'admin-1',
  };

  it('paying converts the quote and keeps the order on the offer, once', async () => {
    prisma.customPlanOffer.findFirst.mockResolvedValue({
      id: 'offer-1',
      quoteRequestId: QUOTE_ID,
      acceptedOrderId: null,
      acceptedAt: new Date('2026-11-20T00:00:00Z'),
      status: 'ACCEPTED',
      metadata: null,
      quoteRequest: QUOTE_ON_OFFER,
    });
    await markOfferPaid('plan-1', 'order-9');
    expect(tx.customPlanOffer.updateMany.mock.calls[0][0]).toMatchObject({
      where: { id: 'offer-1', acceptedOrderId: null },
      data: { acceptedOrderId: 'order-9', status: 'ACCEPTED' },
    });
    expect(tx.quoteRequest.update.mock.calls[0][0].data).toEqual({ status: 'CONVERTED' });
    expect(notificationSend).not.toHaveBeenCalled();

    // Paid again by the same order (the webhook and the verify call): nothing more
    prisma.customPlanOffer.findFirst.mockResolvedValue({
      id: 'offer-1',
      acceptedOrderId: 'order-9',
      quoteRequest: QUOTE_ON_OFFER,
    });
    await markOfferPaid('plan-1', 'order-9');
    expect(tx.customPlanOffer.updateMany).toHaveBeenCalledTimes(1);
    expect(notificationSend).not.toHaveBeenCalled();
  });

  it('a second order paying for one offer is kept, and the team told to refund one', async () => {
    prisma.customPlanOffer.findFirst.mockResolvedValue({
      id: 'offer-1',
      acceptedOrderId: 'order-9',
      quoteRequest: QUOTE_ON_OFFER,
    });
    await markOfferPaid('plan-1', 'order-10');
    expect(tx.customPlanOffer.updateMany).not.toHaveBeenCalled();
    expect(notificationSend).toHaveBeenCalledTimes(1);
    expect(notificationSend.mock.calls[0][0]).toMatchObject({
      userId: 'admin-1',
      metadata: { offerId: 'offer-1', orderId: 'order-10', why: 'paid-twice' },
    });
  });

  it('a payment on an offer staff replaced is honoured, ends the newer one, and is told', async () => {
    prisma.customPlanOffer.findFirst.mockResolvedValue({
      id: 'offer-1',
      quoteRequestId: QUOTE_ID,
      acceptedOrderId: null,
      acceptedAt: new Date('2026-11-20T00:00:00Z'),
      status: 'EXPIRED',
      metadata: { replacedById: 'offer-2' },
      quoteRequest: QUOTE_ON_OFFER,
    });
    tx.customPlanOffer.findMany.mockResolvedValue([
      { id: 'offer-2', planId: 'plan-2', metadata: null },
    ]);
    await markOfferPaid('plan-1', 'order-9');
    expect(tx.customPlanOffer.updateMany.mock.calls[0][0].data).toMatchObject({
      acceptedOrderId: 'order-9',
      status: 'ACCEPTED',
    });
    // The newer offer ends and its plan is archived: it can't be paid as well
    expect(tx.customPlanOffer.update.mock.calls[0][0]).toMatchObject({
      where: { id: 'offer-2' },
      data: { status: 'EXPIRED', metadata: { replacedById: 'offer-1', paidInstead: true } },
    });
    expect(tx.plan.update.mock.calls[0][0]).toEqual({
      where: { id: 'plan-2' },
      data: { status: 'ARCHIVED' },
    });
    expect(notificationSend.mock.calls[0][0].metadata).toMatchObject({ why: 'ended' });
  });
});

describe('accepting an offer', () => {
  const sent = {
    id: 'offer-1',
    quoteRequestId: QUOTE_ID,
    status: 'SENT',
    expiresAt: null,
    quoteRequest: { userId: 'owner-1', status: 'NEGOTIATING' },
    plan: { code: 'ENT_X', status: 'ACTIVE' },
  };

  it('accepts a sent offer whose plan is live, in one step', async () => {
    prisma.customPlanOffer.findUnique.mockResolvedValue(sent);
    await expect(acceptOffer({ offerId: 'offer-1', userId: 'owner-1' })).resolves.toEqual({
      planCode: 'ENT_X',
    });
    expect(tx.customPlanOffer.updateMany.mock.calls[0][0].where).toEqual({
      id: 'offer-1',
      status: 'SENT',
      plan: { is: { status: 'ACTIVE' } },
    });
    expect(tx.quoteRequest.update.mock.calls[0][0].data).toEqual({ status: 'ACCEPTED' });
  });

  it('loses to a withdraw or a newer offer landing at the same moment', async () => {
    prisma.customPlanOffer.findUnique.mockResolvedValue(sent);
    tx.customPlanOffer.updateMany.mockResolvedValue({ count: 0 });
    await expect(acceptOffer({ offerId: 'offer-1', userId: 'owner-1' })).rejects.toBeInstanceOf(
      BadRequestError
    );
    expect(tx.quoteRequest.update).not.toHaveBeenCalled();
  });
});

describe('guest quotes and accounts', () => {
  it('signing up with the quote’s email links it, to the company owner, and sends a waiting offer', async () => {
    prisma.quoteRequest.findMany.mockResolvedValueOnce([{ id: QUOTE_ID }]).mockResolvedValueOnce([
      {
        id: QUOTE_ID,
        companyName: 'Example Co',
        offers: [
          {
            ...offerRow({
              id: 'offer-live',
              gstInclusive: true,
              basePricePaise: 100,
              cvUnlocks: 5,
              searchResults: null,
              validityDays: 30,
              seats: 1,
              expiresAt: null,
            }),
            plan: { id: 'plan-live', code: 'ENT_X', status: 'ACTIVE' },
          },
        ],
      },
    ]);
    prisma.quoteRequest.updateMany.mockResolvedValue({ count: 1 });
    resolveBillingUserId.mockResolvedValue('owner-1');
    const linked = await linkGuestQuotesToUser('new-user', 'Buyer@Example.org ');
    expect(linked).toBe(1);
    expect(prisma.quoteRequest.findMany.mock.calls[0][0].where).toEqual({
      userId: null,
      email: { equals: 'Buyer@Example.org', mode: 'insensitive' },
    });
    expect(prisma.quoteRequest.updateMany.mock.calls[0][0]).toEqual({
      where: { id: { in: [QUOTE_ID] }, userId: null },
      data: { userId: 'owner-1' },
    });
    expect(auditLog.mock.calls[0][0]).toMatchObject({ action: 'QUOTE_ACCOUNT_LINKED' });
    await flush();
    expect(sendBillingNotification.mock.calls[0][0]).toMatchObject({
      userId: 'owner-1',
      kind: 'CUSTOM_PLAN_OFFER',
      refId: 'offer-live',
    });
  });

  it('never throws', async () => {
    prisma.quoteRequest.findMany.mockRejectedValue(new Error('db down'));
    await expect(linkGuestQuotesToUser('u', 'x@example.org')).resolves.toBe(0);
  });

  it('staff link a guest quote by email, never one on an account already', async () => {
    prisma.quoteRequest.findUnique.mockResolvedValue({ id: QUOTE_ID, userId: 'someone' });
    await expect(
      linkQuoteToAccount({ quoteId: QUOTE_ID, email: 'a@b.org', actorId: 'admin' })
    ).rejects.toBeInstanceOf(ConflictError);

    prisma.quoteRequest.findUnique.mockResolvedValue({ id: QUOTE_ID, userId: null });
    prisma.user.findFirst.mockResolvedValue(null);
    await expect(
      linkQuoteToAccount({ quoteId: QUOTE_ID, email: 'a@b.org', actorId: 'admin' })
    ).rejects.toBeInstanceOf(NotFoundError);

    prisma.user.findFirst.mockResolvedValue({ id: 'emp-1', isActive: true });
    prisma.quoteRequest.updateMany.mockResolvedValue({ count: 1 });
    prisma.quoteRequest.findMany.mockResolvedValue([]);
    prisma.quoteRequest.findUniqueOrThrow.mockResolvedValue({ userId: 'emp-1' });
    await expect(
      linkQuoteToAccount({ quoteId: QUOTE_ID, email: 'a@b.org', actorId: 'admin' })
    ).resolves.toEqual({ userId: 'emp-1' });
  });
});

describe('what the customer reads', () => {
  it('their offer with its inclusions and our note, never the internal note or their IP', async () => {
    prisma.quoteRequest.findFirst.mockResolvedValue({
      id: QUOTE_ID,
      status: 'REJECTED',
      ipAddress: '203.0.113.9',
      userAgent: 'UA',
      assignedToId: 'admin-1',
      metadata: { rejectionReason: 'Budget too low', staffNotes: [{ kind: 'rejected' }] },
      assistedHiringRequests: [],
      offers: [
        {
          ...offerRow({
            id: 'o1',
            status: 'ACCEPTED',
            basePricePaise: 100_000,
            gstInclusive: false,
          }),
          createdById: 'admin-1',
          metadata: { customerNote: 'Hi', internalNote: 'secret' },
          plan: {
            code: 'ENT_X',
            features: [{ label: 'CV Database Access' }, { label: 'Bulk CV Download' }],
          },
        },
        {
          ...offerRow({ id: 'o0', status: 'EXPIRED', gstInclusive: true, basePricePaise: 50 }),
          createdById: 'admin-1',
          metadata: { replacedById: 'o1' },
          plan: { code: 'ENT_Y', features: [] },
        },
      ],
    });
    const quote = await getQuoteForUser(QUOTE_ID, 'owner-1');
    expect(quote).not.toHaveProperty('ipAddress');
    expect(quote).not.toHaveProperty('userAgent');
    expect(quote).not.toHaveProperty('assignedToId');
    expect(quote).not.toHaveProperty('metadata');
    expect(quote.rejectionReason).toBe('Budget too low');
    const [latest, replaced] = quote.offers;
    expect(latest).toMatchObject({
      customerNote: 'Hi',
      inclusions: ['CV Database Access', 'Bulk CV Download'],
      totalPaise: 118_000,
      planCode: 'ENT_X',
      paid: false,
      replaced: false,
    });
    expect(latest).not.toHaveProperty('metadata');
    expect(latest).not.toHaveProperty('createdById');
    expect(JSON.stringify(quote)).not.toContain('secret');
    expect(replaced).toMatchObject({ replaced: true, planCode: null });
  });

  it('works out the total with GST on top', () => {
    expect(offerTotalPaise(75_000_00, true)).toBe(75_000_00);
    expect(offerTotalPaise(75_000_00, false)).toBe(88_500_00);
  });
});

describe('the offer email', () => {
  const args = {
    name: 'Test Person',
    companyName: 'Example Co',
    totalPaise: 88_500_00,
    validityDays: 365,
    cvUnlocks: 0,
    seats: 5,
    offerExpiresAt: '2026-12-01T10:00:00.000Z',
    acceptUrl: 'https://example.test/billing/quote/q1',
  };

  it('shows a "+ GST" price, unlimited unlocks, what is included and our note, escaped', () => {
    const html = customPlanOfferEmail({
      ...args,
      basePricePaise: 75_000_00,
      gstInclusive: false,
      cvUnlocksUnlimited: true,
      inclusions: ['Bulk CV Download', '<b>API</b>'],
      customerNote: 'Line one\n<script>x</script>',
    }).html;
    expect(html).toContain('+ GST');
    expect(html).toContain('CV Unlocks: <strong>Unlimited</strong>');
    expect(html).toContain('Bulk CV Download');
    // esc() writes characters as numeric entities
    expect(html).toContain('&#60;b&#62;API&#60;/b&#62;');
    expect(html).toContain('Line one<br/>');
    expect(html).not.toContain('<script>');
  });

  it('reads as before for an offer priced with GST inside', () => {
    const html = customPlanOfferEmail({ ...args, cvUnlocks: 1000 }).html;
    expect(html).toContain('(incl. GST)');
    expect(html).not.toContain('+ GST');
    expect(html).toContain('CV Unlocks: <strong>1000</strong>');
  });
});
