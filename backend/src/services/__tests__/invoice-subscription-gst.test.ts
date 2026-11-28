/**
 * A subscription's cycle invoice (invoice.service, 23 Nov 2026): with the
 * buyer's GSTIN saved on the subscription ("Get a GST invoice" at checkout)
 * the invoice carries it, its place of supply is the GSTIN's state and the
 * tax is IGST outside our state. Without one, as before: our state, CGST +
 * SGST, no buyer GSTIN. The GSTIN here is made up (valid check character).
 */
const tx = { invoice: { create: jest.fn() }, invoiceLine: { create: jest.fn() } };
const prisma = {
  subscription: { findUnique: jest.fn() },
  billingAddress: { findFirst: jest.fn() },
  payment: { update: jest.fn() },
  $transaction: jest.fn(),
};

jest.mock('../../config/prisma', () => ({ prisma }));
jest.mock('../../config/env', () => ({
  env: {
    HA_GSTIN: '03ABCDE1234F1ZA',
    HA_LEGAL_NAME: 'Example Seller',
    HA_BILLING_STATE_CODE: '03',
    HA_PLACE_OF_SUPPLY_DEFAULT_STATE: '03',
    HA_INVOICE_PREFIX: 'HA',
  },
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../receipt-sequence.service', () => ({
  nextReceiptNumber: async () => ({ formatted: 'HA/2026-27/00011' }),
}));
jest.mock('../../utils/invoice-pdf', () => ({
  renderInvoicePdf: jest.fn(),
  getInvoiceLogoDataUri: () => null,
}));
jest.mock('../storage.service', () => ({ uploadFileToR2: jest.fn() }));
jest.mock('../../utils/einvoice-payload', () => ({ buildEInvoicePayload: jest.fn() }));
jest.mock('../../kafka/producer', () => ({ publishEvent: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../../kafka/topics', () => ({ KafkaTopics: {} }));

import { issueInvoiceForSubscriptionCycle, registerInvoicePdfEnqueuer } from '../invoice.service';

const PLAN = {
  id: 'plan-vc',
  name: 'Hire Adda Vendor Connect',
  hsnCode: '998314',
  gstRatePercent: 18,
  currency: 'INR',
};
const CYCLE = {
  subscriptionId: 'sub-1',
  amountPaise: 49_900,
  taxableAmountPaise: 42_288,
  cgstPaise: 3_806,
  sgstPaise: 3_806,
  igstPaise: 0,
  cessPaise: 0,
  periodStart: new Date('2026-11-23T00:00:00Z'),
  periodEnd: new Date('2026-12-08T00:00:00Z'),
};
const SAVED = {
  gstin: '27ABCDE1234F1Z0',
  legalName: 'Acme Staffing LLP',
  stateCode: '27',
  billingAddressId: 'addr-1',
};

beforeEach(() => {
  jest.clearAllMocks();
  registerInvoicePdfEnqueuer(async () => undefined);
  prisma.$transaction.mockImplementation(async (fn: (t: typeof tx) => unknown) => fn(tx));
  tx.invoice.create.mockImplementation(async ({ data }: { data: object }) => ({
    id: 'inv-11',
    ...data,
  }));
});

it('carries the saved GSTIN, with IGST for a buyer outside our state', async () => {
  prisma.subscription.findUnique.mockResolvedValue({
    id: 'sub-1',
    userId: 'vendor-owner',
    plan: PLAN,
    metadata: { source: 'web_checkout', gstInvoice: SAVED },
  });
  prisma.billingAddress.findFirst.mockResolvedValue({
    id: 'addr-1',
    gstNumber: SAVED.gstin,
    legalName: SAVED.legalName,
    stateCode: '27',
    stateName: 'Maharashtra',
  });
  await issueInvoiceForSubscriptionCycle(CYCLE);
  expect(tx.invoice.create.mock.calls[0][0].data).toMatchObject({
    buyerGstin: '27ABCDE1234F1Z0',
    buyerLegalName: 'Acme Staffing LLP',
    buyerStateCode: '27',
    billingAddressId: 'addr-1',
    placeOfSupply: '27',
    taxRegion: 'IN_INTER_STATE',
    cgstPaise: 0,
    sgstPaise: 0,
    igstPaise: 7_612,
    totalPaise: 49_900,
  });
  expect(tx.invoiceLine.create.mock.calls[0][0].data).toMatchObject({
    igstPaise: 7_612,
    cgstPaise: 0,
  });
});

it('without one, as before: our state, CGST + SGST', async () => {
  prisma.subscription.findUnique.mockResolvedValue({
    id: 'sub-1',
    userId: 'vendor-owner',
    plan: PLAN,
    metadata: { source: 'web_checkout' },
  });
  await issueInvoiceForSubscriptionCycle(CYCLE);
  expect(tx.invoice.create.mock.calls[0][0].data).toMatchObject({
    buyerGstin: null,
    billingAddressId: null,
    placeOfSupply: '03',
    taxRegion: 'IN_INTRA_STATE',
    cgstPaise: 3_806,
    sgstPaise: 3_806,
    igstPaise: 0,
  });
  expect(prisma.billingAddress.findFirst).not.toHaveBeenCalled();
});
