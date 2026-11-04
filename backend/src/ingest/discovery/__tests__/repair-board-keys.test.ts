/**
 * Boards filed under a malformed key, repaired once
 * (ingest/discovery/repair-board-keys.ts): JPMorgan's `CX_1001&` board merged
 * into `CX_1001`, keys with nothing usable left rejected, the rest renamed.
 */
const boardFindMany = jest.fn();
const boardFindUnique = jest.fn();
const boardUpdate = jest.fn();
const linkCount = jest.fn();
const linkUpdateMany = jest.fn();
const runUpdateMany = jest.fn();
const runFindMany = jest.fn();
const ignoreSuspectRun = jest.fn();
const addEvent = jest.fn();
const redisGet = jest.fn();
const redisSet = jest.fn();
const logWarn = jest.fn();
const logError = jest.fn();

jest.mock('../../../config/prisma', () => ({
  prisma: {
    jobSourceBoard: {
      findMany: (...args: unknown[]) => boardFindMany(...args),
      findUnique: (...args: unknown[]) => boardFindUnique(...args),
      update: (...args: unknown[]) => boardUpdate(...args),
    },
    externalJobLink: {
      count: (...args: unknown[]) => linkCount(...args),
      updateMany: (...args: unknown[]) => linkUpdateMany(...args),
    },
    jobIngestRun: {
      updateMany: (...args: unknown[]) => runUpdateMany(...args),
      findMany: (...args: unknown[]) => runFindMany(...args),
    },
  },
}));
jest.mock('../../../config/redis', () => ({
  redis: {
    get: (...args: unknown[]) => redisGet(...args),
    set: (...args: unknown[]) => redisSet(...args),
  },
}));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: {
    info: jest.fn(),
    warn: (...args: unknown[]) => logWarn(...args),
    error: (...args: unknown[]) => logError(...args),
  },
}));
jest.mock('../../notices/notices', () => ({
  addEvent: (...args: unknown[]) => addEvent(...args),
}));
jest.mock('../../runner/suspect', () => ({
  ignoreSuspectRun: (...args: unknown[]) => ignoreSuspectRun(...args),
}));

import { JobBoardStatus } from '@prisma/client';
import { BOARD_KEY_RULES_VERSION, repairBoardKeys } from '../repair-board-keys';

const FOUND = new Date('2026-10-28T09:53:54Z');
const BAD = {
  id: 'bad',
  sourceId: 'oracle',
  boardKey: 'jpmc.fa.oraclecloud.com|CX_1001&',
  discoveredAt: FOUND,
};
const TWIN = {
  id: 'clean',
  boardKey: 'jpmc.fa.oraclecloud.com|CX_1001',
  status: JobBoardStatus.ACTIVE,
};

/** The boards each held-run lookup asked about. */
const heldRunBoards = () =>
  runFindMany.mock.calls.map(
    ([arg]) => (arg as { where: { boardId: { in: string[] } } }).where.boardId.in
  );

beforeEach(() => {
  jest.clearAllMocks();
  redisGet.mockResolvedValue(null);
  boardFindMany.mockResolvedValue([]);
  boardFindUnique.mockResolvedValue(null);
  boardUpdate.mockResolvedValue({});
  linkCount.mockResolvedValue(0);
  linkUpdateMany.mockResolvedValue({ count: 0 });
  runUpdateMany.mockResolvedValue({ count: 0 });
  runFindMany.mockResolvedValue([]);
  ignoreSuspectRun.mockResolvedValue({ discarded: 0 });
  addEvent.mockResolvedValue(undefined);
});

describe('repairBoardKeys', () => {
  it('does nothing once this version is done', async () => {
    redisGet.mockResolvedValue(String(BOARD_KEY_RULES_VERSION));
    await expect(repairBoardKeys()).resolves.toBeNull();
    expect(boardFindMany).not.toHaveBeenCalled();
  });

  it('leaves boards whose keys are fine alone, and marks the version done', async () => {
    boardFindMany.mockResolvedValue([{ ...BAD, boardKey: 'jpmc.fa.oraclecloud.com|CX_1001' }]);
    const out = await repairBoardKeys();
    expect(out).toMatchObject({ merged: 0, renamed: 0, rejected: 0, failed: 0 });
    expect(boardUpdate).not.toHaveBeenCalled();
    expect(redisSet).toHaveBeenCalledWith(
      'ingest:repair-board-keys',
      String(BOARD_KEY_RULES_VERSION)
    );
  });

  it("moves a malformed board's jobs to its twin, ignores the runs the two held, and rejects it", async () => {
    boardFindMany.mockResolvedValue([BAD]);
    boardFindUnique.mockResolvedValue(TWIN);
    linkCount.mockResolvedValue(259);
    linkUpdateMany.mockResolvedValue({ count: 259 });
    // A queued run cancelled; none running
    runUpdateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    runFindMany.mockResolvedValue([{ id: 'held-1' }, { id: 'held-2' }]);

    const out = await repairBoardKeys();

    expect(boardFindUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          sourceId_boardKey: { sourceId: 'oracle', boardKey: 'jpmc.fa.oraclecloud.com|CX_1001' },
        },
      })
    );
    expect(runFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          boardId: { in: ['bad', 'clean'] },
          status: 'SUSPECT',
          suspectDecision: null,
          startedAt: { gte: FOUND },
        },
      })
    );
    expect(ignoreSuspectRun.mock.calls).toEqual([
      ['held-1', 'system'],
      ['held-2', 'system'],
    ]);
    expect(linkUpdateMany).toHaveBeenCalledWith({
      where: { boardId: 'bad' },
      data: { boardId: 'clean' },
    });
    expect(boardUpdate).toHaveBeenCalledWith({
      where: { id: 'bad' },
      data: expect.objectContaining({
        status: JobBoardStatus.REJECTED,
        rejectedBy: 'system',
        nextRunAt: null,
        reviewNote:
          'Malformed key (it has & in it): its jobs moved to jpmc.fa.oraclecloud.com|CX_1001',
      }),
    });
    expect(out).toEqual({
      merged: 1,
      renamed: 0,
      rejected: 1,
      moved: 259,
      runsIgnored: 2,
      runsStopped: 1,
      failed: 0,
    });
    expect(redisSet).toHaveBeenCalled();
  });

  it("leaves the twin's held runs alone when the malformed board had no jobs", async () => {
    boardFindMany.mockResolvedValue([
      { ...BAD, sourceId: 'workday', boardKey: 'wonder|wd1|Grubhub_Careers&quot;,' },
    ]);
    boardFindUnique.mockResolvedValue({ ...TWIN, boardKey: 'wonder|wd1|Grubhub_Careers' });

    const out = await repairBoardKeys();

    expect(heldRunBoards()).toEqual([['bad']]);
    expect(out).toMatchObject({ merged: 1, rejected: 1, moved: 0 });
  });

  it('renames a key whose right form no board has', async () => {
    boardFindMany.mockResolvedValue([
      { ...BAD, id: 'b', boardKey: 'acme.fa.ocs.oraclecloud.com|CX_2&' },
    ]);

    const out = await repairBoardKeys();

    expect(boardUpdate).toHaveBeenCalledWith({
      where: { id: 'b' },
      data: { boardKey: 'acme.fa.ocs.oraclecloud.com|CX_2' },
    });
    expect(addEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        boardId: 'b',
        reason: expect.stringContaining('→ acme.fa.ocs.oraclecloud.com|CX_2'),
      })
    );
    expect(linkUpdateMany).not.toHaveBeenCalled();
    expect(out).toMatchObject({ renamed: 1, rejected: 0, merged: 0 });
  });

  it('rejects a key with nothing usable left, without looking for a twin', async () => {
    boardFindMany.mockResolvedValue([
      { ...BAD, id: 'r', sourceId: 'workday', boardKey: 'repsol|wd3|' },
      { ...BAD, id: 't', sourceId: 'smartrecruiters', boardKey: '${CONFIG.company}' },
    ]);

    const out = await repairBoardKeys();

    expect(boardFindUnique).not.toHaveBeenCalled();
    expect(
      boardUpdate.mock.calls.map(([arg]) => {
        const { where, data } = arg as { where: { id: string }; data: { reviewNote: string } };
        return [where.id, data.reviewNote];
      })
    ).toEqual([
      ['r', 'Malformed key (a part of it is empty)'],
      ['t', 'Malformed key (it has $ in it)'],
    ]);
    expect(out).toMatchObject({ rejected: 2, merged: 0, renamed: 0 });
  });

  it('keeps an opted-out twin out of it: nothing moves, and a person is told', async () => {
    boardFindMany.mockResolvedValue([BAD]);
    boardFindUnique.mockResolvedValue({ ...TWIN, status: JobBoardStatus.OPTED_OUT });
    linkCount.mockResolvedValue(12);

    const out = await repairBoardKeys();

    expect(linkUpdateMany).not.toHaveBeenCalled();
    expect(heldRunBoards()).toEqual([['bad']]);
    expect(boardUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: JobBoardStatus.REJECTED,
          reviewNote: 'Malformed key (it has & in it): jpmc.fa.oraclecloud.com|CX_1001 opted out',
        }),
      })
    );
    expect(logWarn).toHaveBeenCalled();
    expect(out).toMatchObject({ merged: 0, rejected: 1, moved: 0 });
  });

  it('tries a board that failed again next time', async () => {
    boardFindMany.mockResolvedValue([BAD]);
    boardFindUnique.mockResolvedValue(TWIN);
    linkCount.mockResolvedValue(3);
    linkUpdateMany.mockRejectedValue(new Error('deadlock detected'));

    const out = await repairBoardKeys();

    expect(out).toMatchObject({ failed: 1, rejected: 0 });
    expect(logError).toHaveBeenCalled();
    expect(redisSet).not.toHaveBeenCalled();
  });
});
