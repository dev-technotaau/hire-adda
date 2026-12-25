/**
 * Which candidates an employer may be shown from the CV database
 * (services/candidate-visibility.ts, 9 Nov 2026), and the search index's
 * matching of "Hide from these companies" (utils/blocked-companies.ts),
 * which must leave out exactly the candidates blocksCompany does.
 */
const prisma = {
  candidateProfile: { findMany: jest.fn() },
  jobApplication: { findMany: jest.fn() },
};
const findAccessibleCompany = jest.fn();
const getContactVisibilitySet = jest.fn();

jest.mock('../../config/prisma', () => ({ prisma }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../employer-context.service', () => ({
  findAccessibleCompany: (...args: unknown[]) => findAccessibleCompany(...args),
  companyAccessWhere: (userId: string) => ({ userId }),
}));
jest.mock('../cv-unlock.service', () => ({
  getContactVisibilitySet: (...args: unknown[]) => getContactVisibilitySet(...args),
}));

import {
  assertCandidateOpenTo,
  candidatesOpenTo,
  isDiscoverable,
  toCandidateCard,
  withApplicantContactPaywall,
  withContactPaywall,
  withoutHiddenCandidates,
} from '../candidate-visibility';
import {
  blockedCompanyKeys,
  blocksCompany,
  blocksCompanyQuery,
} from '../../utils/blocked-companies';

interface Clause {
  bool: {
    should: Array<{
      terms?: { blockedCompanyKeys: string[] };
      wildcard?: { blockedCompanyKeys: { value: string } };
    }>;
  };
}

/** The clause as OpenSearch evaluates it on a document holding these keys. */
function clauseMatches(clause: Record<string, unknown> | null, keys: string[]): boolean {
  if (!clause) return false;
  return (clause as unknown as Clause).bool.should.some((q) => {
    if (q.terms) return q.terms.blockedCompanyKeys.some((t) => keys.includes(t));
    const inner = String(q.wildcard?.blockedCompanyKeys.value).replace(/^\*|\*$/g, '');
    return keys.some((k) => k.includes(inner));
  });
}

const state = (
  userId: string,
  opts: {
    blocked?: string[];
    active?: boolean;
    suspended?: boolean;
    /** They asked for the account to be deleted (account-deletion/) */
    leaving?: boolean;
    visibility?: 'EMPLOYERS' | 'PRIVATE';
    searchable?: boolean;
  } = {}
) => ({
  id: `profile-${userId}`,
  userId,
  blockedCompanies: opts.blocked ?? [],
  profileVisibility: opts.visibility ?? 'EMPLOYERS',
  resumeSearchable: opts.searchable ?? true,
  user: {
    isActive: opts.active ?? true,
    isSuspended: opts.suspended ?? false,
    deletionRequestedAt: opts.leaving ? new Date('2026-12-23') : null,
  },
});

beforeEach(() => {
  jest.clearAllMocks();
  findAccessibleCompany.mockResolvedValue({ companyName: 'Acme Corp Pvt Ltd' });
  prisma.jobApplication.findMany.mockResolvedValue([]);
});

describe('the search index matches "Hide from these companies" like blocksCompany', () => {
  const cases: Array<[string[], string, boolean]> = [
    [['Acme'], 'Acme Corp Pvt Ltd', true],
    [['Acme Corporation India'], 'Acme', true],
    [['tata consultancy'], 'Tata Consultancy Services Limited', true],
    [['AB'], 'AB Industries', false],
    [['hp'], 'HP Inc', false],
    [['hpinc'], 'HP', true],
    [['Infosys'], 'Wipro', false],
    [[], 'Acme', false],
  ];
  it.each(cases)('%j keeps away from %s: %s', (list, company, expected) => {
    expect(blocksCompany(list, company)).toBe(expected);
    expect(clauseMatches(blocksCompanyQuery(company), blockedCompanyKeys(list))).toBe(expected);
  });

  it('keeps the keys that can block, once each', () => {
    expect(
      blockedCompanyKeys(['Acme Corp.', 'acme-corp', 'AB', null as unknown as string])
    ).toEqual(['acmecorp']);
  });

  it('has no clause for a name without letters or digits', () => {
    expect(blocksCompanyQuery('...')).toBeNull();
    expect(blocksCompanyQuery(null)).toBeNull();
  });
});

describe('finding new people', () => {
  it('leaves out closed, suspended and leaving accounts and anyone hiding from the company', async () => {
    prisma.candidateProfile.findMany.mockResolvedValue([
      state('ok'),
      state('closed', { active: false }),
      state('suspended', { suspended: true }),
      state('leaving', { leaving: true }),
      state('hiding', { blocked: ['Acme'] }),
    ]);
    const rows = ['ok', 'closed', 'suspended', 'leaving', 'hiding', 'gone'].map((userId) => ({
      userId,
    }));
    const shown = await withoutHiddenCandidates('employer', rows, (r) => r.userId);
    expect(shown).toEqual([{ userId: 'ok' }]);
    // Applicants aren't asked about: the company has them through their applications
    expect(prisma.jobApplication.findMany).not.toHaveBeenCalled();
  });

  it('leaves out private profiles and those with the resume search off (Settings → Privacy)', async () => {
    prisma.candidateProfile.findMany.mockResolvedValue([
      state('ok'),
      state('private', { visibility: 'PRIVATE' }),
      state('unsearchable', { searchable: false }),
    ]);
    const rows = ['ok', 'private', 'unsearchable'].map((userId) => ({ userId }));
    const shown = await withoutHiddenCandidates('employer', rows, (r) => r.userId);
    expect(shown).toEqual([{ userId: 'ok' }]);
  });

  it('knows who employers may find', () => {
    expect(isDiscoverable({})).toBe(true);
    expect(isDiscoverable({ profileVisibility: 'EMPLOYERS', resumeSearchable: true })).toBe(true);
    expect(isDiscoverable({ profileVisibility: 'PRIVATE', resumeSearchable: true })).toBe(false);
    expect(isDiscoverable({ profileVisibility: 'EMPLOYERS', resumeSearchable: false })).toBe(false);
  });
});

describe('opening a candidate by id', () => {
  it('refuses one hiding from the company unless they applied to one of its jobs', async () => {
    prisma.candidateProfile.findMany.mockResolvedValue([
      state('hiding', { blocked: ['Acme'] }),
      state('applied', { blocked: ['Acme'] }),
      state('ok'),
    ]);
    prisma.jobApplication.findMany.mockResolvedValue([{ candidateId: 'profile-applied' }]);

    const open = await candidatesOpenTo('employer', ['hiding', 'profile-applied', 'ok', 'unknown']);
    expect([...open].sort()).toEqual(['ok', 'profile-applied', 'unknown']);

    // Only the candidate's own applications count, not a shortlist the employer made
    const where = prisma.jobApplication.findMany.mock.calls[0][0].where;
    expect(where.OR).toEqual([
      { source: null },
      { source: { notIn: ['EMPLOYER_SHORTLISTED', 'EMPLOYER_SELECTED'] } },
    ]);
  });

  it('says "Candidate not found" for one it may not open', async () => {
    prisma.candidateProfile.findMany.mockResolvedValue([state('closed', { active: false })]);
    await expect(assertCandidateOpenTo('employer', 'closed')).rejects.toThrow(
      'Candidate not found'
    );
  });

  it('opens a private profile only to a company it applied to; the resume search alone closes nothing', async () => {
    prisma.candidateProfile.findMany.mockResolvedValue([
      state('private', { visibility: 'PRIVATE' }),
      state('private-applied', { visibility: 'PRIVATE' }),
      state('unsearchable', { searchable: false }),
    ]);
    prisma.jobApplication.findMany.mockResolvedValue([{ candidateId: 'profile-private-applied' }]);

    const open = await candidatesOpenTo('employer', ['private', 'private-applied', 'unsearchable']);
    expect([...open].sort()).toEqual(['private-applied', 'unsearchable']);
  });
});

describe('a card', () => {
  it('carries what the cards show and nothing private', () => {
    const card = toCandidateCard({
      id: 'p1',
      userId: 'u1',
      headline: 'Analyst',
      skills: ['SQL'],
      dob: '1990-01-01',
      passportNumber: 'P123',
      blockedCompanies: ['Acme'],
      addressLine1: '1 Main St',
      category: 'GENERAL',
      parsedResumeData: { raw: true },
      alternateEmail: 'alt@example.com',
      hasResume: true,
      user: { id: 'u1', firstName: 'A', email: 'a@example.com', isSuspended: false },
    });
    expect(card).toEqual({
      id: 'p1',
      userId: 'u1',
      headline: 'Analyst',
      skills: ['SQL'],
      resume: true,
      user: { id: 'u1', firstName: 'A', email: 'a@example.com' },
    });
  });
});

describe('the contact paywall on cards', () => {
  const row = () => ({
    userId: 'u1',
    phone: '+910000000000',
    user: { id: 'u1', email: 'a@example.com', mobileNumber: '1', whatsappNumber: '2' },
  });

  it('keeps contacts the company may see', async () => {
    getContactVisibilitySet.mockResolvedValue({ all: false, visible: new Set(['u1']) });
    const [card] = await withContactPaywall('employer', [row()]);
    expect(card).toMatchObject({ phone: '+910000000000', contactUnlocked: true });
  });

  it('holds them back otherwise, and when the check fails', async () => {
    getContactVisibilitySet.mockResolvedValueOnce({ all: false, visible: new Set() });
    getContactVisibilitySet.mockRejectedValueOnce(new Error('down'));
    for (let i = 0; i < 2; i++) {
      const [card] = await withContactPaywall('employer', [row()]);
      expect(card).toMatchObject({
        phone: null,
        contactUnlocked: false,
        user: { email: null, mobileNumber: null, whatsappNumber: null },
      });
    }
  });
});

describe('the contact paywall on applications (22 Nov 2026)', () => {
  const application = (id: string, userId: string, status: string) => ({
    id,
    status,
    matchScore: 72,
    candidate: {
      userId,
      phone: `phone-${userId}`,
      headline: 'Analyst',
      user: { id: userId, firstName: 'A', email: `${userId}@example.com` },
    },
  });

  it('locks an applicant the company may no longer contact, and keeps the rest of the application', async () => {
    // u1 applied to a job still open; u2's job has closed and nobody unlocked them
    getContactVisibilitySet.mockResolvedValueOnce({ all: false, visible: new Set(['u1']) });
    const [open, closed] = await withApplicantContactPaywall('employer', [
      application('a1', 'u1', 'APPLIED'),
      application('a2', 'u2', 'SHORTLISTED'),
    ]);
    expect(getContactVisibilitySet).toHaveBeenLastCalledWith('employer', ['u1', 'u2']);
    expect(open).toMatchObject({
      id: 'a1',
      candidate: { phone: 'phone-u1', contactUnlocked: true, user: { email: 'u1@example.com' } },
    });
    expect(closed).toMatchObject({
      id: 'a2',
      status: 'SHORTLISTED',
      matchScore: 72,
      candidate: {
        headline: 'Analyst',
        phone: null,
        contactUnlocked: false,
        user: { firstName: 'A', email: null },
      },
    });
  });

  it('asks nothing for an empty page', async () => {
    getContactVisibilitySet.mockClear();
    expect(await withApplicantContactPaywall('employer', [])).toEqual([]);
    expect(getContactVisibilitySet).not.toHaveBeenCalled();
  });
});

describe('what an employer never gets of an applicant (28 Nov 2026)', () => {
  const full = {
    userId: 'u1',
    headline: 'Analyst',
    phone: 'phone-u1',
    passportNumber: 'P123',
    passportExpiryDate: '2030-01-01',
    addressLine1: '1 Main St',
    pincode: '411001',
    latitude: 18.5,
    longitude: 73.8,
    blockedCompanies: ['Acme'],
    parsedResumeData: { raw: true },
    dob: '1995-01-01',
    maritalStatus: 'SINGLE',
    category: 'GENERAL',
    preferredBenefits: ['maternity_leave', 'fertility_support'],
    experience: [{ company: 'X', annualCtc: 900000 }],
    additionalResumes: [{ name: 'cv.pdf', url: 'https://r2.example/cv.pdf' }],
    references: [{ name: 'R', email: 'r@example.com', phone: '9' }],
    user: { id: 'u1', firstName: 'A', email: 'u1@example.com' },
  };

  it('holds back the private fields, unlocked or not, and keeps the rest', async () => {
    for (const visible of [new Set(['u1']), new Set<string>()]) {
      getContactVisibilitySet.mockResolvedValueOnce({ all: false, visible });
      const [app] = await withApplicantContactPaywall('employer', [
        { id: 'a1', candidate: { ...full } },
      ]);
      expect(app.candidate).toMatchObject({
        headline: 'Analyst',
        passportNumber: null,
        passportExpiryDate: null,
        addressLine1: null,
        pincode: null,
        latitude: null,
        longitude: null,
        blockedCompanies: [],
        parsedResumeData: null,
        dob: null,
        maritalStatus: null,
        category: null,
        preferredBenefits: [],
        experience: [{ company: 'X' }],
        additionalResumes: [{ name: 'cv.pdf' }],
      });
    }
  });

  it("locks a referee's contact with the candidate's own", async () => {
    getContactVisibilitySet.mockResolvedValueOnce({ all: false, visible: new Set() });
    const [locked] = await withApplicantContactPaywall('employer', [
      { id: 'a1', candidate: { ...full } },
    ]);
    expect(locked.candidate.references).toEqual([{ name: 'R' }]);
    getContactVisibilitySet.mockResolvedValueOnce({ all: false, visible: new Set(['u1']) });
    const [open] = await withApplicantContactPaywall('employer', [
      { id: 'a1', candidate: { ...full } },
    ]);
    expect(open.candidate.references).toEqual(full.references);
  });
});
