/**
 * A board with no job in India in its last 3 runs, and nothing open, is read
 * weekly until one appears (5 Nov 2026: US-only careers sites).
 */
const runs = jest.fn();
const openCount = jest.fn();
const boardUpdate = jest.fn();

jest.mock('../../../config/prisma', () => ({
  prisma: {
    jobIngestRun: { findMany: (...args: unknown[]) => runs(...args) },
    externalJobLink: { count: (...args: unknown[]) => openCount(...args) },
    jobSourceBoard: { update: (...args: unknown[]) => boardUpdate(...args) },
  },
}));

import { QUIET_AFTER_RUNS, QUIET_EVERY_MS, restQuietBoard } from '../quiet-board';

const india = (...counts: number[]) => counts.map((inScope) => ({ inScope }));

beforeEach(() => {
  jest.clearAllMocks();
  openCount.mockResolvedValue(0);
  boardUpdate.mockResolvedValue({});
});

describe('restQuietBoard', () => {
  it(`rests a board a week after ${QUIET_AFTER_RUNS} runs with no job in India`, async () => {
    runs.mockResolvedValueOnce(india(0, 0, 0));
    const before = Date.now();
    expect(await restQuietBoard('b1')).toBe(true);
    expect(runs.mock.calls[0][0]).toMatchObject({
      where: { boardId: 'b1', operation: 'FETCH_NEW', status: 'SUCCEEDED', dryRun: false },
      take: QUIET_AFTER_RUNS,
    });
    const next = (boardUpdate.mock.calls[0][0].data.nextRunAt as Date).getTime();
    expect(next - before).toBeGreaterThanOrEqual(QUIET_EVERY_MS);
    expect(next - before).toBeLessThan(QUIET_EVERY_MS + 60_000);
  });

  it('keeps a board that found a job in India in one of them', async () => {
    runs.mockResolvedValueOnce(india(0, 2, 0));
    expect(await restQuietBoard('b1')).toBe(false);
    expect(boardUpdate).not.toHaveBeenCalled();
  });

  it('waits for three runs before judging a new board', async () => {
    runs.mockResolvedValueOnce(india(0, 0));
    expect(await restQuietBoard('b1')).toBe(false);
  });

  it('keeps a board that still has records open (their pages need its runs)', async () => {
    runs.mockResolvedValueOnce(india(0, 0, 0));
    openCount.mockResolvedValueOnce(4);
    expect(await restQuietBoard('b1')).toBe(false);
    expect(boardUpdate).not.toHaveBeenCalled();
  });
});
