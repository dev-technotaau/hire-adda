/**
 * Stored items processed again (an EVENT run: reprocessRecords, the rejected
 * re-check among its callers) contacted no one, so they leave the source's
 * last run and last success alone; items a partner pushed still count
 * (5 Nov 2026: re-checks showed Workday "run 2 hours ago" next to an error and
 * a block they hadn't cleared).
 */
const sourceUpdate = jest.fn();

jest.mock('../../config/prisma', () => ({
  prisma: {
    jobIngestRun: {
      create: jest.fn(async () => ({ id: 'run-1', startedAt: new Date() })),
      update: jest.fn(async () => ({})),
    },
    jobIngestIssue: { findMany: jest.fn(async () => []) },
    externalJobLink: { findUnique: jest.fn(async () => null), update: jest.fn() },
    jobSource: { update: (...args: unknown[]) => sourceUpdate(...args) },
  },
}));
jest.mock('../../middleware/error', () => ({
  AppError: class AppError extends Error {},
}));
jest.mock('../engine', () => ({ runAllowed: jest.fn(async () => ({ ok: true })) }));
jest.mock('../runner/context', () => ({
  loadRunContext: jest.fn(async () => ({
    source: { id: 'source-1', key: 'workday' },
    mapping: { flushHits: jest.fn(async () => undefined) },
    fields: {},
  })),
}));
jest.mock('../runner/issues', () => ({
  IssueCollector: class {
    counts: Record<string, number> = {};
    async flush() {}
  },
}));
jest.mock('../runner/process', () => ({
  ItemProcessor: class {
    counters = {
      fetched: 0,
      parsed: 0,
      created: 0,
      updated: 0,
      unchanged: 0,
      published: 0,
      staged: 0,
      quarantined: 0,
      rejected: 0,
      duplicates: 0,
    };
    seen = new Set<string>();
    inScope = 0;
    dropped: Array<{ externalId: string; code: string; message: string }> = [];
    droppedParsed = 0;
    async init() {}
    async processBatch() {}
  },
}));
jest.mock('../runner/finalize', () => ({
  applyPending: jest.fn(async () => ({ applied: 0, closed: 0, reopened: 0, quarantined: 0 })),
  reconcileAbsence: jest.fn(async () => 0),
}));
jest.mock('../persist/lifecycle', () => ({
  ExternalCloseReason: { SOURCE_CLOSED: 'SOURCE_CLOSED' },
  closeRecord: jest.fn(),
}));
jest.mock('../warehouse/actions', () => ({ promoteDuplicate: jest.fn() }));
jest.mock('../events', () => ({ publishRunSummary: jest.fn() }));

import { IngestTrigger } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { processInbound } from '../items';
import { loadRunContext } from '../runner/context';

beforeEach(() => {
  sourceUpdate.mockReset();
  sourceUpdate.mockResolvedValue({});
});

describe('processInbound', () => {
  it("leaves the source's last run alone when stored items are processed again", async () => {
    await processInbound({
      sourceId: 'source-1',
      mode: 'upsert',
      jobs: [],
      trigger: IngestTrigger.EVENT,
    });
    expect(sourceUpdate).not.toHaveBeenCalled();
  });

  it("counts pushed items as the source's last successful run", async () => {
    await processInbound({
      sourceId: 'source-1',
      mode: 'upsert',
      jobs: [],
      trigger: IngestTrigger.PUSH,
    });
    expect(sourceUpdate).toHaveBeenCalledTimes(1);
    expect(sourceUpdate.mock.calls[0][0]).toMatchObject({
      where: { id: 'source-1' },
      data: { lastRunAt: expect.any(Date), lastSuccessAt: expect.any(Date) },
    });
  });

  it("reads a board's stored items with the board, without filing the run under it", async () => {
    const create = prisma.jobIngestRun.create as unknown as jest.Mock;
    create.mockClear();
    await processInbound({
      sourceId: 'source-1',
      mode: 'upsert',
      jobs: [],
      trigger: IngestTrigger.EVENT,
      boardId: 'board-1',
    });
    expect(loadRunContext).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'run-1' }), {
      boardId: 'board-1',
    });
    // The scheduler reads a board's runs for its pace and its lane.
    expect(create.mock.calls[0][0].data).not.toHaveProperty('boardId');
  });
});
