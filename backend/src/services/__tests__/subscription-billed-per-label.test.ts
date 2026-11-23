/**
 * The "subscription activated" email says what it bills per (22 Nov 2026):
 * "per 15 days" for Vendor Connect's custom cycle, "per month" for a monthly
 * plan, and the old generic "per cycle" when the plan snapshot says nothing
 * usable (subscription.handler billedPerLabel).
 */
jest.mock('../../config/prisma', () => ({ prisma: {} }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../config/env', () => ({ env: {} }));
jest.mock('../payment.service', () => ({ recordPayment: jest.fn() }));
jest.mock('../../utils/sentry-billing', () => ({ billingBreadcrumb: jest.fn() }));
jest.mock('../../tracking/ingest', () => ({ trackServerEvent: jest.fn() }));

import { billedPerLabel } from '../webhook-handlers/subscription.handler';

describe('billedPerLabel', () => {
  it('names a custom cycle by its length', () => {
    expect(billedPerLabel({ billingCycle: 'CUSTOM', validityDays: 15 })).toBe('15 days');
  });

  it('names the calendar cycles', () => {
    expect(billedPerLabel({ billingCycle: 'MONTHLY', validityDays: 30 })).toBe('month');
    expect(billedPerLabel({ billingCycle: 'QUARTERLY' })).toBe('quarter');
    expect(billedPerLabel({ billingCycle: 'HALF_YEARLY' })).toBe('6 months');
    expect(billedPerLabel({ billingCycle: 'YEARLY' })).toBe('year');
  });

  it('falls back to "cycle" when the snapshot says nothing usable', () => {
    expect(billedPerLabel(null)).toBe('cycle');
    expect(billedPerLabel('MONTHLY')).toBe('cycle');
    expect(billedPerLabel([])).toBe('cycle');
    expect(billedPerLabel({ billingCycle: 'CUSTOM', validityDays: null })).toBe('cycle');
    expect(billedPerLabel({ billingCycle: 'CUSTOM', validityDays: 0 })).toBe('cycle');
    expect(billedPerLabel({ billingCycle: 'ONE_TIME', validityDays: 30 })).toBe('cycle');
  });
});
