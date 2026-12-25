/**
 * What the recurring digests may name (jobs/recurring-digests.worker.ts, 22
 * Dec 2026): never the company behind a confidential job, and, to an
 * employer, only the candidates it may find.
 */
const prisma = {
  user: { findMany: jest.fn() },
  notification: { groupBy: jest.fn() },
  companyFollow: { findMany: jest.fn() },
  savedJob: { findMany: jest.fn() },
  jobPost: { findMany: jest.fn() },
  jobApplication: { findMany: jest.fn() },
  jobCandidateMatch: { findMany: jest.fn() },
  profileView: { findMany: jest.fn() },
  companyProfile: { findMany: jest.fn() },
};
const send = jest.fn();
const withoutHiddenCandidates = jest.fn();
const hiddenCandidates = jest.fn();

jest.mock('../../config/prisma', () => ({ prisma }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../ingest/surface-scope', () => ({ jobSurfaceWhere: async () => ({}) }));
jest.mock('../../services/search.service', () => ({ searchService: {} }));
jest.mock('../../services/notification.service', () => ({
  notificationService: { send: (...args: unknown[]) => send(...args) },
}));
jest.mock('../../services/digest-policy.service', () => ({
  digestPolicy: {
    underDailyCap: async (ids: string[]) => new Set(ids),
    canSend: async () => ({ ok: true }),
  },
}));
jest.mock('../../services/employer-context.service', () => ({
  getEmployerContext: async () => ({
    companyId: 'c1',
    status: 'ACTIVE',
    permissions: ['candidates.search'],
  }),
}));
jest.mock('../../matching/engine', () => ({ RECOMMEND_MIN: 40, matchRowsFor: jest.fn() }));
jest.mock('../../matching/features', () => ({ JOB_MATCH_SELECT: {} }));
jest.mock('../../services/candidate-visibility', () => ({
  withoutHiddenCandidates: (...args: unknown[]) => withoutHiddenCandidates(...args),
}));
jest.mock('../../services/anonymous-profile.service', () => ({
  hiddenCandidates: (...args: unknown[]) => hiddenCandidates(...args),
}));

import type { Job } from 'bullmq';
import {
  handleCandidateRecommendationsDigest,
  handleFollowedCompanyJobsDigest,
  handleProfileViewsDigest,
  handleSavedJobsClosingDigest,
} from '../recurring-digests.worker';

const job = { id: '1', data: {} } as unknown as Job;
const inTwoDays = () => new Date(Date.now() + 2 * 86400_000);
/** Everything the person would read, in the app and by email */
const said = () => JSON.stringify(send.mock.calls);

beforeEach(() => {
  jest.clearAllMocks();
  prisma.user.findMany.mockResolvedValue([
    { id: 'u1', firstName: 'Asha', email: 'asha@example.com', isEmailVerified: true },
  ]);
  prisma.notification.groupBy.mockResolvedValue([]);
  hiddenCandidates.mockResolvedValue(new Map());
});

describe('confidential jobs', () => {
  it('leaves them out of the round-up from followed companies', async () => {
    prisma.companyFollow.findMany.mockResolvedValue([{ companyId: 'c1' }]);
    prisma.jobPost.findMany.mockResolvedValue([]);
    await handleFollowedCompanyJobsDigest(job);
    expect(prisma.jobPost.findMany.mock.calls[0][0].where.isConfidential).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it('never names the company of a saved one that is closing', async () => {
    prisma.savedJob.findMany.mockResolvedValue([
      {
        job: {
          id: 'j1',
          title: 'Plant Head',
          expiresAt: inTwoDays(),
          isConfidential: true,
          company: { companyName: 'Acme Foods' },
        },
      },
      {
        job: {
          id: 'j2',
          title: 'Supervisor',
          expiresAt: inTwoDays(),
          isConfidential: false,
          company: { companyName: 'Open Mills' },
        },
      },
    ]);
    prisma.jobApplication.findMany.mockResolvedValue([]);
    await handleSavedJobsClosingDigest(job);
    expect(said()).not.toContain('Acme');
    expect(said()).toContain('Confidential Company');
    expect(said()).toContain('Open Mills');
  });

  it('counts a look from its company without naming it', async () => {
    prisma.profileView.findMany.mockResolvedValue([{ viewerId: 'o1' }, { viewerId: 'o2' }]);
    prisma.jobPost.findMany.mockResolvedValue([{ companyId: 'c1' }]);
    prisma.companyProfile.findMany.mockResolvedValue([{ companyName: 'Open Mills' }]);
    await handleProfileViewsDigest(job);
    const viewers = { in: ['o1', 'o2'] };
    expect(prisma.companyProfile.findMany.mock.calls[0][0].where).toEqual({
      // The viewer's own company, or the one whose team they work in
      OR: [{ userId: viewers }, { teamMembers: { some: { userId: viewers, status: 'ACTIVE' } } }],
      id: { notIn: ['c1'] },
    });
    expect(said()).toContain('2 recruiter view(s)');
  });
});

describe('the employer’s weekly candidate matches', () => {
  const match = (candidateId: string, firstName: string) => ({
    jobId: 'j1',
    candidateId,
    candidate: { firstName, lastName: '' },
  });
  beforeEach(() => {
    prisma.jobPost.findMany.mockResolvedValue([{ id: 'j1', title: 'Accountant' }]);
    prisma.jobCandidateMatch.findMany.mockResolvedValue([
      match('private-1', 'Priya'),
      match('open-1', 'Omkar'),
    ]);
  });

  it('neither names nor counts a candidate the company may not find', async () => {
    withoutHiddenCandidates.mockImplementation(async (_employer, rows, userIdOf) =>
      rows.filter((row: unknown) => userIdOf(row) !== 'private-1')
    );
    await handleCandidateRecommendationsDigest(job);
    expect(said()).not.toContain('Priya');
    expect(said()).toContain('Omkar');
    expect(send.mock.calls[0][0].message).toMatch(/^1 new candidate/);
  });

  it('sends nothing when nobody is left', async () => {
    withoutHiddenCandidates.mockResolvedValue([]);
    await handleCandidateRecommendationsDigest(job);
    expect(send).not.toHaveBeenCalled();
  });

  it('sends nothing when it can’t check who may be shown', async () => {
    withoutHiddenCandidates.mockRejectedValue(new Error('down'));
    await handleCandidateRecommendationsDigest(job);
    expect(send).not.toHaveBeenCalled();
  });
});
