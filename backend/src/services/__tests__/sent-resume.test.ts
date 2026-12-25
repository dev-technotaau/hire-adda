/**
 * Which of a candidate's resumes an employer opens (services/sent-resume.ts,
 * 22 Dec 2026): the one they sent with their application. Every employer page
 * opened the profile's before, so a resume changed after applying replaced
 * the one the employer was sent.
 */
const prisma = {
  jobApplication: { findMany: jest.fn(), findFirst: jest.fn() },
  candidateProfile: { findUnique: jest.fn() },
};
const mayOpenCurrentCv = jest.fn();

jest.mock('../../config/prisma', () => ({ prisma }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
/** Whether the person asking may see who applied ("See applicants") */
let seesApplicants = true;
jest.mock('../employer-context.service', () => ({
  companyAccessWhere: (userId: string) => ({ team: userId }),
  getEmployerContext: async () => ({ companyId: 'co-1' }),
  hasTeamPermission: (_ctx: unknown, permission: string) =>
    permission === 'applications.view' && seesApplicants,
}));
jest.mock('../cv-unlock.service', () => ({
  mayOpenCurrentCv: (...args: unknown[]) => mayOpenCurrentCv(...args),
}));

import {
  insteadOfMissing,
  resumeChoices,
  resumeForEmployer,
  resumesSentTo,
  withResumeSentAt,
} from '../sent-resume';

const EMPLOYER = 'emp-1';
const CANDIDATE = 'cand-1';
const NOW = 'https://files.example/current.pdf';
const NEWEST = 'https://files.example/sent-december.pdf';
const OLDER = 'https://files.example/sent-june.pdf';

const application = (id: string, url: string | null, at: string, title: string) => ({
  id,
  appliedAt: new Date(at),
  resumeSnapshot: url,
  job: { title },
  candidate: { userId: CANDIDATE },
});
const applied = () =>
  prisma.jobApplication.findMany.mockResolvedValue([
    application('app-2', NEWEST, '2026-12-12T00:00:00Z', 'Plant Head'),
    application('app-1', OLDER, '2026-06-01T00:00:00Z', 'Supervisor'),
  ]);
const profileHas = (resume: string | null) =>
  prisma.candidateProfile.findUnique.mockResolvedValue({ resume });
const open = (over: { applicationId?: string; version?: 'current' } = {}) =>
  resumeForEmployer({ employerUserId: EMPLOYER, candidateUserId: CANDIDATE, ...over });

beforeEach(() => {
  jest.clearAllMocks();
  prisma.jobApplication.findMany.mockResolvedValue([]);
  prisma.jobApplication.findFirst.mockResolvedValue(null);
  profileHas(NOW);
  mayOpenCurrentCv.mockResolvedValue(false);
  seesApplicants = true;
});

describe('resumeForEmployer', () => {
  it('gives the resume sent with the application, whatever their profile has now', async () => {
    applied();
    expect(await open({ applicationId: 'app-1' })).toEqual({
      url: OLDER,
      applicationId: 'app-1',
      isCurrent: false,
    });
  });

  it('gives the newest one they sent the company when no application is named', async () => {
    applied();
    expect(await open()).toEqual({ url: NEWEST, applicationId: 'app-2', isCurrent: false });
  });

  it('still gives it once they have taken their resume off the profile', async () => {
    applied();
    profileHas(null);
    expect((await open()).url).toBe(NEWEST);
  });

  it('gives the profile’s to an employer they never applied to', async () => {
    expect(await open()).toEqual({ url: NOW, applicationId: null, isCurrent: true });
    expect(mayOpenCurrentCv).not.toHaveBeenCalled();
  });

  it('gives the current one, asked for by name, to a company that has them from the CV database', async () => {
    applied();
    mayOpenCurrentCv.mockResolvedValue(true);
    expect(await open({ version: 'current' })).toMatchObject({ url: NOW, isCurrent: true });
    expect(mayOpenCurrentCv).toHaveBeenCalledWith(EMPLOYER, CANDIDATE);
  });

  it('keeps the current one from a company that only has their application', async () => {
    applied();
    await expect(open({ version: 'current' })).rejects.toMatchObject({
      statusCode: 403,
      code: 'CURRENT_RESUME_NOT_SHARED',
    });
  });

  it('counts the one they sent as the current one while they have not changed it', async () => {
    applied();
    profileHas(NEWEST);
    expect((await open({ version: 'current' })).url).toBe(NEWEST);
    expect(mayOpenCurrentCv).not.toHaveBeenCalled();
  });

  it('gives the profile’s for an application that came without one', async () => {
    // Added by the company from the CV database, or applied before they had one
    prisma.jobApplication.findFirst.mockResolvedValue({ id: 'app-9' });
    expect(await open({ applicationId: 'app-9' })).toEqual({
      url: NOW,
      applicationId: 'app-9',
      isCurrent: true,
    });
  });

  it('refuses an application that isn’t this candidate’s to this company', async () => {
    applied();
    await expect(open({ applicationId: 'someone-elses' })).rejects.toMatchObject({
      statusCode: 404,
      code: 'APPLICATION_NOT_FOUND',
    });
    expect(prisma.jobApplication.findFirst.mock.calls[0][0].where).toEqual({
      id: 'someone-elses',
      candidate: { userId: CANDIDATE },
      job: { company: { team: EMPLOYER } },
    });
  });

  it('says there is none when there is none', async () => {
    profileHas(null);
    await expect(open()).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('resumesSentTo', () => {
  it('reads only the candidates’ own applications to this company that carried a resume', async () => {
    applied();
    const sent = await resumesSentTo(EMPLOYER, [CANDIDATE]);
    expect(sent.get(CANDIDATE)!.map((s) => s.applicationId)).toEqual(['app-2', 'app-1']);
    const { where } = prisma.jobApplication.findMany.mock.calls[0][0];
    expect(where).toMatchObject({
      candidate: { userId: { in: [CANDIDATE] } },
      job: { company: { team: EMPLOYER } },
      resumeSnapshot: { not: null },
    });
    // Not the ones the company made (shortlisting from the CV database)
    expect(JSON.stringify(where.OR)).toContain('EMPLOYER_SHORTLISTED');
  });

  it('asks nothing for nobody', async () => {
    expect((await resumesSentTo(EMPLOYER, [])).size).toBe(0);
    expect(prisma.jobApplication.findMany).not.toHaveBeenCalled();
  });
});

describe('resumeChoices', () => {
  it('lists what they sent, never a file’s address', async () => {
    applied();
    const { choices, sentAny } = await resumeChoices(EMPLOYER, { userId: CANDIDATE, resume: NOW });
    expect(sentAny).toBe(true);
    expect(choices.sentResumes).toEqual([
      { applicationId: 'app-2', jobTitle: 'Plant Head', sentAt: new Date('2026-12-12T00:00:00Z') },
      { applicationId: 'app-1', jobTitle: 'Supervisor', sentAt: new Date('2026-06-01T00:00:00Z') },
    ]);
    expect(JSON.stringify(choices)).not.toContain('files.example');
  });

  it('says how their profile’s resume stands beside it', async () => {
    applied();
    const now = async (resume: string | null) =>
      (await resumeChoices(EMPLOYER, { userId: CANDIDATE, resume })).choices.currentResume;
    expect(await now(NEWEST)).toBe('SAME');
    expect(await now(NOW)).toBe('NOT_SHARED');
    mayOpenCurrentCv.mockResolvedValue(true);
    expect(await now(NOW)).toBe('OPEN');
    expect(await now(null)).toBeNull();
  });

  it('offers nothing extra for someone who never applied', async () => {
    expect(await resumeChoices(EMPLOYER, { userId: CANDIDATE, resume: NOW })).toEqual({
      choices: { sentResumes: [], currentResume: null },
      sentAny: false,
    });
  });

  it('doesn’t say who applied to what to a teammate without "See applicants"', async () => {
    applied();
    seesApplicants = false;
    expect(await resumeChoices(EMPLOYER, { userId: CANDIDATE, resume: null })).toEqual({
      choices: { sentResumes: [], currentResume: null },
      // There is one to open all the same, and the server picks the right one
      sentAny: true,
    });
    const [card] = await withResumeSentAt(EMPLOYER, [{ userId: CANDIDATE, resume: null }]);
    expect(card).toEqual({ userId: CANDIDATE, resume: true });
  });
});

describe('when the resume they sent is no longer stored', () => {
  it('gives their profile’s to a company that may open it', async () => {
    applied();
    mayOpenCurrentCv.mockResolvedValue(true);
    expect(await insteadOfMissing(EMPLOYER, CANDIDATE, NEWEST)).toMatchObject({
      url: NOW,
      isCurrent: true,
    });
  });

  it('gives nothing to one that may not, or when it is the same file', async () => {
    applied();
    expect(await insteadOfMissing(EMPLOYER, CANDIDATE, NEWEST)).toBeNull();
    mayOpenCurrentCv.mockResolvedValue(true);
    profileHas(NEWEST);
    expect(await insteadOfMissing(EMPLOYER, CANDIDATE, NEWEST)).toBeNull();
    profileHas(null);
    expect(await insteadOfMissing(EMPLOYER, CANDIDATE, NEWEST)).toBeNull();
  });
});

describe('withResumeSentAt', () => {
  it('marks the cards whose button opens a resume that was sent', async () => {
    applied();
    const cards = await withResumeSentAt(EMPLOYER, [
      { userId: CANDIDATE, resume: null },
      { userId: 'cand-2', resume: true },
    ]);
    expect(cards).toEqual([
      { userId: CANDIDATE, resume: true, resumeSentAt: new Date('2026-12-12T00:00:00Z') },
      { userId: 'cand-2', resume: true },
    ]);
  });

  it('leaves the cards as they were when it can’t be read', async () => {
    prisma.jobApplication.findMany.mockRejectedValue(new Error('down'));
    const cards = [{ userId: CANDIDATE, resume: true }];
    expect(await withResumeSentAt(EMPLOYER, cards)).toBe(cards);
  });
});
