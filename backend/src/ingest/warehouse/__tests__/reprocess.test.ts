/**
 * Records processed again from their stored items (Recheck, the rejected
 * re-check, the encoded-descriptions walk): a run per source and board, each
 * with its board, so a careers site's job comes out as its board's own runs
 * read it (6 Nov 2026: read without the board, it lost the board's domain and
 * name, and its next run counted it changed).
 */
const findMany = jest.fn();
const updateMany = jest.fn();
const processInbound = jest.fn();

jest.mock('../../../config/prisma', () => ({
  prisma: {
    externalJobLink: {
      findMany: (...args: unknown[]) => findMany(...args),
      updateMany: (...args: unknown[]) => updateMany(...args),
    },
  },
}));
jest.mock('../../../middleware/error', () => ({ AppError: class AppError extends Error {} }));
jest.mock('../../persist/job-data', () => ({ EDITABLE_FIELDS: [], parseOverrides: jest.fn() }));
jest.mock('../../persist/lifecycle', () => ({ addVersion: jest.fn(), applyToLiveJob: jest.fn() }));
jest.mock('../../policy/field-policy', () => ({ fieldPolicySchema: {} }));
jest.mock('../../runner/context', () => ({ loadSource: jest.fn(), policiesFor: jest.fn() }));
jest.mock('../actions', () => ({ normalisedOf: jest.fn() }));
jest.mock('../../search-resync', () => ({ resyncJobs: jest.fn() }));
jest.mock('../../items', () => ({
  processInbound: (...args: unknown[]) => processInbound(...args),
}));

import { reprocessRecords } from '../edit';

const link = (id: string, sourceId: string, boardId: string | null) => ({
  id,
  sourceId,
  boardId,
  externalId: `ext-${id}`,
  contentHash: 'stored',
  rawPayload: { item: { jobId: id }, fields: { title: `Job ${id}` } },
});

beforeEach(() => {
  jest.clearAllMocks();
  updateMany.mockResolvedValue({ count: 1 });
});

describe('reprocessRecords', () => {
  it('runs once per source and board, each with its board', async () => {
    findMany.mockResolvedValueOnce([
      link('a', 's1', 'idfc'),
      link('b', 's1', 'cisco'),
      link('c', 's1', 'idfc'),
      link('d', 's2', null),
    ]);
    processInbound
      .mockResolvedValueOnce({ runId: 'r1' })
      .mockResolvedValueOnce({ runId: 'r2' })
      .mockResolvedValueOnce({ runId: 'r3' });

    const out = await reprocessRecords(['a', 'b', 'c', 'd'], 'admin-1');

    expect(out).toEqual({ runIds: ['r1', 'r2', 'r3'] });
    expect(processInbound).toHaveBeenCalledTimes(3);
    expect(processInbound.mock.calls[0][0]).toMatchObject({
      sourceId: 's1',
      boardId: 'idfc',
      mode: 'upsert',
      trigger: 'EVENT',
      actorId: 'admin-1',
      jobs: [
        { externalId: 'ext-a', raw: { jobId: 'a' }, fields: { title: 'Job a' } },
        { externalId: 'ext-c', raw: { jobId: 'c' }, fields: { title: 'Job c' } },
      ],
    });
    expect(processInbound.mock.calls[1][0]).toMatchObject({ sourceId: 's1', boardId: 'cisco' });
    expect(processInbound.mock.calls[2][0]).toMatchObject({ sourceId: 's2', boardId: null });
    // Each group's stored hash is cleared first, so the run decides them again.
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['a', 'c'] } },
      data: { contentHash: 'reprocess' },
    });
  });

  it('reads only records that kept their stored item', async () => {
    findMany.mockResolvedValueOnce([]);
    const out = await reprocessRecords(['gone'], null);
    expect(out).toEqual({ runIds: [] });
    expect(findMany.mock.calls[0][0].where).toMatchObject({ id: { in: ['gone'] } });
    expect(findMany.mock.calls[0][0].select).toMatchObject({ boardId: true });
    expect(processInbound).not.toHaveBeenCalled();
  });
});
