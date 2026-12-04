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
const sendWhatsappTemplate = jest.fn();
/** The notices go out without being awaited (`void notify…`): let them finish */
const settle = () => new Promise((resolve) => setImmediate(resolve));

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
  notificationService: {
    send: (...args: unknown[]) => send(...args),
    sendWhatsappTemplate: (...args: unknown[]) => sendWhatsappTemplate(...args),
  },
}));

import {
  anonymousState,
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
  sendWhatsappTemplate.mockResolvedValue(true);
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

  describe('WhatsApp (28 Nov 2026)', () => {
    const pending = {
      id: 'req-1',
      requestedById: 'member-1',
      companyId: 'company-1',
      status: 'PENDING',
      company: { companyName: 'Acme' },
    };

    it('tells the candidate of a request, naming the company (#74)', async () => {
      prisma.candidateConnectRequest.findUnique.mockResolvedValue(null);
      prisma.candidateConnectRequest.create.mockResolvedValue({ id: 'req-1', status: 'PENDING' });
      await requestConnect('owner-1', 'cand-1');
      await settle();
      expect(sendWhatsappTemplate).toHaveBeenCalledTimes(1);
      const [userId, tmpl, opts] = sendWhatsappTemplate.mock.calls[0];
      expect(userId).toBe('cand-1');
      expect(tmpl.templateName).toBe('profile_access_request');
      expect(tmpl.components).toEqual([
        { type: 'body', parameters: [{ type: 'text', text: 'Acme' }] },
        {
          type: 'button',
          sub_type: 'url',
          index: '0',
          parameters: [{ type: 'text', text: 'candidate/connect-requests' }],
        },
      ]);
      expect(opts).toMatchObject({ category: 'connect_request' });
    });

    it('tells the employer of an accept, with the name they may now see (#75)', async () => {
      prisma.candidateConnectRequest.findFirst.mockResolvedValue(pending);
      prisma.candidateConnectRequest.updateMany.mockResolvedValue({ count: 1 });
      prisma.candidateConnectRequest.update.mockResolvedValue({});
      prisma.candidateProfile.findUnique.mockResolvedValue({
        user: { firstName: 'Priya', lastName: 'Verma' },
      });
      unlockContact.mockResolvedValue({ cached: false });
      await respondToConnect('cand-1', 'req-1', true);
      await settle();
      expect(sendWhatsappTemplate).toHaveBeenCalledTimes(1);
      const [userId, tmpl] = sendWhatsappTemplate.mock.calls[0];
      expect(userId).toBe('member-1');
      expect(tmpl.templateName).toBe('connect_request_accepted');
      expect(tmpl.components[0]).toEqual({
        type: 'body',
        parameters: [{ type: 'text', text: 'Priya Verma' }],
      });
      expect(tmpl.components[1].parameters).toEqual([
        { type: 'text', text: 'employer/candidates/cand-1' },
      ]);
    });

    it('sends nothing on WhatsApp for a decline', async () => {
      prisma.candidateConnectRequest.findFirst.mockResolvedValue(pending);
      prisma.candidateConnectRequest.updateMany.mockResolvedValue({ count: 1 });
      await respondToConnect('cand-1', 'req-1', false);
      await settle();
      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'member-1', title: 'Request to connect declined' })
      );
      expect(sendWhatsappTemplate).not.toHaveBeenCalled();
    });
  });
});

/** An experienced candidate's profile, off, as the switch reads it */
const candidate = (over: Record<string, unknown> = {}) => ({
  userId: 'cand-1',
  anonymousToEmployers: false,
  anonymousSince: null,
  experienceLevel: 'MID',
  experienceYears: 4,
  totalExperienceMonths: 48,
  experience: [{ company: 'Infosys', role: 'Analyst', isCurrent: true }],
  ...over,
});

/** Every way a profile reads as a fresher's (career-stage.ts) */
const FRESHERS: Array<[string, Record<string, unknown>]> = [
  ['who chose fresher', { experienceLevel: 'FRESHER' }],
  [
    'with no level chosen and only an internship',
    {
      experienceLevel: null,
      experienceYears: 0,
      totalExperienceMonths: 6,
      experience: [{ company: 'TCS', role: 'Software Intern', employmentType: 'INTERNSHIP' }],
    },
  ],
  [
    'whose profile is still empty',
    {
      experienceLevel: null,
      experienceYears: 0,
      totalExperienceMonths: null,
      experience: null,
    },
  ],
];

describe('the switch', () => {
  beforeEach(() => {
    prisma.candidateProfile.findUnique.mockResolvedValue(candidate());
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
    prisma.candidateProfile.findUnique.mockResolvedValue(
      candidate({ anonymousToEmployers: true, anonymousSince: new Date() })
    );
    await setAnonymous('cand-1', false);
    expect(prisma.candidateProfile.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { anonymousToEmployers: false, anonymousSince: null },
      })
    );
  });

  it('still needs the site to offer it, except for staff', async () => {
    holdsStageFeature.mockResolvedValue(true);
    stageFeatureOn.mockResolvedValue(false);
    await expect(setAnonymous('cand-1', true)).rejects.toMatchObject({ code: 'FEATURE_OFF' });
    expect(prisma.candidateProfile.update).not.toHaveBeenCalled();
    await setAnonymous('cand-1', true, { staff: true });
    expect(prisma.candidateProfile.update).toHaveBeenCalledTimes(1);
  });

  it('says so when there is no profile to change', async () => {
    prisma.candidateProfile.findUnique.mockResolvedValue(null);
    await expect(setAnonymous('cand-1', true)).rejects.toMatchObject({ statusCode: 404 });
  });

  // STAGE-FEATURES EP4 is for experienced candidates; until 30 Nov 2026 only
  // the plan and the site's switch were checked
  describe('for experienced candidates only', () => {
    beforeEach(() => {
      holdsStageFeature.mockResolvedValue(true);
    });

    it.each(FRESHERS)('refuses a candidate %s, plan or not', async (_who, profile) => {
      prisma.candidateProfile.findUnique.mockResolvedValue(candidate(profile));
      await expect(setAnonymous('cand-1', true)).rejects.toMatchObject({
        statusCode: 409,
        code: 'EXPERIENCED_ONLY',
      });
      expect(prisma.candidateProfile.update).not.toHaveBeenCalled();
    });

    it.each(FRESHERS)('refuses staff turning it on for one %s', async (_who, profile) => {
      prisma.candidateProfile.findUnique.mockResolvedValue(candidate(profile));
      await expect(setAnonymous('cand-1', true, { staff: true })).rejects.toMatchObject({
        statusCode: 409,
        code: 'EXPERIENCED_ONLY',
        message: expect.stringContaining('this candidate is a fresher'),
      });
      expect(prisma.candidateProfile.update).not.toHaveBeenCalled();
    });

    it('never tells a fresher to buy the plan for it', async () => {
      holdsStageFeature.mockResolvedValue(false);
      prisma.candidateProfile.findUnique.mockResolvedValue(
        candidate({ experienceLevel: 'FRESHER' })
      );
      await expect(setAnonymous('cand-1', true)).rejects.toMatchObject({
        code: 'EXPERIENCED_ONLY',
      });
    });

    it.each([
      ['a chosen level', { experienceLevel: 'ENTRY', experience: [] }],
      ['a job, with no level chosen', { experienceLevel: null }],
    ])('turns on for one with %s', async (_what, profile) => {
      prisma.candidateProfile.findUnique.mockResolvedValue(candidate(profile));
      await setAnonymous('cand-1', true);
      expect(prisma.candidateProfile.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ anonymousToEmployers: true }),
        })
      );
    });

    it('lets one who became a fresher with it on turn it off', async () => {
      prisma.candidateProfile.findUnique.mockResolvedValue(
        candidate({ experienceLevel: 'FRESHER', anonymousToEmployers: true })
      );
      await setAnonymous('cand-1', false);
      expect(prisma.candidateProfile.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { anonymousToEmployers: false, anonymousSince: null },
        })
      );
    });

    it('leaves it on for them when asked to turn on what is on', async () => {
      prisma.candidateProfile.findUnique.mockResolvedValue(
        candidate({ experienceLevel: 'FRESHER', anonymousToEmployers: true })
      );
      await expect(setAnonymous('cand-1', true)).resolves.toMatchObject({ on: true });
      expect(prisma.candidateProfile.update).not.toHaveBeenCalled();
    });
  });
});

describe('what the candidate is shown', () => {
  /** How many requests wait for an answer, and whether their page lists any */
  const requests = (pending: number, listed: number) =>
    prisma.candidateConnectRequest.count.mockImplementation(
      async ({ where }: { where: { status: unknown } }) =>
        where.status === 'PENDING' ? pending : listed
    );

  beforeEach(() => {
    holdsStageFeature.mockResolvedValue(true);
    stageFeatureOn.mockResolvedValue(true);
    requests(0, 0);
  });

  it('shows an experienced candidate the switch and the requests page, plan or not', async () => {
    holdsStageFeature.mockResolvedValue(false);
    prisma.candidateProfile.findUnique.mockResolvedValue(candidate());
    await expect(anonymousState('cand-1')).resolves.toMatchObject({
      experienced: true,
      entitled: false,
      showSwitch: true,
      showRequests: true,
    });
  });

  it.each(FRESHERS)('shows neither to one %s, even on the plan', async (_who, profile) => {
    prisma.candidateProfile.findUnique.mockResolvedValue(candidate(profile));
    await expect(anonymousState('cand-1')).resolves.toMatchObject({
      experienced: false,
      entitled: true,
      showSwitch: false,
      showRequests: false,
    });
  });

  it('keeps both for a fresher who has it on', async () => {
    prisma.candidateProfile.findUnique.mockResolvedValue(
      candidate({ experienceLevel: 'FRESHER', anonymousToEmployers: true })
    );
    await expect(anonymousState('cand-1')).resolves.toMatchObject({
      on: true,
      showSwitch: true,
      showRequests: true,
    });
  });

  it.each([
    ['one waiting for an answer', 1],
    ['only answered ones', 0],
  ])('keeps the requests page for a fresher with requests (%s)', async (_what, pending) => {
    requests(pending, 1);
    prisma.candidateProfile.findUnique.mockResolvedValue(candidate({ experienceLevel: 'FRESHER' }));
    await expect(anonymousState('cand-1')).resolves.toMatchObject({
      showSwitch: false,
      showRequests: true,
      pendingRequests: pending,
    });
    // The page lists every request but the withdrawn ones, and so does this
    expect(prisma.candidateConnectRequest.count).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { candidateUserId: 'cand-1', status: { not: 'WITHDRAWN' } },
      })
    );
  });

  it('shows neither while the site has it off, unless it’s on', async () => {
    stageFeatureOn.mockResolvedValue(false);
    prisma.candidateProfile.findUnique.mockResolvedValue(candidate());
    await expect(anonymousState('cand-1')).resolves.toMatchObject({
      experienced: true,
      showSwitch: false,
      showRequests: false,
    });
    prisma.candidateProfile.findUnique.mockResolvedValue(candidate({ anonymousToEmployers: true }));
    await expect(anonymousState('cand-1')).resolves.toMatchObject({
      showSwitch: true,
      showRequests: true,
    });
  });

  it('answers for a new account with no profile yet: off, and not for them', async () => {
    prisma.candidateProfile.findUnique.mockResolvedValue(null);
    await expect(anonymousState('cand-1')).resolves.toMatchObject({
      on: false,
      since: null,
      experienced: false,
      showSwitch: false,
      showRequests: false,
      pendingRequests: 0,
    });
  });
});
