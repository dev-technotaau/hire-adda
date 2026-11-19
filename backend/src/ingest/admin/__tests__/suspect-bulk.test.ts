/**
 * Deciding held runs many at once (19 Nov 2026). Confirm decides each run as
 * its page's button does, except a run whose board has been read since: that
 * one is skipped and left undecided, since confirming it would close jobs
 * listed since by its old snapshot (JPMorgan, 3 Nov 2026: 12 jobs posted after
 * the held run were closed).
 */
const runFindMany = jest.fn();
const runFindFirst = jest.fn();
const runCount = jest.fn();
const confirm = jest.fn();
const apply = jest.fn();
const ignore = jest.fn();

jest.mock('../../../config/prisma', () => ({
  prisma: {
    jobIngestRun: {
      findMany: (...args: unknown[]) => runFindMany(...args),
      findFirst: (...args: unknown[]) => runFindFirst(...args),
      count: (...args: unknown[]) => runCount(...args),
    },
  },
}));
jest.mock('../../../utils/distributed-lock', () => ({
  acquireLock: async () => 'token',
  releaseLock: async () => undefined,
}));
jest.mock('../../scheduler/operations', () => ({ createRun: jest.fn() }));
jest.mock('../../runner/suspect', () => ({
  confirmSuspectRun: (...args: unknown[]) => confirm(...args),
  applySuspectRunChanges: (...args: unknown[]) => apply(...args),
  ignoreSuspectRun: (...args: unknown[]) => ignore(...args),
}));

import { IngestOperation, IngestRunStatus } from '@prisma/client';
import { decideSuspectBulk, laterRead, suspectBulkSchema } from '../runs';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

const held = (id: string, startedAt: string) => ({
  id,
  sourceId: 'src',
  boardId: `board-${id}`,
  operation: IngestOperation.FETCH_NEW,
  startedAt: new Date(startedAt),
});

/** Board A was read at 09:00, after its held run; board B wasn't */
function boardAReadSince() {
  runFindFirst.mockImplementation(async (args: { where: { boardId: string } }) =>
    args.where.boardId === `board-${A}`
      ? { startedAt: new Date('2026-11-19T09:00:00Z'), status: IngestRunStatus.SUCCEEDED }
      : null
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  runFindMany.mockResolvedValue([held(A, '2026-11-19T07:00:00Z'), held(B, '2026-11-19T08:00:00Z')]);
  runFindFirst.mockResolvedValue(null);
  runCount.mockResolvedValue(0);
  confirm.mockResolvedValue({ applied: 3, closed: 2 });
  apply.mockResolvedValue({ applied: 4, recheck: 1, dropped: 0, failed: 0 });
  ignore.mockResolvedValue({ discarded: 5 });
});

describe('decideSuspectBulk: confirm', () => {
  it('takes confirm in the request', () => {
    expect(
      suspectBulkSchema.safeParse({ decision: 'confirm', selection: { ids: [A] } }).success
    ).toBe(true);
  });

  it("confirms each held run, as its page's button does, when its board hasn't been read since", async () => {
    const r = await decideSuspectBulk(
      { decision: 'confirm', selection: { ids: [A, B] } },
      'admin-1'
    );
    expect(confirm).toHaveBeenNthCalledWith(1, A, 'admin-1');
    expect(confirm).toHaveBeenNthCalledWith(2, B, 'admin-1');
    expect(r).toMatchObject({
      succeeded: 2,
      failed: 0,
      skipped: 0,
      skips: [],
      applied: 6,
      closed: 4,
    });
  });

  it('skips a run whose board was read after it, and leaves it undecided', async () => {
    boardAReadSince();
    runCount.mockResolvedValue(0);
    const r = await decideSuspectBulk(
      { decision: 'confirm', selection: { ids: [A, B] } },
      'admin-1'
    );
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm).toHaveBeenCalledWith(B, 'admin-1');
    expect(r).toMatchObject({ succeeded: 1, skipped: 1, closed: 2 });
    expect(r.skips).toEqual([{ id: A, readAt: '2026-11-19T09:00:00.000Z' }]);
    // Left out of what remains, so the page doesn't ask about it again
    const { where } = runCount.mock.calls[0][0];
    expect(where.AND[1]).toEqual({ id: { notIn: [A] } });
  });

  it('counts a run that failed apart from one it skipped', async () => {
    boardAReadSince();
    confirm.mockRejectedValue(new Error('This run is being decided already'));
    const r = await decideSuspectBulk(
      { decision: 'confirm', selection: { ids: [A, B] } },
      'admin-1'
    );
    expect(r).toMatchObject({ succeeded: 0, failed: 1, skipped: 1 });
    expect(r.failures).toEqual([{ id: B, error: 'This run is being decided already' }]);
    expect(runCount.mock.calls[0][0].where.AND[1]).toEqual({ id: { notIn: [B, A] } });
  });

  it('never skips for apply changes only or ignore: they replay no snapshot', async () => {
    boardAReadSince();
    const applied = await decideSuspectBulk(
      { decision: 'apply', selection: { ids: [A, B] } },
      'admin-1'
    );
    expect(apply).toHaveBeenCalledTimes(2);
    expect(applied).toMatchObject({ succeeded: 2, skipped: 0, applied: 8, recheck: 2 });
    const ignored = await decideSuspectBulk(
      { decision: 'ignore', selection: { ids: [A, B] } },
      'admin-1'
    );
    expect(ignore).toHaveBeenCalledTimes(2);
    expect(ignored).toMatchObject({ succeeded: 2, skipped: 0, discarded: 10 });
    expect(runFindFirst).not.toHaveBeenCalled();
  });
});

describe('laterRead', () => {
  it('finds a later run of the board that read jobs or is reading them, whatever its outcome; never a dry run', async () => {
    await laterRead(held(A, '2026-11-19T07:00:00Z'));
    expect(runFindFirst).toHaveBeenCalledWith({
      where: {
        sourceId: 'src',
        boardId: `board-${A}`,
        operation: IngestOperation.FETCH_NEW,
        dryRun: false,
        startedAt: { gt: new Date('2026-11-19T07:00:00Z') },
        OR: [{ status: IngestRunStatus.RUNNING }, { fetched: { gt: 0 } }],
      },
      orderBy: { startedAt: 'desc' },
      select: { startedAt: true, status: true },
    });
  });
});
