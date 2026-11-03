const linkUpdateMany = jest.fn();
const linkFindMany = jest.fn();
const postUpdate = jest.fn();
const clusterFindMany = jest.fn();
const clusterUpdateMany = jest.fn();
const redisGet = jest.fn();
const redisSet = jest.fn();

jest.mock('../../../config/prisma', () => ({
  prisma: {
    externalJobLink: {
      updateMany: (...args: unknown[]) => linkUpdateMany(...args),
      findMany: (...args: unknown[]) => linkFindMany(...args),
    },
    jobPost: { update: (...args: unknown[]) => postUpdate(...args) },
    jobDuplicateCluster: {
      findMany: (...args: unknown[]) => clusterFindMany(...args),
      updateMany: (...args: unknown[]) => clusterUpdateMany(...args),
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
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { JobSourceCategory } from '@prisma/client';
import { DEDUPE_RULES_VERSION } from '../../dedupe/resolve';
import { DESCRIPTION_RULES_VERSION, noDescriptionHtml } from '../../persist/job-data';
import { PLACE_RULES_VERSION } from '../infer-place';
import { reconsiderRules } from '../reconsider';

/** Redis as the rule sets left it: their versions, by key. */
let stored: Record<string, string> = {};

beforeEach(() => {
  jest.clearAllMocks();
  stored = {};
  redisGet.mockImplementation(async (key: string) => stored[key] ?? null);
  redisSet.mockImplementation(async (key: string, value: string) => {
    stored[key] = value;
    return 'OK';
  });
  linkUpdateMany.mockResolvedValue({ count: 0 });
  linkFindMany.mockResolvedValue([]);
  postUpdate.mockResolvedValue({});
  clusterFindMany.mockResolvedValue([]);
  clusterUpdateMany.mockResolvedValue({ count: 0 });
});

const rejections = (code: string) =>
  linkUpdateMany.mock.calls.find(
    ([args]) => (args as { where: { rejectCode?: string } }).where.rejectCode === code
  )?.[0] as { where: Record<string, unknown>; data: unknown } | undefined;

describe('reconsiderRules', () => {
  it("sends the engine's rejections for no place back for a fresh decision", async () => {
    await reconsiderRules();
    expect(rejections('LOCATION_UNRESOLVED')).toEqual({
      where: { state: 'REJECTED', rejectCode: 'LOCATION_UNRESOLVED', rejectedBy: null },
      data: { contentHash: 'reprocess' },
    });
    expect(stored['ingest:reconsider:places']).toBe(String(PLACE_RULES_VERSION));
  });

  it('sends back rejections for a short description only where the category sets no minimum', async () => {
    await reconsiderRules();
    const call = rejections('DESCRIPTION_TOO_SHORT')!;
    const categories = (call.where.source as { category: { in: string[] } }).category.in;
    expect(categories).toEqual(
      expect.arrayContaining([
        JobSourceCategory.ATS_PUBLIC,
        JobSourceCategory.ATS_PARTNER,
        JobSourceCategory.EMPLOYER_FEED,
        JobSourceCategory.CAREERS_SITE,
        JobSourceCategory.GOVERNMENT,
      ])
    );
    expect(categories).not.toContain(JobSourceCategory.AGGREGATOR);
    expect(categories).not.toContain(JobSourceCategory.STAFFING_FEED);
    expect(stored['ingest:reconsider:descriptions']).toBe(String(DESCRIPTION_RULES_VERSION));
  });

  it('flags the records with no description and says so on their live pages', async () => {
    linkFindMany.mockResolvedValueOnce([
      {
        id: 'l1',
        companyName: 'Kotak Mahindra Bank',
        jobPost: {
          id: 'j1',
          description: "<p></p><p>Read the full description on Kotak Mahindra Bank's site.</p>",
        },
      },
      {
        id: 'l2',
        companyName: 'Honeywell',
        jobPost: { id: 'j2', description: noDescriptionHtml('Honeywell') },
      },
    ]);
    await reconsiderRules();

    expect(linkUpdateMany).toHaveBeenCalledWith({
      where: {
        normalised: { path: ['descriptionText'], equals: '' },
        NOT: { flags: { has: 'DESCRIPTION_MISSING' } },
      },
      data: { flags: { push: 'DESCRIPTION_MISSING' } },
    });
    // Live pages a person hasn't edited.
    expect(linkFindMany.mock.calls[0][0].where).toMatchObject({
      state: { in: ['ACTIVE', 'HIDDEN_TEMP'] },
      NOT: { lockedFields: { has: 'description' } },
    });
    // One that already says so is left alone.
    expect(postUpdate).toHaveBeenCalledTimes(1);
    expect(postUpdate).toHaveBeenCalledWith({
      where: { id: 'j1' },
      data: { description: noDescriptionHtml('Kotak Mahindra Bank') },
    });
  });

  it('dissolves the duplicate groups no one confirmed and decides their hidden copies again', async () => {
    clusterFindMany.mockResolvedValue([{ id: 'c1' }, { id: 'c2' }]);
    linkUpdateMany.mockImplementation(async (args: { data: { contentHash?: string } }) => ({
      count: args.data.contentHash === 'reprocess' ? 3 : 0,
    }));
    const out = await reconsiderRules();

    expect(clusterFindMany).toHaveBeenCalledWith({
      where: { status: 'NEEDS_REVIEW' },
      select: { id: true },
    });
    expect(linkUpdateMany).toHaveBeenCalledWith({
      where: { clusterId: { in: ['c1', 'c2'] }, state: 'DUPLICATE' },
      data: { contentHash: 'reprocess' },
    });
    expect(linkUpdateMany).toHaveBeenCalledWith({
      where: { clusterId: { in: ['c1', 'c2'] } },
      data: { clusterId: null },
    });
    expect(clusterUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ['c1', 'c2'] }, status: 'NEEDS_REVIEW' },
      data: { status: 'DISSOLVED', memberCount: 0 },
    });
    // It names no rejection code, so no rejection is sent back for it.
    expect(out.duplicates).toEqual({ marked: 0, also: 3 });
    expect(stored['ingest:reconsider:duplicates']).toBe(String(DEDUPE_RULES_VERSION));
  });

  it('never sends back every rejection for a rule set that names no code', async () => {
    await reconsiderRules();
    const unfiltered = linkUpdateMany.mock.calls.filter(
      ([args]) =>
        (args as { where: { state?: string; rejectCode?: string } }).where.state === 'REJECTED' &&
        !(args as { where: { rejectCode?: string } }).where.rejectCode
    );
    expect(unfiltered).toEqual([]);
  });

  it('does each once for each version of its rules', async () => {
    stored = {
      'ingest:reconsider:places': String(PLACE_RULES_VERSION),
      'ingest:reconsider:descriptions': String(DESCRIPTION_RULES_VERSION),
      'ingest:reconsider:duplicates': String(DEDUPE_RULES_VERSION),
    };
    expect(await reconsiderRules()).toEqual({});
    expect(linkUpdateMany).not.toHaveBeenCalled();
    expect(clusterFindMany).not.toHaveBeenCalled();
  });

  it('does a rule set again when its rules change', async () => {
    stored = {
      'ingest:reconsider:places': String(PLACE_RULES_VERSION),
      'ingest:reconsider:descriptions': String(DESCRIPTION_RULES_VERSION - 1),
      'ingest:reconsider:duplicates': String(DEDUPE_RULES_VERSION),
    };
    const out = await reconsiderRules();
    expect(Object.keys(out)).toEqual(['descriptions']);
    expect(rejections('LOCATION_UNRESOLVED')).toBeUndefined();
  });
});
