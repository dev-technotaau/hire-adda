import { IngestTrigger } from '@prisma/client';

const findMany = jest.fn();
const requeueRun = jest.fn();
const runsInQueues = jest.fn();

jest.mock('../../config/prisma', () => ({
  prisma: { jobIngestRun: { findMany: (...args: unknown[]) => findMany(...args) } },
}));
jest.mock('../../config/logger', () => ({ __esModule: true, default: { warn: jest.fn() } }));
jest.mock('../queues', () => ({
  requeueRun: (...args: unknown[]) => requeueRun(...args),
  runPriority: (trigger: IngestTrigger) => (trigger === IngestTrigger.MANUAL ? 1 : 10),
  runsInQueues: () => runsInQueues(),
}));

import { LOST_RUN_AFTER_MS, requeueLostRuns } from '../scheduler/lost-runs';

describe('requeueLostRuns', () => {
  beforeEach(() => jest.clearAllMocks());

  it('puts back only the queued runs with no job in any lane', async () => {
    findMany.mockResolvedValue([
      { id: 'lost-schedule', trigger: IngestTrigger.SCHEDULE },
      { id: 'still-waiting', trigger: IngestTrigger.SCHEDULE },
      { id: 'lost-manual', trigger: IngestTrigger.MANUAL },
    ]);
    runsInQueues.mockResolvedValue(new Set(['still-waiting']));

    await expect(requeueLostRuns()).resolves.toBe(2);

    expect(requeueRun).toHaveBeenCalledTimes(2);
    expect(requeueRun).toHaveBeenCalledWith('lost-schedule', {
      delayMs: 0,
      lane: 'fast',
      priority: 10,
    });
    // Someone asked for this one: it keeps its place ahead of the schedule.
    expect(requeueRun).toHaveBeenCalledWith('lost-manual', {
      delayMs: 0,
      lane: 'fast',
      priority: 1,
    });
  });

  it('leaves a run alone until it has been queued for a while', async () => {
    findMany.mockResolvedValue([]);

    await expect(requeueLostRuns()).resolves.toBe(0);

    const { startedAt } = findMany.mock.calls[0][0].where;
    expect(Date.now() - startedAt.lt.getTime()).toBeGreaterThanOrEqual(LOST_RUN_AFTER_MS);
    expect(runsInQueues).not.toHaveBeenCalled();
    expect(requeueRun).not.toHaveBeenCalled();
  });

  it('counts no run as lost when it cannot read the queues', async () => {
    findMany.mockResolvedValue([{ id: 'a', trigger: IngestTrigger.SCHEDULE }]);
    runsInQueues.mockRejectedValue(new Error('redis down'));

    await expect(requeueLostRuns()).rejects.toThrow('redis down');

    expect(requeueRun).not.toHaveBeenCalled();
  });
});
