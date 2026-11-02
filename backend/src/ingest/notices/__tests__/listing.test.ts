const groupBy = jest.fn();
const updateMany = jest.fn();
const findBoards = jest.fn();
const findCompany = jest.fn();
const findLink = jest.fn();

jest.mock('../../../config/prisma', () => ({
  prisma: {
    externalJobLink: {
      groupBy: (...args: unknown[]) => groupBy(...args),
      findFirst: (...args: unknown[]) => findLink(...args),
    },
    jobSourceBoard: {
      updateMany: (...args: unknown[]) => updateMany(...args),
      findMany: (...args: unknown[]) => findBoards(...args),
    },
    companyProfile: { findUnique: (...args: unknown[]) => findCompany(...args) },
  },
}));

import {
  boardHasLiveJob,
  companyJobsPath,
  linkBoardCompany,
  linkBoardsToCompanies,
} from '../listing';

const board = { id: 'b1', companyId: null, postsForOthers: false };

describe('a board and its company', () => {
  beforeEach(() => jest.clearAllMocks());

  it('keeps a company already set, and reads nothing', async () => {
    await expect(linkBoardCompany({ ...board, companyId: 'set' })).resolves.toBe('set');
    expect(groupBy).not.toHaveBeenCalled();
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('learns the company most of its records belong to, and saves it', async () => {
    groupBy.mockResolvedValue([{ companyId: 'c1', _count: { companyId: 125 } }]);

    await expect(linkBoardCompany(board)).resolves.toBe('c1');

    expect(groupBy.mock.calls[0][0].orderBy).toEqual({ _count: { companyId: 'desc' } });
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'b1', companyId: null },
      data: { companyId: 'c1' },
    });
  });

  it('has no company before any record has one', async () => {
    groupBy.mockResolvedValue([]);
    await expect(linkBoardCompany(board)).resolves.toBeNull();
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('never takes a company for a board that posts for other employers', async () => {
    await expect(linkBoardCompany({ ...board, postsForOthers: true })).resolves.toBeNull();
    expect(groupBy).not.toHaveBeenCalled();
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('sweeps only boards with records and no company, leaving staffing firms out', async () => {
    findBoards.mockResolvedValue([board, { ...board, id: 'b2' }]);
    groupBy
      .mockResolvedValueOnce([{ companyId: 'c1', _count: { companyId: 3 } }])
      .mockResolvedValueOnce([]);

    await expect(linkBoardsToCompanies()).resolves.toBe(1);

    expect(findBoards.mock.calls[0][0].where).toEqual({
      companyId: null,
      postsForOthers: false,
      links: { some: { companyId: { not: null } } },
    });
  });
});

describe('where the notice links to', () => {
  beforeEach(() => jest.clearAllMocks());

  it('opens the Jobs tab of a public company page', async () => {
    findCompany.mockResolvedValue({ slug: 'csb-bank', publicSearchable: true });
    await expect(companyJobsPath({ ...board, companyId: 'c1' })).resolves.toBe(
      '/companies/csb-bank?tab=jobs'
    );
  });

  it('has nothing to show for a hidden page, one with no slug, or no company', async () => {
    findCompany.mockResolvedValueOnce({ slug: 'gone', publicSearchable: false });
    await expect(companyJobsPath({ ...board, companyId: 'c1' })).resolves.toBeNull();

    findCompany.mockResolvedValueOnce({ slug: null, publicSearchable: true });
    await expect(companyJobsPath({ ...board, companyId: 'c1' })).resolves.toBeNull();

    groupBy.mockResolvedValueOnce([]);
    await expect(companyJobsPath(board)).resolves.toBeNull();
  });

  it('counts only a live record with a page as listed', async () => {
    findLink.mockResolvedValueOnce({ id: 'l1' });
    await expect(boardHasLiveJob('b1')).resolves.toBe(true);
    expect(findLink.mock.calls[0][0].where).toEqual({
      boardId: 'b1',
      state: 'ACTIVE',
      jobPostId: { not: null },
    });

    findLink.mockResolvedValueOnce(null);
    await expect(boardHasLiveJob('b1')).resolves.toBe(false);
  });
});
