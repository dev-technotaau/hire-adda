const queryRaw = jest.fn();
const findRules = jest.fn();
const executeRaw = jest.fn();
const redisGet = jest.fn();
const redisSet = jest.fn();

jest.mock('../../../config/prisma', () => ({
  prisma: {
    $queryRaw: (...args: unknown[]) => queryRaw(...args),
    $transaction: async (fn: (tx: unknown) => Promise<void>) =>
      fn({ $executeRaw: (...args: unknown[]) => executeRaw(...args) }),
    jobMappingRule: { findMany: (...args: unknown[]) => findRules(...args) },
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
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../mapping', () => ({
  loadMappingEngine: jest.fn(async () => ({
    matchAny: (_field: string, values: Array<string | null | undefined>) =>
      values[0]?.includes('Engineer')
        ? { ruleId: 'r', target: { functionalArea: 'ENGINEERING' }, value: values[0] }
        : null,
  })),
}));

import { areaRulesFingerprint, reclassifyAreas } from '../reclassify';

const link = (over: Record<string, unknown> = {}) => ({
  id: 'l1',
  sourceId: 's1',
  jobPostId: 'j1',
  functionalArea: null,
  lockedFields: [],
  title: 'Site Engineer',
  category: null,
  department: null,
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  findRules.mockResolvedValue([{ id: 'r', pattern: 'engineer' }]);
  redisGet.mockResolvedValue(null);
  redisSet.mockResolvedValue('OK');
  queryRaw.mockResolvedValue([]);
  executeRaw.mockResolvedValue(1);
});

describe('reclassifyAreas', () => {
  it('rewrites a record the rules now answer differently, and its job', async () => {
    queryRaw.mockResolvedValue([link()]);
    const result = await reclassifyAreas();
    expect(result).toMatchObject({ read: 1, changed: 1, done: true });
    expect(executeRaw).toHaveBeenCalledTimes(2);
  });

  it('leaves alone a record already right', async () => {
    queryRaw.mockResolvedValue([link({ functionalArea: 'ENGINEERING' })]);
    const result = await reclassifyAreas();
    expect(result.changed).toBe(0);
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it('clears an area no rule supports any more', async () => {
    queryRaw.mockResolvedValue([link({ title: 'Associate', functionalArea: 'SALES' })]);
    expect((await reclassifyAreas()).changed).toBe(1);
  });

  it('never overrides a field staff locked', async () => {
    queryRaw.mockResolvedValue([link({ lockedFields: ['functionalArea'] })]);
    const result = await reclassifyAreas();
    expect(result).toMatchObject({ changed: 0, locked: 1 });
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it('updates a staged record that has no job yet', async () => {
    queryRaw.mockResolvedValue([link({ jobPostId: null })]);
    await reclassifyAreas();
    expect(executeRaw).toHaveBeenCalledTimes(1);
  });

  it('resumes where the last batch stopped', async () => {
    const fingerprint = await areaRulesFingerprint();
    redisGet.mockResolvedValue(JSON.stringify({ fingerprint, cursor: 'l9', done: false }));
    await reclassifyAreas();
    expect(queryRaw.mock.calls[0]).toContain('l9');
  });

  it('keeps walking after a full batch', async () => {
    queryRaw.mockResolvedValue(
      Array.from({ length: 500 }, (_, i) =>
        link({ id: `l${String(i).padStart(3, '0')}`, functionalArea: 'ENGINEERING' })
      )
    );
    const result = await reclassifyAreas();
    expect(result.done).toBe(false);
    expect(JSON.parse(redisSet.mock.calls[0][1])).toMatchObject({ cursor: 'l499', done: false });
  });

  it('does nothing once every record has met these rules', async () => {
    const fingerprint = await areaRulesFingerprint();
    redisGet.mockResolvedValue(JSON.stringify({ fingerprint, cursor: 'l9', done: true }));
    expect(await reclassifyAreas()).toMatchObject({ read: 0, done: true });
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('starts over when a rule changes', async () => {
    redisGet.mockResolvedValue(
      JSON.stringify({ fingerprint: 'older rules', cursor: 'l9', done: true })
    );
    await reclassifyAreas();
    expect(queryRaw).toHaveBeenCalledTimes(1);
    expect(queryRaw.mock.calls[0]).not.toContain('l9');
  });

  it('survives a marker it can’t read', async () => {
    redisGet.mockResolvedValue('{not json');
    await expect(reclassifyAreas()).resolves.toMatchObject({ read: 0 });
  });
});
