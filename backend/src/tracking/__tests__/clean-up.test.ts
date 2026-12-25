/**
 * The clean-up of old visitor records. A job's visits are counted as their
 * records go (analytics/job-visits.ts): that comes first, while the events and
 * the other pages of those visits are still there.
 */
const mockSteps: string[] = [];
const mockClear = jest.fn();
jest.mock('../../config/prisma', () => {
  const prisma = {
    $executeRaw: (strings: TemplateStringsArray) => {
      mockSteps.push(/DELETE FROM "(\w+)"/.exec(strings.join('?'))?.[1] ?? 'other');
      return Promise.resolve(2);
    },
    analyticsAlert: { deleteMany: () => Promise.resolve({ count: 0 }) },
  };
  return { __esModule: true, prisma, default: prisma };
});
jest.mock('../../analytics/job-visits', () => ({
  clearOldJobPageViews: (days: number, now: Date) => mockClear(days, now),
}));
jest.mock('../settings', () => ({
  readTrackingSettings: () => Promise.resolve({ retentionDays: 180 }),
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../config/redis', () => ({ __esModule: true, redis: {}, default: {} }));
jest.mock('../../services/analytics.service', () => ({
  getClientId: jest.fn(),
  trackEvent: jest.fn(),
}));
jest.mock('../meta-capi', () => ({ queueMetaConversion: jest.fn() }));

import { purgeOldTrackingEvents } from '../ingest';

const NOW = new Date('2027-06-20T00:00:00Z');

beforeEach(() => {
  mockSteps.length = 0;
  mockClear.mockReset().mockImplementation(() => {
    mockSteps.push('job pages');
    return Promise.resolve(5);
  });
});

it('counts and clears the job pages first', async () => {
  await expect(purgeOldTrackingEvents(NOW)).resolves.toBe(5 + 2 + 2 + 2);
  expect(mockSteps).toEqual(['job pages', 'TrackingEvent', 'PageView', 'PageClick']);
  expect(mockClear).toHaveBeenCalledWith(180, NOW);
});

it('clears nothing yet when the visits couldn’t be counted', async () => {
  mockClear.mockRejectedValue(new Error('no database'));
  await expect(purgeOldTrackingEvents(NOW)).rejects.toThrow('no database');
  expect(mockSteps).toEqual([]);
});
