/**
 * A record that had a page gets that page back: same JobPost, same address,
 * open again, instead of a new JobPost refused its stable slug (4 Nov 2026).
 */
const postFindUnique = jest.fn();
const postUpdate = jest.fn();
const linkUpdate = jest.fn();
const versionCreate = jest.fn();
const announceIndexable = jest.fn();

jest.mock('../../../config/prisma', () => {
  const tx = {
    jobPost: { update: (...args: unknown[]) => postUpdate(...args) },
    externalJobLink: { update: (...args: unknown[]) => linkUpdate(...args) },
    externalJobLinkVersion: { create: (...args: unknown[]) => versionCreate(...args) },
  };
  return {
    prisma: {
      ...tx,
      jobPost: {
        findUnique: (...args: unknown[]) => postFindUnique(...args),
        update: (...args: unknown[]) => postUpdate(...args),
      },
      $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
    },
  };
});
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../../metrics', () => ({
  ingestListLag: { observe: jest.fn() },
  ingestRemoveLag: { observe: jest.fn() },
}));
jest.mock('../../events', () => ({ announceExternal: jest.fn() }));
jest.mock('../../seo/ramp', () => ({
  announceIndexable: (...args: unknown[]) => announceIndexable(...args),
}));

import type { ExternalJobLink } from '@prisma/client';
import type { FieldPolicy } from '../../policy/field-policy';
import type { NormalisedJob } from '../../types';
import { republishRecord } from '../lifecycle';

const link = (over: Partial<ExternalJobLink> = {}) =>
  ({
    id: 'l1',
    sourceId: 's1',
    jobPostId: 'j1',
    publishedAt: new Date('2026-11-01T03:24:41Z'),
    state: 'DUPLICATE',
    ...over,
  }) as unknown as ExternalJobLink;
const args = (over: Partial<ExternalJobLink> = {}) => ({
  link: link(over),
  job: { title: 'Company Apprentice' } as NormalisedJob,
  companyId: 'c1',
  fields: {} as FieldPolicy,
  seoMode: 'INDEX_NO_MARKUP' as const,
  indexNow: true,
  runId: 'r1',
});

beforeEach(() => {
  jest.clearAllMocks();
  postUpdate.mockResolvedValue({});
  linkUpdate.mockResolvedValue({ id: 'l1', version: 3 });
  versionCreate.mockResolvedValue({});
});

describe('republishRecord', () => {
  it('opens the job its record had, at the same address, live again', async () => {
    // The page, then (inside the content update) a job with nothing to change.
    postFindUnique
      .mockResolvedValueOnce({ id: 'j1', slug: 'company-apprentice-kone-chennai-yi5dsl28' })
      .mockResolvedValueOnce(null);
    expect(await republishRecord(args())).toBe('j1');
    expect(postUpdate).toHaveBeenCalledWith({
      where: { id: 'j1' },
      data: expect.objectContaining({
        status: 'OPEN',
        closedAt: null,
        companyId: 'c1',
        seoMode: 'INDEX_NO_MARKUP',
      }),
    });
    expect(linkUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'l1' },
        data: expect.objectContaining({ state: 'ACTIVE', pendingRunId: null }),
      })
    );
    expect(versionCreate.mock.calls[0][0].data).toMatchObject({
      action: 'PUBLISHED',
      note: 'Published again',
      runId: 'r1',
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(announceIndexable).toHaveBeenCalledWith(
      'company-apprentice-kone-chennai-yi5dsl28',
      'INDEX_NO_MARKUP',
      true
    );
  });

  it('leaves a record with no page, or whose page is gone, to a new publish', async () => {
    expect(await republishRecord(args({ jobPostId: null }))).toBeNull();
    postFindUnique.mockResolvedValueOnce(null);
    expect(await republishRecord(args())).toBeNull();
    expect(postUpdate).not.toHaveBeenCalled();
  });
});
