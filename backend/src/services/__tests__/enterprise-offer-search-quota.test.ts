/**
 * CV Enterprise offers' search results (quote.service, 22 Nov 2026): the
 * super-admin sets each offer's search results, a number or unlimited. A
 * number is a SEARCH_RESULT pool with a `feature.search_result` line (as CV
 * Lite and Pro); unlimited is `feature.search_unlimited`, as every offer
 * before. The public plan's "Custom Search Quota" line is never copied, and
 * every offer lists Advanced Filters (before, they came with unlimited search).
 */
const tx = {
  plan: { create: jest.fn() },
  customPlanOffer: { create: jest.fn() },
  quoteRequest: { update: jest.fn() },
};
const prisma = {
  plan: { findUnique: jest.fn() },
  quoteRequest: { findUnique: jest.fn() },
  $transaction: jest.fn(),
};
const sendBillingNotification = jest.fn();

jest.mock('../../config/prisma', () => ({ prisma }));
jest.mock('../../config/env', () => ({ env: { BILLING_CUSTOM_OFFER_EXPIRY_DAYS: 7 } }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../staff-work-items', () => ({ workItem: jest.fn() }));
jest.mock('../billing-notification.service', () => ({
  sendBillingNotification: (...args: unknown[]) => sendBillingNotification(...args),
}));

import { createCustomPlanOffer, enterpriseOfferFeatures } from '../quote.service';
import { customPlanOfferEmail } from '../../templates/email/billing';

/** The public CV Enterprise plan as seed-plans.ts defines it (the lines that matter here) */
const TEMPLATE_FEATURES = [
  { key: 'feature.cv_db_access', label: 'CV Database Access', kind: 'BOOLEAN', displayOrder: 5 },
  {
    key: 'feature.cv_unlock_unlimited',
    label: '1000+ CV Access / Custom',
    kind: 'TEXT',
    textValue: 'Custom volume',
    displayOrder: 10,
  },
  {
    key: 'feature.search_unlimited',
    label: 'Custom Search Quota',
    kind: 'BOOLEAN',
    displayOrder: 20,
  },
  { key: 'feature.fit_search_alerts', label: 'Search alerts', kind: 'BOOLEAN', displayOrder: 24 },
  { key: 'feature.multi_seat', label: 'Team accounts', kind: 'BOOLEAN', displayOrder: 30 },
  { key: 'feature.bulk_download', label: 'Bulk CV Download', kind: 'BOOLEAN', displayOrder: 40 },
].map((f) => ({
  countableLimit: null,
  enumValue: null,
  textValue: null,
  included: true,
  description: null,
  ...f,
}));

const keysOf = (features: Array<{ key: string }>) => features.map((f) => f.key);

/** Lets the offer notification (sent without waiting) run */
async function flush(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setImmediate(resolve));
}

beforeEach(() => {
  jest.clearAllMocks();
  prisma.plan.findUnique.mockResolvedValue({ features: TEMPLATE_FEATURES });
  prisma.quoteRequest.findUnique.mockResolvedValue({
    id: 'abcdef12-0000-4000-8000-000000000001',
    companyName: 'Example Co',
    userId: 'user-1',
    status: 'NEW',
    user: { id: 'user-1' },
    // Offers before this one (none): a new offer replaces any still open (23 Nov 2026)
    offers: [],
  });
  prisma.$transaction.mockImplementation(async (fn: (t: typeof tx) => unknown) => fn(tx));
  tx.plan.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    id: 'plan-1',
    code: data.code,
  }));
  tx.customPlanOffer.create.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => ({ id: 'offer-1', ...data })
  );
  tx.quoteRequest.update.mockResolvedValue({});
  sendBillingNotification.mockResolvedValue(undefined);
});

describe('enterpriseOfferFeatures', () => {
  it('sells unlimited search when the offer sets none, never the public "Custom Search Quota" line', async () => {
    const features = await enterpriseOfferFeatures({ cvUnlocks: 1000, seats: 5 });
    const search = features.filter((f) => f.key === 'feature.search_unlimited');
    expect(search).toHaveLength(1);
    expect(search[0]).toMatchObject({ label: 'Unlimited Search Results', displayOrder: 20 });
    expect(features.some((f) => f.label === 'Custom Search Quota')).toBe(false);
    expect(keysOf(features)).not.toContain('feature.search_result');
    expect(keysOf(features)).not.toContain('feature.cv_unlock_unlimited');
    expect(features.filter((f) => f.key === 'feature.advanced_filters')).toHaveLength(1);
  });

  it('sells a number of search results as a countable line, without unlimited search', async () => {
    const features = await enterpriseOfferFeatures({
      cvUnlocks: 1000,
      seats: 5,
      searchResults: 12000,
    });
    expect(keysOf(features)).not.toContain('feature.search_unlimited');
    const search = features.filter((f) => f.key === 'feature.search_result');
    expect(search).toHaveLength(1);
    expect(search[0]).toMatchObject({
      kind: 'COUNTABLE',
      countableLimit: 12000,
      label: '12,000 Search Results',
      included: true,
    });
    // Advanced filters no longer ride on unlimited search
    expect(features.filter((f) => f.key === 'feature.advanced_filters')).toHaveLength(1);
    // The rest of CV Enterprise is kept
    expect(keysOf(features)).toContain('feature.fit_search_alerts');
    expect(keysOf(features)).toContain('feature.bulk_download');
  });

  it('keeps one Advanced Filters line when the public plan lists it', async () => {
    prisma.plan.findUnique.mockResolvedValue({
      features: [
        ...TEMPLATE_FEATURES,
        { ...TEMPLATE_FEATURES[0], key: 'feature.advanced_filters', label: 'Advanced Filters' },
      ],
    });
    const features = await enterpriseOfferFeatures({ cvUnlocks: 10, seats: 1, searchResults: 50 });
    expect(features.filter((f) => f.key === 'feature.advanced_filters')).toHaveLength(1);
  });
});

describe('createCustomPlanOffer', () => {
  const base = {
    quoteRequestId: 'abcdef12-0000-4000-8000-000000000001',
    basePricePaise: 50_000_00,
    validityDays: 90,
    cvUnlocks: 1000,
    seats: 5,
    createdById: 'admin-1',
  };

  it('a number: a SEARCH_RESULT pool on the plan, kept on the offer and told to the employer', async () => {
    await createCustomPlanOffer({ ...base, searchResults: 12000 });
    const planData = tx.plan.create.mock.calls[0][0].data;
    expect(planData.resources.create).toContainEqual({ unit: 'SEARCH_RESULT', quantity: 12000 });
    expect(planData.metadata).toMatchObject({ searchResults: 12000 });
    expect(tx.customPlanOffer.create.mock.calls[0][0].data).toMatchObject({ searchResults: 12000 });

    await flush();
    expect(sendBillingNotification).toHaveBeenCalledTimes(1);
    const sent = sendBillingNotification.mock.calls[0][0];
    expect(sent.message).toContain('12,000 search results');
    expect(sent.metadata).toMatchObject({ searchResults: 12000 });
  });

  it('unlimited (none set): no SEARCH_RESULT pool, null on the offer', async () => {
    await createCustomPlanOffer(base);
    const planData = tx.plan.create.mock.calls[0][0].data;
    expect(planData.resources.create.map((r: { unit: string }) => r.unit)).toEqual([
      'CV_UNLOCK',
      'SEAT',
    ]);
    expect(tx.customPlanOffer.create.mock.calls[0][0].data).toMatchObject({ searchResults: null });

    await flush();
    const sent = sendBillingNotification.mock.calls[0][0];
    expect(sent.message).toContain('unlimited search');
    expect(sent.metadata).toMatchObject({ searchResults: null });
  });
});

describe('customPlanOfferEmail', () => {
  const args = {
    name: 'Test Person',
    companyName: 'Example Co',
    totalPaise: 50_000_00,
    validityDays: 90,
    cvUnlocks: 1000,
    seats: 5,
    offerExpiresAt: '2026-12-01T10:00:00.000Z',
    acceptUrl: 'https://example.test/billing/quote/q1',
  };

  it('states the number of search results', () => {
    expect(customPlanOfferEmail({ ...args, searchResults: 12000 }).html).toContain(
      'Search Results: <strong>12,000</strong>'
    );
  });

  it('says unlimited when the offer sets none', () => {
    expect(customPlanOfferEmail({ ...args, searchResults: null }).html).toContain(
      'Search Results: <strong>Unlimited</strong>'
    );
    expect(customPlanOfferEmail(args).html).toContain('Search Results: <strong>Unlimited</strong>');
  });
});
