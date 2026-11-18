const linkUpdateMany = jest.fn();
const linkFindMany = jest.fn();
const linkUpdate = jest.fn();
const linkCount = jest.fn();
const postUpdate = jest.fn();
const clusterFindMany = jest.fn();
const clusterUpdateMany = jest.fn();
const clusterUpdate = jest.fn();
const redisGet = jest.fn();
const redisSet = jest.fn();
const reopenUnanswered = jest.fn();

jest.mock('../../reconcile/expiry', () => ({
  reopenUnansweredClosures: (...args: unknown[]) => reopenUnanswered(...args),
}));
jest.mock('../../../config/prisma', () => ({
  prisma: {
    externalJobLink: {
      updateMany: (...args: unknown[]) => linkUpdateMany(...args),
      findMany: (...args: unknown[]) => linkFindMany(...args),
      update: (...args: unknown[]) => linkUpdate(...args),
      count: (...args: unknown[]) => linkCount(...args),
    },
    jobPost: { update: (...args: unknown[]) => postUpdate(...args) },
    jobDuplicateCluster: {
      findMany: (...args: unknown[]) => clusterFindMany(...args),
      updateMany: (...args: unknown[]) => clusterUpdateMany(...args),
      update: (...args: unknown[]) => clusterUpdate(...args),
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
jest.mock('../../warehouse/actions', () => ({
  // As the real one: a stored job with a title, or nothing.
  normalisedOf: (link: { normalised: unknown }) => {
    const n = link.normalised as { title?: unknown } | null;
    return n && typeof n.title === 'string' ? n : null;
  },
}));

import { JobSourceCategory } from '@prisma/client';
import { DEDUPE_RULES_VERSION } from '../../dedupe/resolve';
import { DESCRIPTION_RULES_VERSION, noDescriptionHtml } from '../../persist/job-data';
import { PLACE_RULES_VERSION } from '../infer-place';
import {
  QUALITY_BACKFILL_VERSION,
  TTL_REOPEN_VERSION,
  reconsiderRules,
  separateWorkplaces,
} from '../reconsider';
import { TITLE_LENGTH_RULES_VERSION } from '../validate';

/** Every rule set already done: a test sets back the one it reads. */
const allDone = () => ({
  'ingest:reconsider:places': String(PLACE_RULES_VERSION),
  'ingest:reconsider:descriptions': String(DESCRIPTION_RULES_VERSION),
  'ingest:reconsider:duplicates': String(DEDUPE_RULES_VERSION),
  'ingest:reconsider:titles': String(TITLE_LENGTH_RULES_VERSION),
  'ingest:reconsider:quality': String(QUALITY_BACKFILL_VERSION),
  'ingest:reconsider:ttl-closures': String(TTL_REOPEN_VERSION),
});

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
  linkUpdate.mockResolvedValue({});
  postUpdate.mockResolvedValue({});
  clusterFindMany.mockResolvedValue([]);
  clusterUpdateMany.mockResolvedValue({ count: 0 });
  reopenUnanswered.mockResolvedValue(0);
});

const rejections = (code: string) =>
  linkUpdateMany.mock.calls.find(([args]) =>
    (args as { where: { rejectCode?: { in?: string[] } } }).where.rejectCode?.in?.includes(code)
  )?.[0] as { where: Record<string, unknown>; data: unknown } | undefined;

describe('reconsiderRules', () => {
  it('reopens once the jobs closed as TTL that no page answered for', async () => {
    stored = { ...allDone(), 'ingest:reconsider:ttl-closures': '0' };
    reopenUnanswered.mockResolvedValue(607);
    const out = await reconsiderRules();
    expect(out).toEqual({ 'ttl-closures': { marked: 0, also: 607 } });
    expect(stored['ingest:reconsider:ttl-closures']).toBe(String(TTL_REOPEN_VERSION));
    expect(await reconsiderRules()).toEqual({});
    expect(reopenUnanswered).toHaveBeenCalledTimes(1);
  });

  it("sends the engine's rejections for no place back for a fresh decision", async () => {
    await reconsiderRules();
    expect(rejections('LOCATION_UNRESOLVED')).toEqual({
      where: { state: 'REJECTED', rejectCode: { in: ['LOCATION_UNRESOLVED'] }, rejectedBy: null },
      data: { contentHash: 'reprocess' },
    });
    expect(stored['ingest:reconsider:places']).toBe(String(PLACE_RULES_VERSION));
  });

  it("sends back the engine's rejections for a title's length (any length is a title now)", async () => {
    stored = { ...allDone(), 'ingest:reconsider:titles': '0' };
    const out = await reconsiderRules();
    expect(rejections('TITLE_TOO_SHORT')).toEqual({
      where: {
        state: 'REJECTED',
        rejectCode: { in: ['TITLE_TOO_SHORT', 'TITLE_TOO_LONG'] },
        rejectedBy: null,
      },
      data: { contentHash: 'reprocess' },
    });
    expect(Object.keys(out)).toEqual(['titles']);
  });

  it('scores the records left with no quality score, from what they stored', async () => {
    stored = { ...allDone(), 'ingest:reconsider:quality': '0' };
    linkFindMany.mockResolvedValueOnce([
      {
        id: 'l1',
        normalised: {
          title: 'Relationship Manager',
          descriptionText: '',
          snippetOnly: false,
          city: 'Thane',
          sourcePostedAt: '2026-11-01T00:00:00.000Z',
          experienceKnown: true,
          jobTypeKnown: true,
          salaryDisclosed: false,
          skills: [],
          functionalArea: 'BANKING',
          companyDomain: 'kotak.com',
        },
      },
      // Nothing to score it from.
      { id: 'l2', normalised: { descriptionText: 'no title' } },
    ]);
    const out = await reconsiderRules();
    // 10 not a snippet, 10 a city, 8 posted, 8 experience, 5 job type, 7 area, 7 domain.
    expect(linkUpdate).toHaveBeenCalledTimes(1);
    expect(linkUpdate).toHaveBeenCalledWith({ where: { id: 'l1' }, data: { qualityScore: 55 } });
    expect(linkFindMany.mock.calls[0][0].where).toMatchObject({ qualityScore: 0 });
    expect(out.quality).toEqual({ marked: 0, also: 1 });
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
    stored = allDone();
    expect(await reconsiderRules()).toEqual({});
    expect(linkUpdateMany).not.toHaveBeenCalled();
    expect(clusterFindMany).not.toHaveBeenCalled();
  });

  it('does a rule set again when its rules change', async () => {
    stored = {
      ...allDone(),
      'ingest:reconsider:descriptions': String(DESCRIPTION_RULES_VERSION - 1),
    };
    const out = await reconsiderRules();
    expect(Object.keys(out)).toEqual(['descriptions']);
    expect(rejections('LOCATION_UNRESOLVED')).toBeUndefined();
  });
});

describe('separateWorkplaces', () => {
  const stored = (id: string, name: string) => ({
    item: {
      detail: { workLocation: [{ LocationId: id, LocationName: name, TownOrCity: 'Mumbai' }] },
    },
  });
  const hidden = (
    id: string,
    siteKey: string | null,
    duplicateOfId = 'j1',
    clusterId: string | null = 'c1'
  ) => ({
    id,
    boardId: 'kotak',
    fingerprint: 'fp',
    duplicateOfId,
    clusterId,
    normalised: siteKey ? { siteKey } : {},
  });

  it('fills in workplaces from stored details and decides again the copies at another branch', async () => {
    linkFindMany
      // The records Oracle sent before: one without its workplace yet, one with
      .mockResolvedValueOnce([
        {
          id: 'a',
          rawPayload: stored('1354', '1354-Mumbai - Dadar (East)-MAH'),
          normalised: { title: 'PAM' },
        },
        {
          id: 'b',
          rawPayload: stored('0631', 'x'),
          normalised: { title: 'PAM', siteKey: 'oracle:0631' },
        },
      ])
      // The hidden copies
      .mockResolvedValueOnce([
        hidden('d1', 'oracle:0960'), // another branch: decided again
        hidden('d2', 'oracle:1354'), // the live copy's branch: stays a copy
        hidden('d3', 'oracle:1279', 'j9', 'c2'), // behind a careers site's copy of the same job
        hidden('d4', null), // names no branch
      ])
      // The public copies they stand behind
      .mockResolvedValueOnce([
        { jobPostId: 'j1', boardId: 'kotak', state: 'ACTIVE' },
        { jobPostId: 'j9', boardId: 'kotak-careers', state: 'ACTIVE' },
      ])
      // Live copies on the board
      .mockResolvedValueOnce([
        { boardId: 'kotak', fingerprint: 'fp', normalised: { siteKey: 'oracle:1354' } },
      ]);
    linkCount.mockResolvedValue(2);
    clusterUpdate.mockResolvedValue({});

    const changed = await separateWorkplaces();

    // Only the key: the job shows its branch once it is read again
    expect(linkUpdate).toHaveBeenCalledTimes(1);
    expect(linkUpdate).toHaveBeenCalledWith({
      where: { id: 'a' },
      data: { normalised: { title: 'PAM', siteKey: 'oracle:1354' } },
    });
    expect(linkUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ['d1'] }, state: 'DUPLICATE' },
      data: { contentHash: 'reprocess', clusterId: null },
    });
    expect(clusterUpdate).toHaveBeenCalledWith({ where: { id: 'c1' }, data: { memberCount: 2 } });
    expect(changed).toBe(2);
  });

  it('changes nothing where no record names a workplace', async () => {
    linkFindMany.mockResolvedValueOnce([
      { id: 'a', rawPayload: { item: { detail: {} } }, normalised: { title: 'PAM' } },
    ]);
    expect(await separateWorkplaces()).toBe(0);
    expect(linkUpdate).not.toHaveBeenCalled();
    expect(linkUpdateMany).not.toHaveBeenCalled();
  });
});
