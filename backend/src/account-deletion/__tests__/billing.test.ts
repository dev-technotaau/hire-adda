/**
 * Autopay and invoices of an account being deleted (account-deletion/billing.ts,
 * 23 Dec 2026).
 */
const prisma = {
  subscription: { findMany: jest.fn(), update: jest.fn() },
  entitlement: { updateMany: jest.fn() },
  invoice: { findMany: jest.fn(), update: jest.fn() },
};
const cancelSubscription = jest.fn();
const fetchAtRazorpay = jest.fn();

jest.mock('../../config/prisma', () => ({ prisma }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../services/subscription.service', () => ({
  cancelSubscription: (...a: unknown[]) => cancelSubscription(...a),
}));

jest.mock('../../config/razorpay', () => ({
  getRazorpayClient: () => ({
    subscriptions: { fetch: (...a: unknown[]) => fetchAtRazorpay(...a) },
  }),
}));

import { keepInvoiceBuyers, stopAutopay } from '../billing';

beforeEach(() => {
  jest.clearAllMocks();
  prisma.subscription.findMany.mockResolvedValue([]);
  prisma.entitlement.updateMany.mockResolvedValue({ count: 0 });
  prisma.invoice.findMany.mockResolvedValue([]);
  cancelSubscription.mockResolvedValue({});
  fetchAtRazorpay.mockResolvedValue({ status: 'active' });
});

const sub = (id: string, status: string) => ({
  id,
  status,
  razorpaySubscriptionId: `rzp_${id}`,
});
const statusesAskedFor = () => prisma.subscription.findMany.mock.calls[0][0].where.status.in;

describe('stopAutopay', () => {
  it('lets a paid month run out while they can still keep the account', async () => {
    prisma.subscription.findMany.mockResolvedValue([
      sub('running', 'ACTIVE'),
      sub('unpaid', 'CREATED'),
    ]);
    await expect(stopAutopay('user-1')).resolves.toEqual({ stopped: 2, failed: 0 });
    expect(
      cancelSubscription.mock.calls.map(([a]) => [a.subscriptionId, a.cancelImmediately])
    ).toEqual([
      ['running', false],
      ['unpaid', true],
    ]);
  });

  it('leaves a paused plan alone until the account goes: its paid time would end', async () => {
    await stopAutopay('user-1');
    expect(statusesAskedFor()).not.toContain('PAUSED');
    prisma.subscription.findMany.mockClear();
    await stopAutopay('user-1', { now: true });
    expect(statusesAskedFor()).toContain('PAUSED');
  });

  it('ends everything when the account goes', async () => {
    prisma.subscription.findMany.mockResolvedValue([sub('running', 'ACTIVE')]);
    await stopAutopay('user-1', { now: true });
    expect(cancelSubscription).toHaveBeenCalledWith(
      expect.objectContaining({
        subscriptionId: 'running',
        userId: 'user-1',
        cancelImmediately: true,
      })
    );
  });

  it('says how many it could not stop, and goes on with the rest', async () => {
    prisma.subscription.findMany.mockResolvedValue([sub('a', 'ACTIVE'), sub('b', 'ACTIVE')]);
    cancelSubscription.mockRejectedValueOnce(new Error('Razorpay is down'));
    fetchAtRazorpay.mockRejectedValue(new Error('Razorpay is down'));
    await expect(stopAutopay('user-1')).resolves.toEqual({ stopped: 1, failed: 1 });
  });

  it('closes one that had ended at Razorpay without us hearing, instead of failing for good', async () => {
    prisma.subscription.findMany.mockResolvedValue([sub('a', 'ACTIVE')]);
    cancelSubscription.mockRejectedValue(new Error('Subscription is not cancellable'));
    fetchAtRazorpay.mockResolvedValue({ status: 'completed' });
    await expect(stopAutopay('user-1')).resolves.toEqual({ stopped: 1, failed: 0 });
    expect(prisma.subscription.update).toHaveBeenCalledWith({
      where: { id: 'a' },
      data: expect.objectContaining({ status: 'COMPLETED', autoRenew: false }),
    });
  });
});

describe('keepInvoiceBuyers', () => {
  const invoice = (over: Record<string, unknown> = {}) => ({
    id: 'inv-1',
    buyerLegalName: null,
    metadata: { orderReceiptNumber: 'HA-1' },
    billingAddress: null,
    gstRequests: [],
    user: { firstName: 'Priya', lastName: 'Nair', email: 'priya@example.com' },
    ...over,
  });

  it('writes who it was made out to on the invoice, and keeps what it had', async () => {
    prisma.invoice.findMany.mockResolvedValue([
      invoice({
        billingAddress: {
          line1: '12 MG Road',
          line2: null,
          city: 'Pune',
          stateName: 'Maharashtra',
          pincode: '411001',
          country: 'India',
        },
      }),
    ]);
    await keepInvoiceBuyers('user-1');
    const { metadata } = prisma.invoice.update.mock.calls[0][0].data;
    expect(metadata).toEqual({
      orderReceiptNumber: 'HA-1',
      buyer: {
        name: 'Priya Nair',
        line1: '12 MG Road',
        line2: null,
        city: 'Pune',
        stateName: 'Maharashtra',
        pincode: '411001',
        country: 'India',
      },
    });
    expect(JSON.stringify(metadata)).not.toContain('priya@example.com');
  });

  it('keeps the address a GST invoice was asked for with, while staff haven’t answered', async () => {
    const address = {
      line1: '4 Ring Road',
      line2: null,
      city: 'Surat',
      stateName: 'Gujarat',
      pincode: '395001',
      country: 'India',
    };
    prisma.invoice.findMany.mockResolvedValue([
      invoice({ gstRequests: [{ legalName: 'Nair Traders', billingAddress: address }] }),
    ]);
    await keepInvoiceBuyers('user-1');
    const { metadata } = prisma.invoice.update.mock.calls[0][0].data;
    expect(metadata.gstBuyer).toEqual({ name: 'Nair Traders', ...address });
    expect(metadata.buyer).toMatchObject({ name: 'Priya Nair', line1: null });
  });

  it('leaves one it has written already: the address is gone by then', async () => {
    prisma.invoice.findMany.mockResolvedValue([
      invoice({ metadata: { buyer: { name: 'Priya' } } }),
    ]);
    await keepInvoiceBuyers('user-1');
    expect(prisma.invoice.update).not.toHaveBeenCalled();
  });
});
