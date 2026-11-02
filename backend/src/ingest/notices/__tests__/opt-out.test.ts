/**
 * What the notice email promises: "Your roles and your company page are removed …
 * and nothing is listed again." The opt-out link goes through optOutBoard.
 */
const findBoard = jest.fn();
const findBoards = jest.fn();
const updateBoard = jest.fn();
const updateNotices = jest.fn();
const updateNotice = jest.fn();
const countCompanies = jest.fn();
const findCompanies = jest.fn();
const findCompany = jest.fn();
const updateCompanies = jest.fn();
const upsertBlock = jest.fn();
const createEvent = jest.fn();
const purgeRecords = jest.fn();
const notifyAdmins = jest.fn();
const clearCompanyBranding = jest.fn();

jest.mock('../../../config/prisma', () => ({
  prisma: {
    jobSourceBoard: {
      findUnique: (...args: unknown[]) => findBoard(...args),
      findMany: (...args: unknown[]) => findBoards(...args),
      update: (...args: unknown[]) => updateBoard(...args),
      updateMany: jest.fn(),
    },
    employerNotice: {
      update: (...args: unknown[]) => updateNotice(...args),
      updateMany: (...args: unknown[]) => updateNotices(...args),
    },
    employerNoticeEvent: { create: (...args: unknown[]) => createEvent(...args) },
    companyProfile: {
      count: (...args: unknown[]) => countCompanies(...args),
      findMany: (...args: unknown[]) => findCompanies(...args),
      findUnique: (...args: unknown[]) => findCompany(...args),
      updateMany: (...args: unknown[]) => updateCompanies(...args),
    },
    ingestBlocklist: { upsert: (...args: unknown[]) => upsertBlock(...args) },
    externalJobLink: { groupBy: jest.fn(), findFirst: jest.fn() },
  },
}));
jest.mock('../../../config/logger', () => ({ __esModule: true, default: { warn: jest.fn() } }));
jest.mock('../../../config/env', () => ({ env: {} }));
jest.mock('../../../middleware/error', () => ({ AppError: class extends Error {} }));
jest.mock('../../../services/cache-tags', () => ({
  SEARCH_TAGS: { employers: 'employers' },
  bumpTags: jest.fn(),
  companySlugTag: (slug: string) => slug,
}));
jest.mock('../../../services/indexnow.service', () => ({ companyUrl: (slug: string) => slug }));
jest.mock('../../queues', () => ({ ingestItemsQueue: {}, ingestNoticeQueue: {} }));
jest.mock('../../persist/lifecycle', () => ({
  ExternalCloseReason: { OPTED_OUT: 'OPTED_OUT' },
  applyToLiveJob: jest.fn(),
  purgeRecords: (...args: unknown[]) => purgeRecords(...args),
}));
jest.mock('../template', () => ({ approvedNoticeVersion: jest.fn() }));
jest.mock('../tokens', () => ({ makeToken: jest.fn() }));
jest.mock('../../notify/admin', () => ({
  notifyAdmins: (...args: unknown[]) => notifyAdmins(...args),
}));
jest.mock('../../seo/ramp', () => ({ queueIndexNow: jest.fn() }));
jest.mock('../../companies/branding', () => ({
  clearCompanyBranding: (...args: unknown[]) => clearCompanyBranding(...args),
}));

import { optOutBoard, optOutEmployer } from '../notices';

const board = {
  id: 'b1',
  companyId: 'c1',
  postsForOthers: false,
  primaryDomain: 'acme.com',
  displayName: 'Acme',
  boardKey: 'acme',
};
const page = { id: 'c1', slug: 'acme', seoIndexable: true };
const company = {
  companyName: 'Acme',
  primaryDomain: 'acme.com',
  claimStatus: 'UNCLAIMED',
  aliases: [],
};

describe('opting out by the notice link', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    purgeRecords.mockResolvedValue(5);
    findBoard.mockResolvedValue(board);
    findCompany.mockResolvedValue(company);
    findBoards.mockResolvedValue([]);
  });

  it("takes an unclaimed employer's page and its images", async () => {
    findCompanies.mockResolvedValue([page]);
    countCompanies.mockResolvedValue(1);

    await optOutBoard({ boardId: 'b1', channel: 'EMAIL_LINK', noticeId: 'n1' });

    expect(updateCompanies).toHaveBeenCalledWith({
      where: { id: { in: ['c1'] } },
      data: { publicSearchable: false, seoIndexable: false },
    });
    expect(clearCompanyBranding).toHaveBeenCalledWith(['c1'], 'opt-out', null);
    expect(purgeRecords).toHaveBeenCalledWith({ boardId: 'b1' }, 'OPTED_OUT', undefined);
    expect(purgeRecords).toHaveBeenCalledWith({ companyId: 'c1' }, 'OPTED_OUT', undefined);
    expect(notifyAdmins).toHaveBeenCalledTimes(1);
  });

  it("stops the employer's other boards and blocks their domains", async () => {
    findCompanies.mockResolvedValue([page]);
    countCompanies.mockResolvedValue(1);
    findBoards.mockResolvedValue([{ id: 'b2', primaryDomain: 'acme-careers.com' }]);

    await optOutBoard({ boardId: 'b1', channel: 'EMAIL_LINK', noticeId: 'n1' });

    expect(updateBoard).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'b2' },
        data: expect.objectContaining({ status: 'OPTED_OUT', nextRunAt: null }),
      })
    );
    expect(purgeRecords).toHaveBeenCalledWith({ boardId: 'b2' }, 'OPTED_OUT', undefined);
    expect(upsertBlock.mock.calls.map(([arg]) => arg.create.value)).toContain('acme-careers.com');
    // The other board's notice waiting to go won't.
    expect(updateNotices).toHaveBeenCalledWith({
      where: { boardId: 'b2', status: 'PENDING' },
      data: { status: 'SUPERSEDED' },
    });
    expect(notifyAdmins).toHaveBeenCalledTimes(1);
  });

  it('looks for other boards by company and domain, never a board the employer connected', async () => {
    findCompanies.mockResolvedValue([page]);
    countCompanies.mockResolvedValue(1);

    await optOutBoard({ boardId: 'b1', channel: 'EMAIL_LINK' });

    expect(findBoards.mock.calls[0][0].where).toEqual({
      id: { not: 'b1' },
      status: { notIn: ['OPTED_OUT', 'DEAD'] },
      connectedBy: null,
      OR: [{ companyId: 'c1' }, { primaryDomain: 'acme.com' }],
    });
  });

  it("leaves a registered employer's page, images and company-linked boards alone", async () => {
    findCompanies.mockResolvedValue([]);
    countCompanies.mockResolvedValue(0);
    findCompany.mockResolvedValue({ ...company, claimStatus: 'VERIFIED' });

    await optOutBoard({ boardId: 'b1', channel: 'EMAIL_LINK' });

    expect(updateCompanies).not.toHaveBeenCalled();
    expect(clearCompanyBranding).not.toHaveBeenCalled();
    expect(findBoards.mock.calls[0][0].where.OR).toEqual([{ primaryDomain: 'acme.com' }]);
  });

  it('still opts out when the images cannot be deleted', async () => {
    findCompanies.mockResolvedValue([page]);
    countCompanies.mockResolvedValue(1);
    clearCompanyBranding.mockRejectedValueOnce(new Error('cloudinary down'));

    await expect(optOutBoard({ boardId: 'b1', channel: 'EMAIL_LINK' })).resolves.toBeUndefined();

    expect(notifyAdmins).toHaveBeenCalledTimes(1);
  });

  it('has no other boards to look for with no company and no domain', async () => {
    findBoard.mockResolvedValue({
      ...board,
      companyId: null,
      postsForOthers: true,
      primaryDomain: null,
    });

    await optOutBoard({ boardId: 'b1', channel: 'EMAIL_LINK' });

    expect(findBoards).not.toHaveBeenCalled();
    expect(updateCompanies).not.toHaveBeenCalled();
  });
});

describe('opting out by domain', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    purgeRecords.mockResolvedValue(1);
    findCompany.mockResolvedValue(company);
    countCompanies.mockResolvedValue(1);
    findCompanies.mockResolvedValue([]);
  });

  it('skips a board the first one already stopped, so it alerts once', async () => {
    // The first query lists both boards; the board's own search then finds its sibling.
    findBoards
      .mockResolvedValueOnce([{ id: 'b1' }, { id: 'b2' }])
      .mockResolvedValueOnce([{ id: 'b2', primaryDomain: 'acme.com' }]);
    findBoard
      .mockResolvedValueOnce({ status: 'ACTIVE' })
      .mockResolvedValueOnce(board)
      .mockResolvedValueOnce({ status: 'OPTED_OUT' });

    await optOutEmployer({ domain: 'acme.com', channel: 'BOT_FORM' });

    expect(notifyAdmins).toHaveBeenCalledTimes(1);
  });
});
