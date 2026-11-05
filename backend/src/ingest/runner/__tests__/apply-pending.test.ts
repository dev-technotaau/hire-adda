/**
 * Applying a run's held changes: a job a person published by hand over a
 * check (one with no description) stays up when a held change would hide it
 * for that same check, and any other suppression still hides it. "Apply
 * changes only" applies the content updates and nothing else.
 */
const findMany = jest.fn();
const update = jest.fn();
const updateManyLinks = jest.fn();
const updateVersions = jest.fn();
const applyToLiveJob = jest.fn();
const closeRecord = jest.fn();
const publishedOverCheck = jest.fn();

jest.mock('../../../config/prisma', () => ({
  prisma: {
    externalJobLink: {
      findMany: (...args: unknown[]) => findMany(...args),
      update: (...args: unknown[]) => update(...args),
      updateMany: (...args: unknown[]) => updateManyLinks(...args),
    },
    externalJobLinkVersion: { updateMany: (...args: unknown[]) => updateVersions(...args) },
  },
}));
jest.mock('../../../config/redis', () => ({ redis: {} }));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../../persist/lifecycle', () => ({
  ExternalCloseReason: {
    SOURCE_CLOSED: 'SOURCE_CLOSED',
    BLOCKLISTED: 'BLOCKLISTED',
    ADMIN_HIDDEN: 'ADMIN_HIDDEN',
  },
  SoftHideReason: {},
  addVersion: jest.fn(),
  applyToLiveJob: (...args: unknown[]) => applyToLiveJob(...args),
  closeRecord: (...args: unknown[]) => closeRecord(...args),
  reopenRecord: jest.fn(),
  restoreSoftHidden: jest.fn(),
}));
jest.mock('../../warehouse/actions', () => ({
  normalisedOf: (link: { normalised: unknown }) => link.normalised,
  promoteDuplicate: jest.fn(),
}));
jest.mock('../../warehouse/published-over', () => ({
  publishedOverCheck: (...args: unknown[]) => publishedOverCheck(...args),
}));
jest.mock('../../companies/resolve', () => ({ createUnclaimedCompany: jest.fn() }));

import type { FieldPolicy } from '../../policy/field-policy';
import { applyHeldContent, applyPending } from '../finalize';

const held = (reason: string) => ({
  id: 'l1',
  jobPostId: 'j1',
  companyId: 'c1',
  clusterId: null,
  pendingPatch: { action: 'suppress', reason },
  normalised: { title: 'Relationship Manager', companyName: 'Kotak Mahindra Bank' },
});
const ctx = { fields: {} as FieldPolicy, sourceKey: 'oracle-recruiting' };

beforeEach(() => {
  jest.clearAllMocks();
  update.mockResolvedValue({});
  updateManyLinks.mockResolvedValue({ count: 0 });
  updateVersions.mockResolvedValue({ count: 1 });
  applyToLiveJob.mockResolvedValue({});
  closeRecord.mockResolvedValue(true);
});

describe('applyPending', () => {
  it('keeps up a job a person published over the same check, with its new content', async () => {
    findMany.mockResolvedValueOnce([held('DESCRIPTION_TOO_SHORT')]);
    publishedOverCheck.mockResolvedValue('DESCRIPTION_TOO_SHORT');
    const out = await applyPending('run1', ctx);
    expect(out).toMatchObject({ applied: 1, closed: 0 });
    expect(closeRecord).not.toHaveBeenCalled();
    expect(applyToLiveJob).toHaveBeenCalledWith(
      expect.objectContaining({ runId: 'run1', companyId: null })
    );
    expect(updateVersions).toHaveBeenCalledWith(
      expect.objectContaining({ data: { action: 'APPLIED' } })
    );
  });

  it('still hides a job for a check no one overrode', async () => {
    findMany.mockResolvedValueOnce([held('BLOCKLISTED_DOMAIN')]);
    publishedOverCheck.mockResolvedValue('DESCRIPTION_TOO_SHORT');
    const out = await applyPending('run1', ctx);
    expect(out.applied).toBe(0);
    expect(closeRecord).toHaveBeenCalledTimes(1);
    expect(applyToLiveJob).not.toHaveBeenCalled();
  });

  it('still hides a job no one published by hand', async () => {
    findMany.mockResolvedValueOnce([held('DESCRIPTION_TOO_SHORT')]);
    publishedOverCheck.mockResolvedValue(null);
    await applyPending('run1', ctx);
    expect(closeRecord).toHaveBeenCalledTimes(1);
  });

  it('reads on after the last change done, so applying one never passes over the next', async () => {
    const batch = Array.from({ length: 200 }, (_, i) => ({
      ...held('BLOCKLISTED_DOMAIN'),
      id: `l${String(i).padStart(3, '0')}`,
    }));
    findMany.mockResolvedValueOnce(batch).mockResolvedValueOnce([]);
    publishedOverCheck.mockResolvedValue(null);
    await applyPending('run1', ctx);
    expect(closeRecord).toHaveBeenCalledTimes(200);
    expect(findMany).toHaveBeenCalledTimes(2);
    // Applying clears a record's pendingRunId: a cursor on it would skip one.
    expect(findMany.mock.calls[1][0].where).toEqual({ pendingRunId: 'run1', id: { gt: 'l199' } });
    expect(findMany.mock.calls[1][0]).not.toHaveProperty('skip');
  });
});

describe('applyHeldContent ("apply changes only")', () => {
  const record = (id: string, pendingPatch: unknown, state = 'ACTIVE') => ({
    ...held('DESCRIPTION_TOO_SHORT'),
    id,
    state,
    pendingPatch,
  });

  it('applies the content updates, and leaves hides, closes and reopens to the next run', async () => {
    findMany.mockResolvedValueOnce([
      record('l1', { action: 'apply' }),
      record('l2', { action: 'suppress', reason: 'DESCRIPTION_TOO_SHORT' }),
      record('l3', { action: 'close', reason: 'Closed at the source' }),
      record('l4', { action: 'reopen', sightings: 1, apply: true }, 'CLOSED'),
    ]);
    const out = await applyHeldContent('run1', ctx);
    expect(out).toEqual({ applied: 1, recheck: 2, dropped: 1, failed: 0 });
    // Nothing is hidden, closed or reopened, and the job a hide was held for keeps its page.
    expect(closeRecord).not.toHaveBeenCalled();
    expect(publishedOverCheck).not.toHaveBeenCalled();
    expect(applyToLiveJob).toHaveBeenCalledTimes(1);
    expect(applyToLiveJob).toHaveBeenCalledWith(
      expect.objectContaining({ runId: 'run1', link: expect.objectContaining({ id: 'l1' }) })
    );
    const dataFor = (id: string) =>
      update.mock.calls.find(([arg]) => arg.where.id === id)?.[0].data as Record<string, unknown>;
    // A live record's held hide or close: decided again by the board's next run.
    expect(dataFor('l2')).toMatchObject({ pendingRunId: null, contentHash: 'reprocess' });
    expect(dataFor('l3')).toMatchObject({ pendingRunId: null, contentHash: 'reprocess' });
    // A held reopen is dropped: a later sighting reopens the job.
    expect(dataFor('l4')).toMatchObject({ pendingRunId: null });
    expect(dataFor('l4')).not.toHaveProperty('contentHash');
    // The run's other held versions are marked not applied.
    expect(updateVersions).toHaveBeenLastCalledWith({
      where: { runId: 'run1', action: 'PENDING' },
      data: expect.objectContaining({ action: 'NONE' }),
    });
  });

  it('marks only a live record for re-check', async () => {
    findMany.mockResolvedValueOnce([
      record('l1', { action: 'suppress', reason: 'DESCRIPTION_TOO_SHORT' }, 'SUPPRESSED'),
    ]);
    const out = await applyHeldContent('run1', ctx);
    expect(out).toMatchObject({ recheck: 0, dropped: 1 });
    expect(update.mock.calls[0][0].data).not.toHaveProperty('contentHash');
  });

  it('goes on past a record that fails, and clears what is left', async () => {
    findMany.mockResolvedValueOnce([
      record('l1', { action: 'apply' }),
      record('l2', { action: 'apply' }),
    ]);
    applyToLiveJob.mockRejectedValueOnce(new Error('deadlock')).mockResolvedValueOnce({});
    const out = await applyHeldContent('run1', ctx);
    expect(out).toEqual({ applied: 1, recheck: 0, dropped: 0, failed: 1 });
    // The record that failed keeps its live job as it was, and no change is left waiting.
    expect(updateManyLinks).toHaveBeenCalledWith({
      where: { pendingRunId: 'run1' },
      data: expect.objectContaining({ pendingRunId: null }),
    });
  });
});
