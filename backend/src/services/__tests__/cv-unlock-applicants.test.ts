/**
 * Applicants' contacts (cv-unlock.service, 22 Nov 2026): a candidate's own
 * application gives the company their contact with no CV unlock while the job
 * is open. Once it closes, expires or is paused they are locked again, unless
 * the company unlocked them itself (that unlock stays). An application the
 * employer made from the CV database never counts.
 */
const prisma = {
  user: { findFirst: jest.fn() },
  candidateProfile: { findUnique: jest.fn() },
  resourceLedger: { findFirst: jest.fn(), findMany: jest.fn() },
  jobApplication: { findFirst: jest.fn(), findMany: jest.fn() },
  assistedHiringMatchedProfile: { findMany: jest.fn() },
};
const consumeResource = jest.fn();
const getActiveEntitlementsForUser = jest.fn();

jest.mock('../../config/prisma', () => ({ prisma }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../entitlement.service', () => ({
  consumeResource: (...args: unknown[]) => consumeResource(...args),
  getActiveEntitlementsForUser: (...args: unknown[]) => getActiveEntitlementsForUser(...args),
  resolveBillingUserId: async (userId: string) => userId,
}));
jest.mock('../employer-context.service', () => ({
  companyAccessWhere: (userId: string) => ({ companyOf: userId }),
  getEmployerContext: jest.fn(async () => null),
  hasTeamPermission: jest.fn(() => true),
}));
jest.mock('../candidate-visibility', () => ({
  assertCandidateOpenTo: jest.fn(async () => undefined),
}));
jest.mock('../webhooks/emit', () => ({
  emitCvUnlocked: jest.fn(async () => undefined),
}));
// The anonymous profile (STAGE-FEATURES EP4): an employer may not unlock an
// anonymous candidate before they accept its request to connect
const assertIdentityOpen = jest.fn();
jest.mock('../anonymous-profile.service', () => ({
  assertIdentityOpen: (...args: unknown[]) => assertIdentityOpen(...args),
}));

import { getContactVisibilitySet, unlockContact } from '../cv-unlock.service';

/** The where every "their own application to an open job" lookup uses */
const OPEN_OWN_APPLICATION = {
  OR: [{ source: null }, { source: { notIn: ['EMPLOYER_SHORTLISTED', 'EMPLOYER_SELECTED'] } }],
  job: { status: 'OPEN', company: { companyOf: 'employer' } },
};

const candidate = {
  id: 'cand-1',
  email: 'cand@example.com',
  mobileNumber: null,
  candidateProfile: { phone: '+919000000000', alternateEmail: null, alternatePhone: null },
};

beforeEach(() => {
  jest.clearAllMocks();
  getActiveEntitlementsForUser.mockResolvedValue({ features: {} });
  prisma.resourceLedger.findMany.mockResolvedValue([]);
  prisma.jobApplication.findMany.mockResolvedValue([]);
  prisma.assistedHiringMatchedProfile.findMany.mockResolvedValue([]);
  prisma.user.findFirst.mockResolvedValue(candidate);
  prisma.resourceLedger.findFirst.mockResolvedValue(null);
  prisma.jobApplication.findFirst.mockResolvedValue(null);
  consumeResource.mockResolvedValue(undefined);
  assertIdentityOpen.mockResolvedValue(undefined);
});

describe("who an employer may contact among a page's candidates", () => {
  it("counts only a candidate's own application to one of its jobs that is still open", async () => {
    prisma.jobApplication.findMany.mockResolvedValue([{ candidate: { userId: 'cand-1' } }]);
    const { all, visible } = await getContactVisibilitySet('employer', ['cand-1', 'cand-2']);
    expect(all).toBe(false);
    expect([...visible]).toEqual(['cand-1']);
    expect(prisma.jobApplication.findMany.mock.calls[0][0].where).toEqual({
      candidate: { userId: { in: ['cand-1', 'cand-2'] } },
      ...OPEN_OWN_APPLICATION,
    });
  });

  it('keeps a candidate the company unlocked, whatever happened to the job', async () => {
    prisma.resourceLedger.findMany.mockResolvedValue([{ refId: 'cand-2' }]);
    const { visible } = await getContactVisibilitySet('employer', ['cand-1', 'cand-2']);
    expect([...visible]).toEqual(['cand-2']);
  });

  it('shows everyone on an unlimited-unlock plan', async () => {
    getActiveEntitlementsForUser.mockResolvedValue({
      features: { 'feature.cv_unlock_unlimited': true },
    });
    const { all } = await getContactVisibilitySet('employer', ['cand-1']);
    expect(all).toBe(true);
    expect(prisma.jobApplication.findMany).not.toHaveBeenCalled();
  });
});

describe('unlocking an applicant', () => {
  it('is free while they have their own application to a job still open', async () => {
    prisma.jobApplication.findFirst.mockResolvedValue({ id: 'app-1' });
    const result = await unlockContact({ employerUserId: 'employer', candidateId: 'cand-1' });
    expect(result).toMatchObject({ email: 'cand@example.com', cached: true });
    expect(consumeResource).not.toHaveBeenCalled();
    expect(prisma.jobApplication.findFirst.mock.calls[0][0].where).toEqual({
      candidate: { userId: 'cand-1' },
      ...OPEN_OWN_APPLICATION,
    });
  });

  it('uses one CV unlock once the job is no longer open', async () => {
    // No own application to an open job: closed, expired, paused, or the employer's shortlist
    const result = await unlockContact({ employerUserId: 'employer', candidateId: 'cand-1' });
    expect(result).toMatchObject({ cached: false });
    expect(consumeResource).toHaveBeenCalledWith(
      expect.objectContaining({ unit: 'CV_UNLOCK', amount: 1, refId: 'cand-1' })
    );
  });

  it('refuses an anonymous candidate before anything is spent, and never holds back staff', async () => {
    const refusal = Object.assign(new Error('This candidate is anonymous'), {
      statusCode: 409,
      code: 'ANONYMOUS_CANDIDATE',
    });
    assertIdentityOpen.mockRejectedValue(refusal);
    await expect(
      unlockContact({ employerUserId: 'employer', candidateId: 'cand-1' })
    ).rejects.toMatchObject({ code: 'ANONYMOUS_CANDIDATE' });
    expect(consumeResource).not.toHaveBeenCalled();

    // Staff: the check isn't made at all
    assertIdentityOpen.mockClear();
    await unlockContact({
      employerUserId: 'admin-1',
      candidateId: 'cand-1',
      requesterRole: 'SUPER_ADMIN',
    });
    expect(assertIdentityOpen).not.toHaveBeenCalled();
  });

  it('costs nothing again after the company unlocked them, and asks about no application', async () => {
    prisma.resourceLedger.findFirst.mockResolvedValue({ id: 'ledger-1' });
    const result = await unlockContact({ employerUserId: 'employer', candidateId: 'cand-1' });
    expect(result).toMatchObject({ cached: true });
    expect(consumeResource).not.toHaveBeenCalled();
    expect(prisma.jobApplication.findFirst).not.toHaveBeenCalled();
  });
});
