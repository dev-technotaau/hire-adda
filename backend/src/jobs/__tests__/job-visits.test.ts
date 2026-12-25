/** The recurring count of every job's visits: which jobs, how often, and the counter it replaced */
const mockCount = jest.fn();
const mockRedis = { get: jest.fn(), set: jest.fn() };
jest.mock('../../analytics/job-visits', () => ({
  countJobVisits: (since?: Date) => mockCount(since),
}));
jest.mock('../../config/redis', () => ({ __esModule: true, redis: mockRedis, default: mockRedis }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('bullmq', () => ({
  Queue: jest.fn(() => ({ on: jest.fn(), upsertJobScheduler: jest.fn() })),
}));

import type { Job } from 'bullmq';
import { ALL_COUNTED_KEY, handleJobVisits } from '../job-visits.worker';
import { RETIRED_RECURRING_JOBS } from '../scheduler.queue';

const JOB = {} as Job;
const NOW = Date.parse('2026-12-25T06:30:00Z');

beforeEach(() => {
  mockCount.mockReset().mockResolvedValue(4);
  mockRedis.get.mockReset().mockResolvedValue(null);
  mockRedis.set.mockReset().mockResolvedValue('OK');
});

it('counts every job at first, and says so for a day', async () => {
  await expect(handleJobVisits(JOB, NOW)).resolves.toEqual({ changed: 4, every: true });
  expect(mockCount).toHaveBeenCalledWith(undefined);
  expect(mockRedis.set).toHaveBeenCalledWith(ALL_COUNTED_KEY, expect.any(String), 'EX', 86_400);
});

it('then counts the jobs opened in the last two days', async () => {
  mockRedis.get.mockResolvedValue('2026-12-25T02:00:00.000Z');
  await expect(handleJobVisits(JOB, NOW)).resolves.toEqual({ changed: 4, every: false });
  expect(mockCount).toHaveBeenCalledWith(new Date('2026-12-23T06:30:00Z'));
  expect(mockRedis.set).not.toHaveBeenCalled();
});

it('counts every job again next time when it couldn’t', async () => {
  mockCount.mockRejectedValue(new Error('no database'));
  await expect(handleJobVisits(JOB, NOW)).rejects.toThrow('no database');
  expect(mockRedis.set).not.toHaveBeenCalled();
});

it('takes the place of the counter of signed-in openings', () => {
  expect(RETIRED_RECURRING_JOBS.has('flush-view-counters')).toBe(true);
  expect(RETIRED_RECURRING_JOBS.has('count-job-visits')).toBe(false);
});
