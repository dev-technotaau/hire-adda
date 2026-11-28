/**
 * The anonymous profile (services/anonymous-profile.service.ts; STAGE-FEATURES
 * EP4, §9.4): what an employer sees in place of the candidate, who may see
 * them, and the requests to connect.
 */
const prisma = {
  candidateProfile: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    update: jest.fn(),
  },
  jobApplication: { findMany: jest.fn() },
  candidateConnectRequest: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    create: jest.fn(),
    count: jest.fn(),
  },
  resourceLedger: { findMany: jest.fn() },
  savedCandidate: { findMany: jest.fn() },
  assistedHiringMatchedProfile: { findMany: jest.fn() },
  jobPost: { findFirst: jest.fn(), findMany: jest.fn(), findUnique: jest.fn() },
  user: { findUnique: jest.fn() },
  companyProfile: { findUnique: jest.fn() },
};
const findAccessibleCompany = jest.fn();
const holdsStageFeature = jest.fn();
const stageFeatureOn = jest.fn();
const unlockContact = jest.fn();
const assertCandidateOpenTo = jest.fn();
const send = jest.fn();

jest.mock('../../config/prisma', () => ({ prisma }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../config/env', () => ({ env: { FRONTEND_URL: 'https://hireadda.in' } }));
jest.mock('../employer-context.service', () => ({
  findAccessibleCompany: (...args: unknown[]) => findAccessibleCompany(...args),
  companyAccessWhere: (userId: string) => ({ userId }),
}));
jest.mock('../entitlement.service', () => ({
  resolveBillingUserId: async (id: string) => id,
}));
jest.mock('../../config/stage-features', () => ({
  holdsStageFeature: (...args: unknown[]) => holdsStageFeature(...args),
}));
jest.mock('../stage-settings.service', () => ({
  stageFeatureOn: (...args: unknown[]) => stageFeatureOn(...args),
}));
jest.mock('../cv-unlock.service', () => ({
  unlockContact: (...args: unknown[]) => unlockContact(...args),
}));
jest.mock('../candidate-visibility', () => ({
  assertCandidateOpenTo: (...args: unknown[]) => assertCandidateOpenTo(...args),
}));
jest.mock('../notification.service', () => ({
  notificationService: { send: (...args: unknown[]) => send(...args) },
}));

import {
  identityHiddenFrom,
  maskIdentity,
  requestConnect,
  respondToConnect,
  setAnonymous,
  standInLabel,
} from '../anonymous-profile.service';

const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => {
  jest.clearAllMocks();
  findAccessibleCompany.mockResolvedValue({
    id: 'company-1',
    userId: 'owner-1',
    companyName: 'Acme',
    teamMembers: [{ userId: 'member-1' }],
  });
  for (const fn of [
    prisma.jobApplication.findMany,
    prisma.candidateConnectRequest.findMany,
    prisma.resourceLedger.findMany,
    prisma.savedCandidate.findMany,
    prisma.assistedHiringMatchedProfile.findMany,
  ]) {
    fn.mockResolvedValue([]);
  }
  prisma.user.findUnique.mockResolvedValue({ email: 'x@example.com', firstName: 'X' });
  prisma.companyProfile.findUnique.mockResolvedValue({ userId: 'owner-1' });
  prisma.candidateConnectRequest.count.mockResolvedValue(0);
  send.mockResolvedValue(undefined);
});

describe('standInLabel', () => {
  it('reads as role, years, industry and city', () => {
    expect(
      standInLabel({
        currentRole: 'Senior Data Analyst',
        experienceYears: 6,
        currentIndustry: 'Retail',
        city: 'Pune',
      })
    ).toBe('Senior Data Analyst · 6 years · Retail · Pune');
  });

  it('never names the current company', () => {
    const label = standInLabel({
      currentRole: 'Data Analyst @ Infosys',
      currentCompany: 'Infosys',
      experienceYears: 3,
    });
    expect(label).not.toMatch(/infosys/i);
    expect(label).toContain('3 years');
  });

  it('falls back to Fresher or Candidate', () => {
    expect(standInLabel({ experienceLevel: 'FRESHER', city: 'Delhi' })).toBe('Fresher · Delhi');
    expect(standInLabel({})).toBe('Candidate');
  });
});

describe('maskIdentity', () => {
  const row = {
    userId: 'cand-1',
    currentCompany: 'Infosys',
    currentRole: 'Data Analyst @ Infosys',
    headline: 'Data Analyst at Infosys',
    summary: 'Five years at Infosys building dashboards.',
    profileImage: 'https://cdn/photo.jpg',
    phone: '9999999999',
    alternateEmail: 'alt@example.com',
    linkedinProfile: 'https://linkedin.com/in/priya',
    resume: true,
    generatedResumeUrl: true,
    additionalResumes: [{ name: 'Priya_Sharma_CV.pdf' }],
    references: [{ name: 'Ref' }],
    experience: [
      {
        company: 'Infosys',
        role: 'Analyst',
        isCurrent: true,
        description: 'Dashboards for Infosys',
      },
      { company: 'TCS', role: 'Intern', endDate: '2020-01-01', description: 'Left TCS' },
    ],
    verifiedEmployments: [
      { companyName: 'Infosys', to: null },
      { companyName: 'TCS', to: 'Jan 2020' },
    ],
    user: { id: 'cand-1', firstName: 'Priya', lastName: 'Sharma', email: 'p@example.com' },
  };

  it('keeps back the name, photo, contact, links and CV', () => {
    const out = maskIdentity(row, 'Data Analyst · 5 years');
    expect(out.user).toMatchObject({
      firstName: 'Data Analyst · 5 years',
      lastName: '',
      email: null,
    });
    expect(out.profileImage).toBeNull();
    expect(out.phone).toBeNull();
    expect(out.alternateEmail).toBeNull();
    expect(out.linkedinProfile).toBeNull();
    expect(out.resume).toBeNull();
    expect(out.generatedResumeUrl).toBeNull();
    expect(out.additionalResumes).toEqual([]);
    expect(out.references).toEqual([]);
    expect((out as Record<string, unknown>).anonymous).toEqual({ label: 'Data Analyst · 5 years' });
  });

  it('hides the current company everywhere, and only the current one', () => {
    const out = maskIdentity(row, 'label');
    expect(out.currentCompany).toBeNull();
    expect(JSON.stringify(out)).not.toMatch(/infosys/i);
    expect(out.experience[0].company).toBe('Current employer (hidden)');
    expect(out.experience[1].company).toBe('TCS');
    expect(out.verifiedEmployments[0].companyName).toBe('Current employer (hidden)');
    expect(out.verifiedEmployments[1].companyName).toBe('TCS');
  });

  it('finds the current company from the current job when the field is empty', () => {
    const out = maskIdentity({ ...row, currentCompany: null }, 'label');
    expect(JSON.stringify(out)).not.toMatch(/infosys/i);
  });
});

describe('identityHiddenFrom', () => {
  const anonymousSince = new Date('2026-11-20T00:00:00Z');

  beforeEach(() => {
    prisma.candidateProfile.findMany.mockResolvedValue([
      { id: 'profile-1', userId: 'cand-1', anonymousSince },
    ]);
  });

  it('hides nobody who isn’t anonymous', async () => {
    prisma.candidateProfile.findMany.mockResolvedValue([]);
    expect((await identityHiddenFrom('owner-1', ['cand-2'])).size).toBe(0);
  });

  it('hides an anonymous candidate from a company with no prior right', async () => {
    expect([...(await identityHiddenFrom('owner-1', ['cand-1']))]).toEqual(['cand-1']);
  });

  it('opens to a company they applied to (applying is consent)', async () => {
    prisma.jobApplication.findMany.mockResolvedValue([{ candidate: { userId: 'cand-1' } }]);
    expect((await identityHiddenFrom('owner-1', ['cand-1'])).size).toBe(0);
  });

  it('opens to a company whose request they accepted', async () => {
    prisma.candidateConnectRequest.findMany.mockResolvedValue([{ candidateUserId: 'cand-1' }]);
    expect((await identityHiddenFrom('member-1', ['cand-1'])).size).toBe(0);
  });

  it('keeps an unlock made before they went anonymous, not one after', async () => {
    prisma.resourceLedger.findMany.mockResolvedValue([
      { refId: 'cand-1', createdAt: new Date(anonymousSince.getTime() - DAY) },
    ]);
    expect((await identityHiddenFrom('owner-1', ['cand-1'])).size).toBe(0);
    prisma.resourceLedger.findMany.mockResolvedValue([
      { refId: 'cand-1', createdAt: new Date(anonymousSince.getTime() + DAY) },
    ]);
    expect((await identityHiddenFrom('owner-1', ['cand-1'])).size).toBe(1);
  });

  it('opens to a company Hire Adda’s team delivered them to, whenever that was', async () => {
    prisma.assistedHiringMatchedProfile.findMany.mockResolvedValue([
      { candidateUserId: 'cand-1', deliveredAt: new Date(anonymousSince.getTime() + DAY) },
    ]);
    expect((await identityHiddenFrom('owner-1', ['cand-1'])).size).toBe(0);
  });

  it('fails closed when the check can’t be made', async () => {
    findAccessibleCompany.mockRejectedValue(new Error('db down'));
    expect((await identityHiddenFrom('owner-1', ['cand-1'])).size).toBe(1);
  });
});

describe('requests to connect', () => {
  beforeEach(() => {
    prisma.candidateProfile.findFirst.mockResolvedValue({ userId: 'cand-1' });
    prisma.candidateProfile.findMany.mockResolvedValue([
      { id: 'profile-1', userId: 'cand-1', anonymousSince: new Date('2026-11-20T00:00:00Z') },
    ]);
    assertCandidateOpenTo.mockResolvedValue(undefined);
  });

  it('respects a decline for 30 days', async () => {
    prisma.candidateConnectRequest.findUnique.mockResolvedValue({
      id: 'req-1',
      status: 'DECLINED',
      respondedAt: new Date(Date.now() - 5 * DAY),
      updatedAt: new Date(Date.now() - 5 * DAY),
    });
    await expect(requestConnect('owner-1', 'cand-1')).rejects.toMatchObject({
      statusCode: 409,
      code: 'DECLINED_RECENTLY',
    });
    expect(prisma.candidateConnectRequest.update).not.toHaveBeenCalled();
  });

  it('asks again after 30 days', async () => {
    prisma.candidateConnectRequest.findUnique.mockResolvedValue({
      id: 'req-1',
      status: 'DECLINED',
      respondedAt: new Date(Date.now() - 31 * DAY),
      updatedAt: new Date(Date.now() - 31 * DAY),
    });
    prisma.candidateConnectRequest.update.mockResolvedValue({ id: 'req-1', status: 'PENDING' });
    await expect(requestConnect('owner-1', 'cand-1')).resolves.toEqual({
      id: 'req-1',
      status: 'PENDING',
    });
  });

  it('keeps a company from flooding candidates', async () => {
    prisma.candidateConnectRequest.findUnique.mockResolvedValue(null);
    prisma.candidateConnectRequest.count.mockResolvedValueOnce(50).mockResolvedValueOnce(3);
    await expect(requestConnect('owner-1', 'cand-1')).rejects.toMatchObject({
      statusCode: 429,
      code: 'CONNECT_DAILY_LIMIT',
    });
    prisma.candidateConnectRequest.count.mockResolvedValueOnce(2).mockResolvedValueOnce(200);
    await expect(requestConnect('owner-1', 'cand-1')).rejects.toMatchObject({
      code: 'CONNECT_PENDING_LIMIT',
    });
    expect(prisma.candidateConnectRequest.create).not.toHaveBeenCalled();
  });

  it('unlocks for the company’s owner when the one who asked has left', async () => {
    prisma.candidateConnectRequest.findFirst.mockResolvedValue({
      id: 'req-1',
      requestedById: 'gone-1',
      companyId: 'company-1',
      status: 'PENDING',
      company: { companyName: 'Acme' },
    });
    prisma.candidateConnectRequest.updateMany.mockResolvedValue({ count: 1 });
    prisma.candidateConnectRequest.update.mockResolvedValue({});
    findAccessibleCompany.mockImplementation(async (userId: string) =>
      userId === 'gone-1'
        ? { id: 'company-2', userId: 'someone-else', companyName: 'Other', teamMembers: [] }
        : { id: 'company-1', userId: 'owner-1', companyName: 'Acme', teamMembers: [] }
    );
    unlockContact.mockResolvedValue({ cached: false });
    await respondToConnect('cand-1', 'req-1', true);
    expect(unlockContact).toHaveBeenCalledWith(
      expect.objectContaining({ employerUserId: 'owner-1', candidateId: 'cand-1' })
    );
  });

  it('refuses a candidate the company can already see', async () => {
    prisma.jobApplication.findMany.mockResolvedValue([{ candidate: { userId: 'cand-1' } }]);
    await expect(requestConnect('owner-1', 'cand-1')).rejects.toMatchObject({
      code: 'NOT_ANONYMOUS',
    });
  });

  it('unlocks once on accept, from the employer who asked', async () => {
    prisma.candidateConnectRequest.findFirst.mockResolvedValue({
      id: 'req-1',
      requestedById: 'member-1',
      companyId: 'company-1',
      status: 'PENDING',
      company: { companyName: 'Acme' },
    });
    prisma.candidateConnectRequest.updateMany.mockResolvedValue({ count: 1 });
    prisma.candidateConnectRequest.update.mockResolvedValue({});
    unlockContact.mockResolvedValue({ cached: false });
    await expect(respondToConnect('cand-1', 'req-1', true)).resolves.toEqual({
      status: 'ACCEPTED',
      unlocked: true,
    });
    expect(unlockContact).toHaveBeenCalledWith(
      expect.objectContaining({ employerUserId: 'member-1', candidateId: 'cand-1' })
    );
  });

  it('takes an answer once', async () => {
    prisma.candidateConnectRequest.findFirst.mockResolvedValue({
      id: 'req-1',
      requestedById: 'member-1',
      companyId: 'company-1',
      status: 'PENDING',
      company: { companyName: 'Acme' },
    });
    prisma.candidateConnectRequest.updateMany.mockResolvedValue({ count: 0 });
    await expect(respondToConnect('cand-1', 'req-1', true)).rejects.toMatchObject({
      code: 'ALREADY_ANSWERED',
    });
    expect(unlockContact).not.toHaveBeenCalled();
  });

  it('spends nothing on a decline', async () => {
    prisma.candidateConnectRequest.findFirst.mockResolvedValue({
      id: 'req-1',
      requestedById: 'member-1',
      companyId: 'company-1',
      status: 'PENDING',
      company: { companyName: 'Acme' },
    });
    prisma.candidateConnectRequest.updateMany.mockResolvedValue({ count: 1 });
    await expect(respondToConnect('cand-1', 'req-1', false)).resolves.toEqual({
      status: 'DECLINED',
      unlocked: false,
    });
    expect(unlockContact).not.toHaveBeenCalled();
  });
});

describe('the switch', () => {
  beforeEach(() => {
    prisma.candidateProfile.findUnique.mockResolvedValue({
      userId: 'cand-1',
      anonymousToEmployers: false,
      anonymousSince: null,
    });
    prisma.candidateConnectRequest.count.mockResolvedValue(0);
    stageFeatureOn.mockResolvedValue(true);
  });

  it('needs Candidate Premium to turn on', async () => {
    holdsStageFeature.mockResolvedValue(false);
    await expect(setAnonymous('cand-1', true)).rejects.toMatchObject({ statusCode: 403 });
    expect(prisma.candidateProfile.update).not.toHaveBeenCalled();
  });

  it('lets staff turn it on without the plan', async () => {
    holdsStageFeature.mockResolvedValue(false);
    await setAnonymous('cand-1', true, { staff: true });
    expect(prisma.candidateProfile.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ anonymousToEmployers: true }),
      })
    );
  });

  it('always turns off, plan or not', async () => {
    holdsStageFeature.mockResolvedValue(false);
    prisma.candidateProfile.findUnique.mockResolvedValue({
      userId: 'cand-1',
      anonymousToEmployers: true,
      anonymousSince: new Date(),
    });
    await setAnonymous('cand-1', false);
    expect(prisma.candidateProfile.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { anonymousToEmployers: false, anonymousSince: null },
      })
    );
  });
});
