/**
 * GST invoices a business can claim input tax credit on (23 Nov 2026):
 *   - gst-buyer: a saved address as the buyer (GSTIN checked and registered
 *     in the address's state), IGST across states, CGST + SGST inside ours,
 *     and the registration a subscription keeps for its renewals;
 *   - gst-invoice.service: a credit note for each processed refund (each tax
 *     head's share, the last refund taking exactly what's left), and a past
 *     invoice re-issued with a GSTIN on request (credit note + new invoice),
 *     allowed until 30 November after its financial year;
 *   - gst-report.service: the month's GSTR-1 sections and their CSV files;
 *   - the financial year on India's calendar.
 * GSTINs here are made up (placeholder PAN ABCDE1234F) with a valid check
 * character.
 */
import { InvoiceStatus, InvoiceType } from '@prisma/client';

const tx = {
  $queryRaw: jest.fn(),
  invoice: {
    findFirst: jest.fn(),
    findMany: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  invoiceLine: { create: jest.fn() },
  gstInvoiceRequest: { updateMany: jest.fn(), update: jest.fn() },
  payment: { updateMany: jest.fn() },
  order: { update: jest.fn() },
  subscription: { findUnique: jest.fn(), update: jest.fn() },
};
const prisma = {
  invoice: { findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn() },
  refund: { findUnique: jest.fn() },
  billingAddress: { findFirst: jest.fn() },
  gstInvoiceRequest: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  },
  user: { findMany: jest.fn() },
  $transaction: jest.fn(),
};
const enqueueInvoicePdf = jest.fn();
const settleWorkItem = jest.fn();
const notify = jest.fn();
const numbers: Record<string, number> = {};

jest.mock('../../config/prisma', () => ({ prisma }));
jest.mock('../../config/env', () => ({
  env: {
    HA_FY_START_MONTH: 4,
    HA_BILLING_STATE_CODE: '03',
    HA_INVOICE_PREFIX: 'HA',
    HA_GSTIN: '03ABCDE1234F1ZA',
    HA_LEGAL_NAME: 'Example Seller',
    FRONTEND_URL: 'https://hireadda.in',
  },
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../invoice.service', () => ({
  enqueueInvoicePdf: (...a: unknown[]) => enqueueInvoicePdf(...a),
}));
jest.mock('../staff-work-items', () => ({
  workItem: () => ({}),
  settleWorkItem: (...a: unknown[]) => settleWorkItem(...a),
}));
jest.mock('../notification.service', () => ({
  notificationService: { send: (...a: unknown[]) => notify(...a) },
}));
jest.mock('../receipt-sequence.service', () => ({
  nextReceiptNumber: async (prefix: string) => {
    numbers[prefix] = (numbers[prefix] ?? 0) + 1;
    const formatted = `${prefix}/2026-27/${String(numbers[prefix]).padStart(5, '0')}`;
    return { financialYear: '2026-27', prefix, number: numbers[prefix], formatted };
  },
}));

import {
  addressGstProblem,
  regionForPlaceOfSupply,
  splitTax,
  subscriptionGstBuyer,
  subscriptionGstOf,
  withSubscriptionGst,
} from '../gst-buyer';
import {
  approveGstInvoiceRequest,
  creditAmounts,
  declineGstInvoiceRequest,
  gstCorrectionDeadline,
  gstRequestEligibility,
  issueCreditNoteForRefund,
  requestGstInvoice,
} from '../gst-invoice.service';
import { buildGstReport, gstReportCsv, monthBounds } from '../gst-report.service';
import { getFinancialYear } from '../pricing.service';

const MH_GSTIN = '27ABCDE1234F1Z0';
const PB_GSTIN = '03ABCDE1234F1ZA';

const ADDRESS = {
  id: 'addr-1',
  userId: 'owner-1',
  gstNumber: MH_GSTIN,
  legalName: 'Acme Hiring Pvt Ltd',
  stateCode: '27',
  stateName: 'Maharashtra',
};

/** ₹499 incl. 18% GST, sold in Punjab (our state) to a buyer without a GSTIN */
const INVOICE = {
  id: 'inv-1',
  invoiceNumber: 'HA/2026-27/00003',
  userId: 'owner-1',
  orderId: 'order-1',
  subscriptionId: null,
  billingAddressId: null,
  type: InvoiceType.TAX_INVOICE,
  status: InvoiceStatus.ISSUED,
  sellerGstin: PB_GSTIN,
  sellerLegalName: 'Example Seller',
  sellerStateCode: '03',
  buyerGstin: null,
  buyerLegalName: null,
  buyerStateCode: '03',
  placeOfSupply: '03',
  taxRegion: 'IN_INTRA_STATE' as const,
  hsnCode: '998314',
  subtotalPaise: 42_288,
  discountPaise: 0,
  taxableAmountPaise: 42_288,
  cgstPaise: 3_806,
  sgstPaise: 3_806,
  igstPaise: 0,
  cessPaise: 0,
  totalPaise: 49_900,
  paidPaise: 49_900,
  refundedPaise: 0,
  currency: 'INR',
  gstPercent: 18,
  periodStart: null,
  periodEnd: null,
  issuedAt: new Date('2026-11-05T06:00:00Z'),
  createdAt: new Date('2026-11-05T06:00:00Z'),
  metadata: { orderReceiptNumber: 'HA-ORD/2026-27/00007', razorpayOrderId: 'order_rzp_1' },
  lines: [
    {
      id: 'line-1',
      description: 'Job Posting Basic (JOB_BASIC) — 30 days',
      hsnCode: '998314',
      sacCode: '998314',
      quantity: 1,
      unitPricePaise: 42_288,
      discountPaise: 0,
      taxableAmountPaise: 42_288,
      gstPercent: 18,
      cgstPaise: 3_806,
      sgstPaise: 3_806,
      igstPaise: 0,
      cessPaise: 0,
      totalPaise: 49_900,
    },
  ],
};

const amounts = (row: {
  taxableAmountPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  cessPaise: number;
  totalPaise: number;
}) => ({
  taxableAmountPaise: row.taxableAmountPaise,
  cgstPaise: row.cgstPaise,
  sgstPaise: row.sgstPaise,
  igstPaise: row.igstPaise,
  cessPaise: row.cessPaise,
  totalPaise: row.totalPaise,
});
const NONE = {
  taxableAmountPaise: 0,
  cgstPaise: 0,
  sgstPaise: 0,
  igstPaise: 0,
  cessPaise: 0,
  totalPaise: 0,
};

beforeEach(() => {
  jest.clearAllMocks();
  for (const key of Object.keys(numbers)) delete numbers[key];
  prisma.$transaction.mockImplementation(async (arg: unknown) =>
    typeof arg === 'function'
      ? (arg as (t: typeof tx) => unknown)(tx)
      : Promise.all(arg as unknown[])
  );
  tx.invoice.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    id: `doc-${String(data.invoiceNumber)}`,
    createdAt: new Date(),
    ...data,
  }));
  tx.invoice.findMany.mockResolvedValue([]);
  tx.invoice.findFirst.mockResolvedValue(null);
  enqueueInvoicePdf.mockResolvedValue(undefined);
  notify.mockResolvedValue(undefined);
  prisma.user.findMany.mockResolvedValue([]);
});

// =====================================================================

describe('the buyer from a saved address (gst-buyer)', () => {
  it('a GSTIN registered in the address state, with a legal name, is fine', () => {
    expect(addressGstProblem(ADDRESS)).toBeNull();
  });
  it('a typo (wrong check character) is caught', () => {
    expect(addressGstProblem({ ...ADDRESS, gstNumber: '27ABCDE1234F1Z1' })).toMatch(/typo/);
  });
  it('a GSTIN from another state than the address is refused, naming the state', () => {
    const problem = addressGstProblem({ ...ADDRESS, stateCode: '03', stateName: 'Punjab' });
    expect(problem).toMatch(/registered in Maharashtra/);
    expect(problem).toMatch(/Punjab/);
  });
  it('the legal name and the GSTIN are both needed', () => {
    expect(addressGstProblem({ ...ADDRESS, legalName: '  ' })).toMatch(/legal name/);
    expect(addressGstProblem({ ...ADDRESS, gstNumber: null })).toMatch(/Add your GSTIN/);
  });
  it('CGST + SGST inside our state (Punjab), IGST outside it', () => {
    expect(regionForPlaceOfSupply('03')).toBe('IN_INTRA_STATE');
    expect(regionForPlaceOfSupply('27')).toBe('IN_INTER_STATE');
  });
  it('splits a tax amount exactly', () => {
    expect(splitTax(7_613, 'IN_INTRA_STATE')).toEqual({
      cgstPaise: 3_807,
      sgstPaise: 3_806,
      igstPaise: 0,
    });
    expect(splitTax(7_613, 'IN_INTER_STATE')).toEqual({
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 7_613,
    });
  });
});

describe("a subscription's registration for its renewal invoices", () => {
  const buyer = {
    gstin: MH_GSTIN,
    legalName: 'Acme Hiring Pvt Ltd',
    stateCode: '27',
    billingAddressId: 'addr-1',
  };
  it('is saved beside what the metadata had, and read back', () => {
    const metadata = withSubscriptionGst({ source: 'web_checkout' }, buyer);
    expect(metadata).toMatchObject({ source: 'web_checkout', gstInvoice: { gstin: MH_GSTIN } });
    expect(subscriptionGstOf(metadata)).toEqual(buyer);
  });
  it('null takes it off; a saved GSTIN that no longer checks out reads as none', () => {
    expect(withSubscriptionGst({ gstInvoice: buyer, source: 'x' }, null)).toEqual({ source: 'x' });
    expect(subscriptionGstOf({ gstInvoice: { ...buyer, gstin: '27ABCDE1234F1Z1' } })).toBeNull();
  });
  it('the address as it is now wins: a corrected name applies, a GSTIN taken off stops it', async () => {
    const metadata = withSubscriptionGst({}, buyer);
    prisma.billingAddress.findFirst.mockResolvedValueOnce({
      ...ADDRESS,
      legalName: 'Acme Hiring Private Limited',
    });
    expect((await subscriptionGstBuyer('owner-1', metadata))?.legalName).toBe(
      'Acme Hiring Private Limited'
    );
    prisma.billingAddress.findFirst.mockResolvedValueOnce({ ...ADDRESS, gstNumber: null });
    expect(await subscriptionGstBuyer('owner-1', metadata)).toBeNull();
    prisma.billingAddress.findFirst.mockResolvedValueOnce(null);
    expect(await subscriptionGstBuyer('owner-1', metadata)).toEqual(buyer);
  });
});

// =====================================================================

describe('credit amounts', () => {
  it("a partial refund takes each head's share; the rounding stays in the taxable value", () => {
    expect(creditAmounts(amounts(INVOICE), NONE, 20_000)).toEqual({
      taxableAmountPaise: 16_950,
      cgstPaise: 1_525,
      sgstPaise: 1_525,
      igstPaise: 0,
      cessPaise: 0,
      totalPaise: 20_000,
    });
  });
  it('the refund reaching what is left takes exactly that, so the notes add up to the invoice', () => {
    const first = creditAmounts(amounts(INVOICE), NONE, 20_000);
    const last = creditAmounts(amounts(INVOICE), first, 29_900);
    expect(last.totalPaise).toBe(29_900);
    for (const head of Object.keys(NONE) as Array<keyof typeof NONE>) {
      expect(first[head] + last[head]).toBe(amounts(INVOICE)[head]);
    }
  });
  it('never more than the invoice; nothing for nothing', () => {
    expect(creditAmounts(amounts(INVOICE), NONE, 99_999)).toEqual(amounts(INVOICE));
    expect(creditAmounts(amounts(INVOICE), NONE, 0).totalPaise).toBe(0);
  });
});

describe('issueCreditNoteForRefund', () => {
  beforeEach(() => {
    prisma.refund.findUnique.mockResolvedValue({
      id: 'refund-1',
      status: 'PROCESSED',
      amountPaise: 20_000,
      reason: 'USER_REQUESTED',
      razorpayRefundId: 'rfnd_1',
      orderId: 'order-1',
      payment: { invoiceId: 'inv-1' },
    });
    prisma.invoice.findUnique.mockResolvedValue(INVOICE);
  });

  it('writes a CN-series credit note against the invoice, with its share of tax', async () => {
    const note = await issueCreditNoteForRefund('refund-1');
    expect(note?.invoiceNumber).toBe('CN/2026-27/00001');
    expect(tx.$queryRaw).toHaveBeenCalled();
    const data = tx.invoice.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      type: 'CREDIT_NOTE',
      orderId: 'order-1',
      placeOfSupply: '03',
      taxRegion: 'IN_INTRA_STATE',
      taxableAmountPaise: 16_950,
      cgstPaise: 1_525,
      sgstPaise: 1_525,
      totalPaise: 20_000,
      metadata: {
        relatedInvoiceId: 'inv-1',
        relatedInvoiceNumber: 'HA/2026-27/00003',
        refundId: 'refund-1',
        refundReason: 'Partial refund: Refund on request',
        kind: 'REFUND',
      },
    });
    expect(tx.invoiceLine.create.mock.calls[0][0].data.description).toMatch(
      /^Credit against invoice HA\/2026-27\/00003: Job Posting Basic/
    );
    expect(enqueueInvoicePdf).toHaveBeenCalledWith(note?.id);
  });

  it('once per refund', async () => {
    tx.invoice.findFirst.mockResolvedValueOnce({ id: 'cn-existing' });
    expect(await issueCreditNoteForRefund('refund-1')).toBeNull();
    expect(tx.invoice.create).not.toHaveBeenCalled();
  });

  it('a refund not processed, or with no tax invoice, writes nothing', async () => {
    prisma.refund.findUnique.mockResolvedValueOnce({ id: 'refund-1', status: 'PENDING' });
    expect(await issueCreditNoteForRefund('refund-1')).toBeNull();
    prisma.invoice.findUnique.mockResolvedValueOnce(null);
    prisma.invoice.findFirst.mockResolvedValueOnce(null);
    expect(await issueCreditNoteForRefund('refund-1')).toBeNull();
    expect(tx.invoice.create).not.toHaveBeenCalled();
  });

  it('an invoice re-issued with a GSTIN: the refund credits the one that replaced it', async () => {
    prisma.invoice.findUnique
      .mockResolvedValueOnce({ ...INVOICE, metadata: { replacedByInvoiceId: 'inv-2' } })
      .mockResolvedValueOnce({
        ...INVOICE,
        id: 'inv-2',
        invoiceNumber: 'HA/2026-27/00009',
        buyerGstin: MH_GSTIN,
        taxRegion: 'IN_INTER_STATE',
        placeOfSupply: '27',
        cgstPaise: 0,
        sgstPaise: 0,
        igstPaise: 7_612,
      });
    await issueCreditNoteForRefund('refund-1');
    expect(tx.invoice.create.mock.calls[0][0].data).toMatchObject({
      buyerGstin: MH_GSTIN,
      placeOfSupply: '27',
      // 7,612 × 20,000 / 49,900 = 3,050.9
      igstPaise: 3_051,
      taxableAmountPaise: 16_949,
      cgstPaise: 0,
      metadata: { relatedInvoiceNumber: 'HA/2026-27/00009' },
    });
  });
});

// =====================================================================

describe('until when a past invoice can be re-issued', () => {
  it('30 November after the financial year, end of the day India time', () => {
    expect(gstCorrectionDeadline(new Date('2026-11-05T06:00:00Z')).toISOString()).toBe(
      '2027-11-30T18:29:59.999Z'
    );
  });
  it("the year turns at midnight India time on 1 April, not UTC's", () => {
    // 1 Apr 2026, 00:30 IST: financial year 2026-27
    expect(gstCorrectionDeadline(new Date('2026-03-31T19:00:00Z')).toISOString()).toBe(
      '2027-11-30T18:29:59.999Z'
    );
    // 31 Mar 2026, 23:30 IST: still 2025-26
    expect(gstCorrectionDeadline(new Date('2026-03-31T18:00:00Z')).toISOString()).toBe(
      '2026-11-30T18:29:59.999Z'
    );
  });
});

describe('which invoices can be re-issued with a GSTIN', () => {
  const now = new Date('2026-11-23T10:00:00Z');
  it('a tax invoice with GST, no refund, in time', () => {
    expect(gstRequestEligibility(INVOICE, now)).toMatchObject({ allowed: true, reason: null });
  });
  it('not a credit note, a cancelled or already re-issued invoice', () => {
    expect(gstRequestEligibility({ ...INVOICE, type: InvoiceType.CREDIT_NOTE }, now).allowed).toBe(
      false
    );
    expect(gstRequestEligibility({ ...INVOICE, status: InvoiceStatus.VOIDED }, now).allowed).toBe(
      false
    );
    expect(
      gstRequestEligibility(
        { ...INVOICE, metadata: { replacedByInvoiceNumber: 'HA/2026-27/00009' } },
        now
      ).reason
    ).toMatch(/re-issued as HA\/2026-27\/00009/);
  });
  it('not with a refund against it, nor without GST charged', () => {
    expect(gstRequestEligibility({ ...INVOICE, refundedPaise: 100 }, now).reason).toMatch(/refund/);
    expect(gstRequestEligibility(INVOICE, now, 500).allowed).toBe(false);
    expect(
      gstRequestEligibility(
        { ...INVOICE, taxRegion: 'INTERNATIONAL', cgstPaise: 0, sgstPaise: 0 },
        now
      ).reason
    ).toMatch(/No GST/);
  });
  it('not after the deadline, which it names', () => {
    const late = gstRequestEligibility(INVOICE, new Date('2027-12-01T00:00:00Z'));
    expect(late.allowed).toBe(false);
    expect(late.reason).toMatch(/30 Nov 2027/);
  });
});

describe('requestGstInvoice', () => {
  beforeEach(() => {
    prisma.invoice.findFirst.mockResolvedValue(INVOICE);
    prisma.invoice.findMany.mockResolvedValue([]);
    prisma.billingAddress.findFirst.mockResolvedValue(ADDRESS);
    prisma.gstInvoiceRequest.findFirst.mockResolvedValue(null);
    prisma.gstInvoiceRequest.create.mockImplementation(async ({ data }: { data: object }) => ({
      id: 'req-1',
      ...data,
    }));
    prisma.user.findMany.mockResolvedValue([{ id: 'admin-1' }]);
  });

  it("records the address's GSTIN, name and state, and tells staff", async () => {
    const request = await requestGstInvoice({
      invoiceId: 'inv-1',
      userId: 'owner-1',
      requestedById: 'member-1',
      billingAddressId: 'addr-1',
      note: '  for our books  ',
    });
    expect(request).toMatchObject({
      invoiceId: 'inv-1',
      userId: 'owner-1',
      requestedById: 'member-1',
      gstin: MH_GSTIN,
      legalName: 'Acme Hiring Pvt Ltd',
      stateCode: '27',
      note: 'for our books',
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'admin-1', link: '/super-admin/billing/gst?tab=requests' })
    );
  });

  it('asking again updates the open request instead of opening another', async () => {
    prisma.gstInvoiceRequest.findFirst.mockResolvedValueOnce({ id: 'req-open' });
    prisma.gstInvoiceRequest.update.mockResolvedValueOnce({ id: 'req-open' });
    await requestGstInvoice({
      invoiceId: 'inv-1',
      userId: 'owner-1',
      requestedById: 'owner-1',
      billingAddressId: 'addr-1',
    });
    expect(prisma.gstInvoiceRequest.update).toHaveBeenCalled();
    expect(prisma.gstInvoiceRequest.create).not.toHaveBeenCalled();
  });

  it('refused: an address whose GSTIN is from another state, or details the invoice has', async () => {
    prisma.billingAddress.findFirst.mockResolvedValueOnce({
      ...ADDRESS,
      stateCode: '03',
      stateName: 'Punjab',
    });
    await expect(
      requestGstInvoice({
        invoiceId: 'inv-1',
        userId: 'owner-1',
        requestedById: 'owner-1',
        billingAddressId: 'addr-1',
      })
    ).rejects.toThrow(/registered in Maharashtra/);
    prisma.invoice.findFirst.mockResolvedValueOnce({
      ...INVOICE,
      buyerGstin: MH_GSTIN,
      buyerLegalName: 'Acme Hiring Pvt Ltd',
    });
    await expect(
      requestGstInvoice({
        invoiceId: 'inv-1',
        userId: 'owner-1',
        requestedById: 'owner-1',
        billingAddressId: 'addr-1',
      })
    ).rejects.toThrow(/already carries/);
  });

  it("someone else's invoice is not found", async () => {
    prisma.invoice.findFirst.mockResolvedValueOnce(null);
    await expect(
      requestGstInvoice({
        invoiceId: 'inv-1',
        userId: 'other',
        requestedById: 'other',
        billingAddressId: 'addr-1',
      })
    ).rejects.toThrow(/not found/);
  });
});

describe('approveGstInvoiceRequest', () => {
  const PENDING = {
    id: 'req-1',
    invoiceId: 'inv-1',
    userId: 'owner-1',
    status: 'PENDING',
    gstin: MH_GSTIN,
    legalName: 'Acme Hiring Pvt Ltd',
    stateCode: '27',
    billingAddressId: 'addr-1',
  };
  beforeEach(() => {
    prisma.gstInvoiceRequest.findUnique.mockResolvedValue(PENDING);
    tx.gstInvoiceRequest.updateMany.mockResolvedValue({ count: 1 });
    tx.invoice.findUnique.mockResolvedValue(INVOICE);
    tx.gstInvoiceRequest.update.mockImplementation(async ({ data }: { data: object }) => ({
      ...PENDING,
      status: 'DONE',
      ...data,
    }));
  });

  it('credits the whole invoice and issues a new one with the GSTIN, tax moved to IGST', async () => {
    const result = await approveGstInvoiceRequest({ requestId: 'req-1', actorId: 'staff-1' });
    expect(result.creditNote.invoiceNumber).toBe('CN/2026-27/00001');
    expect(result.invoice.invoiceNumber).toBe('HA/2026-27/00001');

    const [noteCall, invoiceCall] = tx.invoice.create.mock.calls.map((c) => c[0].data);
    expect(noteCall).toMatchObject({
      type: 'CREDIT_NOTE',
      totalPaise: 49_900,
      cgstPaise: 3_806,
      sgstPaise: 3_806,
      metadata: { kind: 'GST_REISSUE', relatedInvoiceId: 'inv-1', gstRequestId: 'req-1' },
    });
    expect(invoiceCall).toMatchObject({
      type: 'TAX_INVOICE',
      buyerGstin: MH_GSTIN,
      buyerLegalName: 'Acme Hiring Pvt Ltd',
      billingAddressId: 'addr-1',
      placeOfSupply: '27',
      taxRegion: 'IN_INTER_STATE',
      taxableAmountPaise: 42_288,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 7_612,
      totalPaise: 49_900,
      paidPaise: 49_900,
      metadata: {
        orderReceiptNumber: 'HA-ORD/2026-27/00007',
        replacesInvoiceNumber: 'HA/2026-27/00003',
        replacesCreditNoteNumber: 'CN/2026-27/00001',
      },
    });
    // its line moves to IGST too
    expect(tx.invoiceLine.create.mock.calls[1][0].data).toMatchObject({
      igstPaise: 7_612,
      cgstPaise: 0,
      totalPaise: 49_900,
    });
    // the old invoice points at both; the payment and order follow
    expect(tx.invoice.update.mock.calls[0][0].data.metadata).toMatchObject({
      replacedByInvoiceNumber: 'HA/2026-27/00001',
      creditNoteNumber: 'CN/2026-27/00001',
      orderReceiptNumber: 'HA-ORD/2026-27/00007',
    });
    expect(tx.payment.updateMany).toHaveBeenCalledWith({
      where: { invoiceId: 'inv-1' },
      data: { invoiceId: result.invoice.id },
    });
    expect(tx.order.update.mock.calls[0][0].data).toEqual({
      gstNumber: MH_GSTIN,
      legalName: 'Acme Hiring Pvt Ltd',
      billingAddressId: 'addr-1',
      placeOfSupplyState: '27',
    });
    expect(enqueueInvoicePdf).toHaveBeenCalledTimes(2);
    expect(settleWorkItem).toHaveBeenCalledWith('gst-invoice-request', 'req-1');
  });

  it('a subscription invoice: its renewals carry the GSTIN from now on', async () => {
    tx.invoice.findUnique.mockResolvedValueOnce({
      ...INVOICE,
      orderId: null,
      subscriptionId: 'sub-1',
    });
    tx.subscription.findUnique.mockResolvedValueOnce({ metadata: { source: 'web_checkout' } });
    await approveGstInvoiceRequest({ requestId: 'req-1', actorId: 'staff-1' });
    expect(tx.subscription.update.mock.calls[0][0].data.metadata).toMatchObject({
      source: 'web_checkout',
      gstInvoice: { gstin: MH_GSTIN, stateCode: '27', billingAddressId: 'addr-1' },
    });
    expect(tx.order.update).not.toHaveBeenCalled();
  });

  it('a GSTIN in our own state keeps CGST + SGST', async () => {
    prisma.gstInvoiceRequest.findUnique.mockResolvedValueOnce({
      ...PENDING,
      gstin: PB_GSTIN,
      stateCode: '03',
    });
    await approveGstInvoiceRequest({ requestId: 'req-1', actorId: 'staff-1' });
    expect(tx.invoice.create.mock.calls[1][0].data).toMatchObject({
      taxRegion: 'IN_INTRA_STATE',
      cgstPaise: 3_806,
      sgstPaise: 3_806,
      igstPaise: 0,
    });
  });

  it('handled once: a second approval is refused', async () => {
    tx.gstInvoiceRequest.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      approveGstInvoiceRequest({ requestId: 'req-1', actorId: 'staff-1' })
    ).rejects.toThrow(/already been handled/);
    expect(tx.invoice.create).not.toHaveBeenCalled();
  });

  it('an invoice refunded meanwhile is not re-issued', async () => {
    tx.invoice.findUnique.mockResolvedValueOnce({ ...INVOICE, refundedPaise: 10_000 });
    await expect(
      approveGstInvoiceRequest({ requestId: 'req-1', actorId: 'staff-1' })
    ).rejects.toThrow(/refund/);
    expect(tx.invoice.create).not.toHaveBeenCalled();
  });
});

describe('declineGstInvoiceRequest', () => {
  it('records why and tells the customer, by email when verified', async () => {
    prisma.gstInvoiceRequest.updateMany.mockResolvedValueOnce({ count: 1 });
    prisma.gstInvoiceRequest.findUnique.mockResolvedValueOnce({
      id: 'req-1',
      invoiceId: 'inv-1',
      userId: 'owner-1',
      requestedById: 'owner-1',
      gstin: MH_GSTIN,
      declineReason: 'The GSTIN is not active on the GST portal.',
    });
    prisma.user.findMany.mockResolvedValueOnce([
      { id: 'owner-1', email: 'owner@example.com', firstName: 'Asha', isEmailVerified: true },
    ]);
    prisma.invoice.findUnique.mockResolvedValueOnce({ invoiceNumber: 'HA/2026-27/00003' });
    await declineGstInvoiceRequest({
      requestId: 'req-1',
      actorId: 'staff-1',
      reason: ' The GSTIN is not active on the GST portal. ',
    });
    expect(prisma.gstInvoiceRequest.updateMany.mock.calls[0][0].data).toMatchObject({
      status: 'DECLINED',
      declineReason: 'The GSTIN is not active on the GST portal.',
      resolvedById: 'staff-1',
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'owner-1',
        link: '/billing/invoices/inv-1',
        channels: ['in_app', 'email'],
      })
    );
  });
});

// =====================================================================

describe('the month on India time', () => {
  it('November 2026 runs from 1 Nov 00:00 IST to 1 Dec 00:00 IST', () => {
    expect(monthBounds('2026-11')).toEqual({
      from: new Date('2026-10-31T18:30:00.000Z'),
      to: new Date('2026-11-30T18:30:00.000Z'),
      label: 'November 2026',
    });
  });
  it('refuses anything that is not a month', () => {
    expect(() => monthBounds('2026-13')).toThrow();
  });
  it('the financial year turns at midnight India time', () => {
    expect(getFinancialYear(new Date('2026-03-31T19:00:00Z'))).toBe('2026-27');
    expect(getFinancialYear(new Date('2026-03-31T18:00:00Z'))).toBe('2025-26');
  });
});

describe("the month's GSTR-1 sections", () => {
  const at = new Date('2026-11-10T06:00:00Z');
  const doc = (over: Record<string, unknown>) => ({
    ...INVOICE,
    issuedAt: at,
    createdAt: at,
    metadata: null,
    ...over,
  });
  const B2B = doc({
    id: 'i1',
    invoiceNumber: 'HA/2026-27/00001',
    buyerGstin: MH_GSTIN,
    buyerLegalName: 'Acme Hiring, Pvt Ltd',
    placeOfSupply: '27',
    taxRegion: 'IN_INTER_STATE',
    cgstPaise: 0,
    sgstPaise: 0,
    igstPaise: 7_612,
  });
  const B2CS = doc({ id: 'i2', invoiceNumber: 'HA/2026-27/00002' });
  const B2CL = doc({
    id: 'i3',
    invoiceNumber: 'HA/2026-27/00003',
    placeOfSupply: '07',
    taxRegion: 'IN_INTER_STATE',
    taxableAmountPaise: 16_949_153,
    cgstPaise: 0,
    sgstPaise: 0,
    igstPaise: 3_050_847,
    totalPaise: 20_000_000,
  });
  const EXPORT = doc({
    id: 'i4',
    invoiceNumber: 'HA/2026-27/00004',
    placeOfSupply: '96',
    taxRegion: 'INTERNATIONAL',
    taxableAmountPaise: 49_900,
    cgstPaise: 0,
    sgstPaise: 0,
    totalPaise: 49_900,
  });
  const CN_B2C = doc({
    id: 'c1',
    invoiceNumber: 'CN/2026-27/00001',
    type: InvoiceType.CREDIT_NOTE,
    taxableAmountPaise: 16_950,
    cgstPaise: 1_525,
    sgstPaise: 1_525,
    totalPaise: 20_000,
    metadata: { relatedInvoiceId: 'i2', relatedInvoiceNumber: 'HA/2026-27/00002' },
  });
  const CN_B2B = doc({
    ...B2B,
    id: 'c2',
    invoiceNumber: 'CN/2026-27/00002',
    type: InvoiceType.CREDIT_NOTE,
    metadata: { relatedInvoiceId: 'i1', relatedInvoiceNumber: 'HA/2026-27/00001' },
  });

  async function report() {
    prisma.invoice.findMany
      .mockResolvedValueOnce([B2B, B2CS, B2CL, EXPORT, CN_B2C, CN_B2B])
      .mockResolvedValueOnce([{ invoiceNumber: 'HA/2026-27/00005', type: InvoiceType.TAX_INVOICE }])
      .mockResolvedValueOnce([
        { id: 'i1', totalPaise: 49_900, buyerGstin: MH_GSTIN, taxRegion: 'IN_INTER_STATE' },
        { id: 'i2', totalPaise: 49_900, buyerGstin: null, taxRegion: 'IN_INTRA_STATE' },
      ]);
    return buildGstReport('2026-11');
  }

  it('puts each invoice and credit note where the return wants it', async () => {
    const r = await report();
    expect(r.b2b).toEqual([
      expect.objectContaining({
        gstin: MH_GSTIN,
        invoiceNumber: 'HA/2026-27/00001',
        invoiceDate: '10-Nov-2026',
        placeOfSupply: '27-Maharashtra',
        igstPaise: 7_612,
      }),
    ]);
    expect(r.b2cl.map((x) => x.invoiceNumber)).toEqual(['HA/2026-27/00003']);
    expect(r.exp.map((x) => x.invoiceNumber)).toEqual(['HA/2026-27/00004']);
    expect(r.cdnr).toEqual([
      expect.objectContaining({
        noteNumber: 'CN/2026-27/00002',
        invoiceNumber: 'HA/2026-27/00001',
      }),
    ]);
    expect(r.cdnur).toEqual([]);
    // the small B2C sale, net of its credit note
    expect(r.b2cs).toEqual([
      expect.objectContaining({
        placeOfSupply: '03-Punjab',
        rate: 18,
        taxablePaise: 42_288 - 16_950,
        cgstPaise: 3_806 - 1_525,
      }),
    ]);
    expect(r.docs).toEqual([
      {
        nature: 'Invoices for outward supply',
        from: 'HA/2026-27/00001',
        to: 'HA/2026-27/00005',
        total: 5,
        cancelled: 1,
      },
      {
        nature: 'Credit Note',
        from: 'CN/2026-27/00001',
        to: 'CN/2026-27/00002',
        total: 2,
        cancelled: 0,
      },
    ]);
    expect(r.summary.b2b.count).toBe(1);
    expect(r.summary.b2c.count).toBe(2);
    expect(r.summary.creditNotes.totalPaise).toBe(20_000 + 49_900);
    expect(r.summary.net.totalPaise).toBe(49_900 * 3 + 20_000_000 - 20_000 - 49_900);
    expect(r.hsn.b2b[0]).toMatchObject({ hsn: '998314', uqc: 'NA', taxablePaise: 0 });
    expect(r.notes.join(' ')).toMatch(/cancelled/);
  });

  it('writes the offline tool CSV: rupees, quoted names, its column names', async () => {
    const r = await report();
    const lines = gstReportCsv(r, 'b2b').trim().split('\r\n');
    expect(lines[0]).toBe(
      'GSTIN/UIN of Recipient,Receiver Name,Invoice Number,Invoice date,Invoice Value,Place Of Supply,Reverse Charge,Applicable % of Tax Rate,Invoice Type,E-Commerce GSTIN,Rate,Taxable Value,Cess Amount'
    );
    expect(lines[1]).toBe(
      `${MH_GSTIN},"Acme Hiring, Pvt Ltd",HA/2026-27/00001,10-Nov-2026,499.00,27-Maharashtra,N,,Regular B2B,,18,422.88,0.00`
    );
    expect(gstReportCsv(r, 'b2cs').trim().split('\r\n')[1]).toBe('OE,03-Punjab,,18,253.38,0.00,');
    expect(gstReportCsv(r, 'hsn-b2c').split('\r\n')[0]).toMatch(/^HSN,Description,UQC/);
  });
});
