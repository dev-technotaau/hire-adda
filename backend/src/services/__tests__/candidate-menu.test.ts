/**
 * What a candidate's menus show for their career stage (candidate-menu;
 * 30 Nov 2026), and the Interview Prep page (career-content): the menu has its
 * link exactly when the page is for them, and an experienced candidate is
 * never offered the fresher toolkit for it.
 */
const prisma = {
  candidateProfile: { findUnique: jest.fn() },
  candidateConnectRequest: { count: jest.fn() },
  careerContent: { findMany: jest.fn() },
};
const holdsStageFeature = jest.fn();
const stageFeatureOn = jest.fn();

jest.mock('../../config/prisma', () => ({ prisma }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../config/env', () => ({ env: { FRONTEND_URL: 'https://hireadda.in' } }));
jest.mock('../../config/stage-features', () => ({
  holdsStageFeature: (...args: unknown[]) => holdsStageFeature(...args),
}));
jest.mock('../stage-settings.service', () => ({
  stageFeatureOn: (...args: unknown[]) => stageFeatureOn(...args),
}));
jest.mock('../employer-context.service', () => ({
  findAccessibleCompany: jest.fn(),
  companyAccessWhere: jest.fn(),
}));
jest.mock('../entitlement.service', () => ({ resolveBillingUserId: jest.fn() }));
jest.mock('../cv-unlock.service', () => ({ unlockContact: jest.fn() }));
jest.mock('../candidate-visibility', () => ({ assertCandidateOpenTo: jest.fn() }));
jest.mock('../notification.service', () => ({ notificationService: {} }));

import { candidateMenu } from '../candidate-menu.service';
import { interviewPrep } from '../career-content.service';

const job = { title: 'Accountant', company: 'Acme', startDate: '2021-04' };
const internship = { title: 'Accounts Intern', company: 'Acme', startDate: '2026-01' };

const FRESHERS: Array<[string, object | null]> = [
  ['who hasn’t filled in a profile', null],
  ['who hasn’t chosen a stage or added a job', { experience: [] }],
  ['with only internships', { experience: [internship] }],
  ['who chose Fresher', { experienceLevel: 'FRESHER' }],
  // What they chose decides, whatever their jobs say
  ['who chose Fresher and has a job', { experienceLevel: 'FRESHER', experience: [job] }],
];
const EXPERIENCED: Array<[string, object]> = [
  ['who chose a level', { experienceLevel: 'MID' }],
  ['with a job, and no stage chosen', { experience: [job] }],
  ['with a year or more, and no stage chosen', { totalExperienceMonths: 12 }],
  ['back from a career break', { experienceLevel: 'SENIOR', hasCareerBreak: true }],
];

let off: string[];
let requests: number;

beforeEach(() => {
  jest.clearAllMocks();
  off = [];
  requests = 0;
  stageFeatureOn.mockImplementation(async (feature: string) => !off.includes(feature));
  holdsStageFeature.mockResolvedValue(false);
  prisma.candidateConnectRequest.count.mockImplementation(async () => requests);
  prisma.careerContent.findMany.mockResolvedValue([
    {
      id: 'q1',
      topic: 'hr-round',
      title: 'Why should we hire you?',
      extra: 'To see what you bring',
      body: 'Name two strengths',
    },
  ]);
});

describe.each(FRESHERS)('a candidate %s', (_who, profile) => {
  beforeEach(() => prisma.candidateProfile.findUnique.mockResolvedValue(profile));

  it('has Interview Prep in the menu, and not Requests to Connect', async () => {
    await expect(candidateMenu('cand-1')).resolves.toEqual({
      connectRequests: false,
      interviewPrep: true,
    });
  });

  it('is offered the toolkit on the page, and gets the questions with it', async () => {
    await expect(interviewPrep('cand-1')).resolves.toMatchObject({
      enabled: true,
      fresher: true,
      locked: true,
      hrRound: [],
    });
    expect(prisma.careerContent.findMany).not.toHaveBeenCalled();
    holdsStageFeature.mockResolvedValue(true);
    await expect(interviewPrep('cand-1')).resolves.toMatchObject({
      fresher: true,
      locked: false,
      hrRound: [{ id: 'q1', question: 'Why should we hire you?' }],
    });
  });

  it('has neither when Interview Prep is off for the site', async () => {
    off = ['interviewPrep'];
    await expect(candidateMenu('cand-1')).resolves.toMatchObject({ interviewPrep: false });
    await expect(interviewPrep('cand-1')).resolves.toMatchObject({
      enabled: false,
      locked: false,
      hrRound: [],
    });
  });
});

describe.each(EXPERIENCED)('a candidate %s', (_who, profile) => {
  beforeEach(() => prisma.candidateProfile.findUnique.mockResolvedValue(profile));

  it('has Requests to Connect in the menu, and not Interview Prep', async () => {
    await expect(candidateMenu('cand-1')).resolves.toEqual({
      connectRequests: true,
      interviewPrep: false,
    });
  });

  it.each([
    ['without', false],
    ['with', true],
  ])('gets no questions and no offer on the page (%s the toolkit)', async (_have, holds) => {
    holdsStageFeature.mockResolvedValue(holds);
    await expect(interviewPrep('cand-1')).resolves.toEqual({
      enabled: true,
      fresher: false,
      locked: false,
      family: null,
      families: [],
      hrRound: [],
      roleQuestions: [],
      intro: null,
    });
    expect(prisma.careerContent.findMany).not.toHaveBeenCalled();
    expect(holdsStageFeature).not.toHaveBeenCalled();
  });
});

describe('Requests to Connect', () => {
  it('stays for a fresher who has requests, or has it on', async () => {
    prisma.candidateProfile.findUnique.mockResolvedValue({ experienceLevel: 'FRESHER' });
    requests = 1;
    await expect(candidateMenu('cand-1')).resolves.toMatchObject({ connectRequests: true });
    requests = 0;
    prisma.candidateProfile.findUnique.mockResolvedValue({
      experienceLevel: 'FRESHER',
      anonymousToEmployers: true,
    });
    await expect(candidateMenu('cand-1')).resolves.toMatchObject({ connectRequests: true });
  });

  it('goes for an experienced candidate when the site doesn’t offer it, unless they use it', async () => {
    off = ['anonymousProfile'];
    prisma.candidateProfile.findUnique.mockResolvedValue({ experienceLevel: 'MID' });
    await expect(candidateMenu('cand-1')).resolves.toMatchObject({ connectRequests: false });
    prisma.candidateProfile.findUnique.mockResolvedValue({
      experienceLevel: 'MID',
      anonymousToEmployers: true,
    });
    await expect(candidateMenu('cand-1')).resolves.toMatchObject({ connectRequests: true });
  });
});
