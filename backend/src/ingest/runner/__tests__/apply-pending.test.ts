/**
 * Applying a run's held changes: a job a person published by hand over a
 * check (one with no description) stays up when a held change would hide it
 * for that same check, and any other suppression still hides it.
 */
const findMany = jest.fn();
const update = jest.fn();
const updateVersions = jest.fn();
const applyToLiveJob = jest.fn();
const closeRecord = jest.fn();
const publishedOverCheck = jest.fn();

jest.mock('../../../config/prisma', () => ({
  prisma: {
    externalJobLink: {
      findMany: (...args: unknown[]) => findMany(...args),
      update: (...args: unknown[]) => update(...args),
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
import { applyPending } from '../finalize';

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
