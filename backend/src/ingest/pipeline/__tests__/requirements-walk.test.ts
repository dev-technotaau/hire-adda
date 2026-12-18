const findMany = jest.fn();
const findUnique = jest.fn();
const updatePost = jest.fn();
const redisGet = jest.fn();
const redisSet = jest.fn();
const contentFor = jest.fn();
const readingChanges = jest.fn();
const policiesFor = jest.fn();
const warn = jest.fn();

jest.mock('../../../config/prisma', () => ({
  prisma: {
    externalJobLink: {
      findMany: (...args: unknown[]) => findMany(...args),
      findUnique: (...args: unknown[]) => findUnique(...args),
    },
    jobPost: { update: (...args: unknown[]) => updatePost(...args) },
    jobSourceBoard: { findUnique: jest.fn(async () => null) },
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
  default: { info: jest.fn(), warn: (...args: unknown[]) => warn(...args), error: jest.fn() },
}));
jest.mock('../../policy/global-settings', () => ({
  getGlobalSettings: jest.fn(async () => ({})),
}));
jest.mock('../../runner/context', () => ({
  loadSource: jest.fn(async (id: string) => ({ id })),
  policiesFor: (...args: unknown[]) => policiesFor(...args),
}));
// The real reader of stored jobs; the reading itself is stubbed below.
jest.mock('../../warehouse/actions', () => jest.requireActual('../../warehouse/normalised'));
jest.mock('../../persist/job-data', () => ({
  READING_COLUMNS: [],
  applyEdits: (content: unknown) => content,
  contentFor: (...args: unknown[]) => contentFor(...args),
  parseOverrides: () => ({}),
  readingChanges: (...args: unknown[]) => readingChanges(...args),
}));

import { DEFAULT_FIELD_POLICY } from '../../policy/field-policy';
import { REQUIREMENTS_RULES_VERSION } from '../requirements';
import { readStoredRequirements, rereadRecord } from '../requirements-walk';

const stored = (over: Record<string, unknown> = {}) => ({
  title: 'Accounts Executive',
  descriptionHtml: '<p>B.Com, 2024 batch</p>',
  descriptionText: 'B.Com, 2024 batch',
  requirements: null,
  benefits: null,
  ...over,
});

const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  sourceId: 'naukri-feed',
  boardId: null,
  lockedFields: [],
  overrides: null,
  pendingRunId: null,
  rawDroppedAt: null,
  normalised: stored(),
  jobPost: { id: `job-${id}` },
  ...over,
});

const savedState = () => JSON.parse(String(redisSet.mock.calls[0][1]));

beforeEach(() => {
  jest.clearAllMocks();
  redisGet.mockResolvedValue(null);
  redisSet.mockResolvedValue('OK');
  updatePost.mockResolvedValue({});
  policiesFor.mockResolvedValue({ fields: DEFAULT_FIELD_POLICY });
  contentFor.mockImplementation((job: { descriptionText: string }) => ({
    description: job.descriptionText,
  }));
  readingChanges.mockReturnValue({ eligibleBatches: [2024] });
});

describe('the stored-description walk', () => {
  it('fills what each stored description says', async () => {
    findMany.mockResolvedValue([row('l1'), row('l2')]);
    await expect(readStoredRequirements()).resolves.toEqual({
      read: 2,
      filled: 2,
      skipped: 0,
      done: true,
    });
    expect(updatePost).toHaveBeenCalledWith({
      where: { id: 'job-l1' },
      data: { eligibleBatches: [2024] },
    });
    expect(savedState()).toMatchObject({
      version: REQUIREMENTS_RULES_VERSION,
      cursor: 'l2',
      done: true,
      read: 2,
      filled: 2,
    });
  });

  it('never asks for records whose description retention removed', async () => {
    findMany.mockResolvedValue([]);
    await readStoredRequirements();
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ jobPostId: { not: null }, rawDroppedAt: null }),
      })
    );
  });

  it('reads a stored job that lacks its text as one with no description', async () => {
    // Stored without the description fields: this failed every run until 18 Dec 2026.
    findMany.mockResolvedValue([row('l1', { normalised: { title: 'Accounts Executive' } })]);
    await expect(readStoredRequirements()).resolves.toMatchObject({ read: 1, skipped: 0 });
    expect(contentFor).toHaveBeenCalledWith(
      expect.objectContaining({ descriptionText: '', descriptionHtml: '' }),
      DEFAULT_FIELD_POLICY
    );
  });

  it('skips a record it cannot read, says which, and walks on', async () => {
    findMany.mockResolvedValue([
      row('l1'),
      row('l2', { normalised: stored({ title: 'Unreadable' }) }),
      row('l3'),
    ]);
    contentFor.mockImplementation((job: { title: string; descriptionText: string }) => {
      if (job.title === 'Unreadable') throw new TypeError('a shape the reading does not know');
      return { description: job.descriptionText };
    });
    await expect(readStoredRequirements()).resolves.toEqual({
      read: 3,
      filled: 2,
      skipped: 1,
      done: true,
    });
    expect(updatePost).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ linkId: 'l2', error: 'a shape the reading does not know' })
    );
    expect(savedState()).toMatchObject({ cursor: 'l3', done: true });
  });

  it('fails the run on a database error, so the next run reads the batch again', async () => {
    findMany.mockResolvedValue([row('l1')]);
    updatePost.mockRejectedValueOnce(new Error('connection lost'));
    await expect(readStoredRequirements()).rejects.toThrow('connection lost');
    expect(redisSet).not.toHaveBeenCalled();
  });

  it('fails the run when the field policy cannot be loaded, skipping nothing', async () => {
    findMany.mockResolvedValue([row('l1')]);
    policiesFor.mockRejectedValueOnce(new Error('database unavailable'));
    await expect(readStoredRequirements()).rejects.toThrow('database unavailable');
    expect(warn).not.toHaveBeenCalled();
    expect(redisSet).not.toHaveBeenCalled();
  });

  it('resumes after the record the last run stopped at', async () => {
    redisGet.mockResolvedValue(
      JSON.stringify({ version: REQUIREMENTS_RULES_VERSION, cursor: 'l9', done: false })
    );
    findMany.mockResolvedValue([]);
    await readStoredRequirements();
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: { gt: 'l9' } }) })
    );
  });
});

describe('reading one record again (super-admin)', () => {
  it('leaves a record whose description retention removed', async () => {
    findUnique.mockResolvedValue(
      row('l1', { rawDroppedAt: new Date('2026-12-01'), normalised: { title: 'Closed job' } })
    );
    await expect(rereadRecord('l1')).resolves.toEqual({});
    expect(contentFor).not.toHaveBeenCalled();
    expect(updatePost).not.toHaveBeenCalled();
  });

  it('writes what the stored description says', async () => {
    findUnique.mockResolvedValue(row('l1'));
    await expect(rereadRecord('l1')).resolves.toEqual({ eligibleBatches: [2024] });
    expect(updatePost).toHaveBeenCalledWith({
      where: { id: 'job-l1' },
      data: { eligibleBatches: [2024] },
    });
  });
});
