/**
 * Records whose stored description is entity-encoded HTML, processed again
 * from their stored item under today's rules (6 Nov 2026): the board due to
 * run soonest first, a board mid-run left to its run, each record once a
 * version, and the walk stopped for good once none is left.
 */
const queryRaw = jest.fn();
const runsFindMany = jest.fn();
const redisGet = jest.fn();
const redisSet = jest.fn();
const redisDel = jest.fn();
const smembers = jest.fn();
const sadd = jest.fn();
const expire = jest.fn();
const runAllowed = jest.fn();
const reprocessRecords = jest.fn();

jest.mock('../../../config/prisma', () => ({
  prisma: {
    $queryRaw: (...args: unknown[]) => queryRaw(...args),
    jobIngestRun: { findMany: (...args: unknown[]) => runsFindMany(...args) },
  },
}));
jest.mock('../../../config/redis', () => ({
  redis: {
    get: (...args: unknown[]) => redisGet(...args),
    set: (...args: unknown[]) => redisSet(...args),
    del: (...args: unknown[]) => redisDel(...args),
    smembers: (...args: unknown[]) => smembers(...args),
    sadd: (...args: unknown[]) => sadd(...args),
    expire: (...args: unknown[]) => expire(...args),
  },
}));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../../engine', () => ({ runAllowed: (...args: unknown[]) => runAllowed(...args) }));
jest.mock('../../warehouse/edit', () => ({
  reprocessRecords: (...args: unknown[]) => reprocessRecords(...args),
}));

import {
  ENCODED_DESCRIPTIONS_BATCH,
  ENCODED_DESCRIPTIONS_VERSION,
  fixEncodedDescriptions,
} from '../fix-encoded-descriptions';

const DONE_KEY = 'ingest:fix-encoded-descriptions:done';
const LOCK_KEY = 'ingest:fix-encoded-descriptions:lock';
const TRIED_KEY = `ingest:fix-encoded-descriptions:v${ENCODED_DESCRIPTIONS_VERSION}:tried`;

beforeEach(() => {
  jest.clearAllMocks();
  redisGet.mockResolvedValue(null);
  redisSet.mockResolvedValue('OK');
  redisDel.mockResolvedValue(1);
  smembers.mockResolvedValue([]);
  sadd.mockResolvedValue(1);
  expire.mockResolvedValue(1);
  runAllowed.mockResolvedValue({ ok: true });
  runsFindMany.mockResolvedValue([]);
  reprocessRecords.mockResolvedValue({ runIds: ['r1'] });
});

describe('fixEncodedDescriptions', () => {
  it('processes the records found again, marks them taken and frees the lock', async () => {
    queryRaw.mockResolvedValueOnce([
      { id: 'a', boardId: 'idfc' },
      { id: 'b', boardId: null },
    ]);
    const out = await fixEncodedDescriptions();
    expect(out).toEqual({ found: 2, reprocessed: 2 });
    expect(reprocessRecords).toHaveBeenCalledWith(['a', 'b'], null);
    expect(sadd).toHaveBeenCalledWith(TRIED_KEY, 'a', 'b');
    expect(expire).toHaveBeenCalledWith(TRIED_KEY, 30 * 24 * 3_600);
    expect(redisSet).toHaveBeenCalledWith(LOCK_KEY, '1', 'EX', 15 * 60, 'NX');
    expect(redisDel).toHaveBeenCalledWith(LOCK_KEY);
    expect(redisSet).not.toHaveBeenCalledWith(DONE_KEY, expect.anything());
  });

  it('leaves out records already taken this version, a batch at a time, the board due soonest first', async () => {
    smembers.mockResolvedValueOnce(['old-1', 'old-2']);
    queryRaw.mockResolvedValueOnce([{ id: 'a', boardId: null }]);
    await fixEncodedDescriptions();
    expect(smembers).toHaveBeenCalledWith(TRIED_KEY);
    const [sql, ...values] = queryRaw.mock.calls[0] as [TemplateStringsArray, ...unknown[]];
    expect(values).toContainEqual(['old-1', 'old-2']);
    expect(values).toContain(ENCODED_DESCRIPTIONS_BATCH);
    expect(sql.join('?')).toMatch(/ORDER BY b\."nextRunAt" ASC NULLS LAST/);
  });

  it('leaves a board mid-run to its run, and takes its records later', async () => {
    queryRaw.mockResolvedValueOnce([
      { id: 'a', boardId: 'cisco' },
      { id: 'b', boardId: 'idfc' },
    ]);
    runsFindMany.mockResolvedValueOnce([{ boardId: 'cisco' }]);
    const out = await fixEncodedDescriptions();
    expect(out).toEqual({ found: 2, reprocessed: 1 });
    expect(reprocessRecords).toHaveBeenCalledWith(['b'], null);
    expect(sadd).toHaveBeenCalledWith(TRIED_KEY, 'b');
  });

  it('waits while every record found is on a board mid-run', async () => {
    queryRaw.mockResolvedValueOnce([{ id: 'a', boardId: 'cisco' }]);
    runsFindMany.mockResolvedValueOnce([{ boardId: 'cisco' }]);
    const out = await fixEncodedDescriptions();
    expect(out).toMatchObject({ found: 1, reprocessed: 0, skipped: 'Their boards are mid-run' });
    expect(reprocessRecords).not.toHaveBeenCalled();
    expect(redisSet).not.toHaveBeenCalledWith(DONE_KEY, expect.anything());
  });

  it('stops for good once none is left', async () => {
    queryRaw.mockResolvedValueOnce([]);
    const out = await fixEncodedDescriptions();
    expect(out).toEqual({ found: 0, reprocessed: 0 });
    expect(redisSet).toHaveBeenCalledWith(DONE_KEY, String(ENCODED_DESCRIPTIONS_VERSION));
    expect(reprocessRecords).not.toHaveBeenCalled();
  });

  it('does nothing once done', async () => {
    redisGet.mockResolvedValueOnce(String(ENCODED_DESCRIPTIONS_VERSION));
    const out = await fixEncodedDescriptions();
    expect(out).toMatchObject({ skipped: 'Done' });
    expect(runAllowed).not.toHaveBeenCalled();
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('reads nothing while the engine is held back', async () => {
    runAllowed.mockResolvedValueOnce({ ok: false, reason: 'The engine is paused' });
    const out = await fixEncodedDescriptions();
    expect(out).toMatchObject({ reprocessed: 0, skipped: 'The engine is paused' });
    expect(queryRaw).not.toHaveBeenCalled();
    expect(redisSet).not.toHaveBeenCalled();
  });

  it('runs one batch at a time', async () => {
    redisSet.mockResolvedValueOnce(null);
    const out = await fixEncodedDescriptions();
    expect(out).toMatchObject({ reprocessed: 0, skipped: 'A batch is still running' });
    expect(queryRaw).not.toHaveBeenCalled();
    expect(redisDel).not.toHaveBeenCalled();
  });

  it('takes a batch that failed again next time, and frees the lock', async () => {
    queryRaw.mockResolvedValueOnce([{ id: 'a', boardId: null }]);
    reprocessRecords.mockRejectedValueOnce(new Error('database unavailable'));
    await expect(fixEncodedDescriptions()).rejects.toThrow('database unavailable');
    expect(sadd).not.toHaveBeenCalled();
    expect(redisDel).toHaveBeenCalledWith(LOCK_KEY);
  });
});
