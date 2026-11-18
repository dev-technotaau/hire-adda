/**
 * A form's unnamed draft (the job form's autosave) is kept: until 18 Nov 2026
 * it was looked up by the compound unique key with a null name, which Prisma
 * refuses, so every save was a PrismaClientValidationError (answered 400).
 */
const mockFormDraft = {
  findFirst: jest.fn(),
  update: jest.fn(),
  count: jest.fn(),
  create: jest.fn(),
};

jest.mock('../../config/prisma', () => ({
  __esModule: true,
  prisma: { formDraft: mockFormDraft },
  default: { formDraft: mockFormDraft },
}));

import { draftService } from '../draft.service';

const data = { title: 'Sales Associate' };

beforeEach(() => {
  for (const fn of Object.values(mockFormDraft)) fn.mockReset();
  mockFormDraft.update.mockImplementation(async (args: { data: unknown }) => ({
    id: 'd1',
    ...args,
  }));
  mockFormDraft.create.mockImplementation(async (args: { data: unknown }) => ({
    id: 'd2',
    ...args,
  }));
});

describe('saving a draft', () => {
  it("keeps a form's first unnamed draft, looked up by a null name", async () => {
    mockFormDraft.findFirst.mockResolvedValue(null);
    mockFormDraft.count.mockResolvedValue(0);
    await draftService.saveDraft('u1', 'JOB_POSTING', data);
    expect(mockFormDraft.findFirst.mock.calls[0][0]).toMatchObject({
      where: { userId: 'u1', formType: 'JOB_POSTING', name: null },
    });
    expect(mockFormDraft.create).toHaveBeenCalledWith({
      data: { userId: 'u1', formType: 'JOB_POSTING', data, name: null },
    });
  });

  it('replaces the draft it already has', async () => {
    mockFormDraft.findFirst.mockResolvedValue({ id: 'd1' });
    await draftService.saveDraft('u1', 'JOB_POSTING', data, '  ');
    expect(mockFormDraft.update).toHaveBeenCalledWith({ where: { id: 'd1' }, data: { data } });
    expect(mockFormDraft.create).not.toHaveBeenCalled();
    expect(mockFormDraft.count).not.toHaveBeenCalled();
  });

  it('refuses a new draft past the limit per form', async () => {
    mockFormDraft.findFirst.mockResolvedValue(null);
    mockFormDraft.count.mockResolvedValue(10);
    await expect(
      draftService.saveDraft('u1', 'JOB_POSTING', data, 'Night shift')
    ).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(mockFormDraft.create).not.toHaveBeenCalled();
  });
});
