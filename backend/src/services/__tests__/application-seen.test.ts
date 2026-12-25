/**
 * An application the employer has looked at (24 Dec 2026). "Viewed" was in
 * every list and nothing set it. It is set once, only on a new application of
 * that company, and never gets in the way of opening the page.
 */
const mockFind = jest.fn();
const mockUpdate = jest.fn();
jest.mock('../../config/prisma', () => {
  const prisma = {
    jobApplication: {
      findMany: (a: unknown) => mockFind(a),
      updateMany: (a: unknown) => mockUpdate(a),
    },
  };
  return { __esModule: true, prisma, default: prisma };
});
const mockWarn = jest.fn();
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { warn: (...a: unknown[]) => mockWarn(...a) },
}));
const mockPublish = jest.fn();
jest.mock('../../kafka/producer', () => ({ publishEvent: (...a: unknown[]) => mockPublish(...a) }));
const mockTrack = jest.fn();
jest.mock('../profile-view.service', () => ({
  profileViewService: { trackView: (...a: unknown[]) => mockTrack(...a) },
}));
const mockCompany = jest.fn();
jest.mock('../employer-context.service', () => ({
  findAccessibleCompany: (...a: unknown[]) => mockCompany(...a),
}));

import { KafkaTopics } from '../../kafka/topics';
import { markApplicationsSeen, noteProfileOpened } from '../application-seen';

beforeEach(() => {
  jest.clearAllMocks();
  mockFind.mockResolvedValue([{ id: 'a1', jobId: 'j1', candidateId: 'c1' }]);
  mockUpdate.mockResolvedValue({ count: 1 });
  mockCompany.mockResolvedValue({ id: 'k1' });
});

describe('marking applications as viewed', () => {
  it('takes only this company’s, and only while they are new', async () => {
    expect(await markApplicationsSeen('k1', { applicationId: 'a1' })).toEqual(['a1']);
    expect(mockFind.mock.calls[0][0].where).toEqual({
      id: 'a1',
      status: 'APPLIED',
      job: { companyId: 'k1' },
    });
    expect(mockUpdate.mock.calls[0][0]).toMatchObject({
      where: { id: 'a1', status: 'APPLIED' },
      data: { status: 'VIEWED', viewedAt: expect.any(Date) },
    });
  });

  it('takes all of a candidate’s with the company when their profile is opened', async () => {
    await markApplicationsSeen('k1', { candidateUserId: 'u9' });
    expect(mockFind.mock.calls[0][0].where).toEqual({
      candidate: { userId: 'u9' },
      status: 'APPLIED',
      job: { companyId: 'k1' },
    });
  });

  it('tells the company’s own systems', async () => {
    await markApplicationsSeen('k1', { applicationId: 'a1' });
    expect(mockPublish).toHaveBeenCalledWith(KafkaTopics.APPLICATION_STATUS_CHANGED, 'a1', {
      applicationId: 'a1',
      status: 'VIEWED',
      previousStatus: 'APPLIED',
      jobId: 'j1',
      candidateId: 'c1',
    });
  });

  it('leaves a stage that was set in between, and says nothing of it', async () => {
    mockUpdate.mockResolvedValue({ count: 0 });
    expect(await markApplicationsSeen('k1', { applicationId: 'a1' })).toEqual([]);
    expect(mockPublish).not.toHaveBeenCalled();
  });

  it('never throws', async () => {
    mockFind.mockRejectedValue(new Error('database away'));
    expect(await markApplicationsSeen('k1', { applicationId: 'a1' })).toEqual([]);
    expect(mockWarn).toHaveBeenCalledTimes(1);
  });
});

describe('an employer opening a profile', () => {
  it('is kept for the candidate, and their applications to the company are viewed', async () => {
    await noteProfileOpened('employer1', 'u9');
    expect(mockTrack).toHaveBeenCalledWith('employer1', 'u9', 'CANDIDATE_PROFILE');
    expect(mockCompany.mock.calls[0][0]).toBe('employer1');
    expect(mockUpdate).toHaveBeenCalledTimes(1);
  });

  it('marks nothing for an account without a company, and never throws', async () => {
    mockCompany.mockResolvedValue(null);
    await noteProfileOpened('employer1', 'u9');
    expect(mockFind).not.toHaveBeenCalled();
    mockTrack.mockRejectedValue(new Error('database away'));
    await expect(noteProfileOpened('employer1', 'u9')).resolves.toBeUndefined();
  });
});
