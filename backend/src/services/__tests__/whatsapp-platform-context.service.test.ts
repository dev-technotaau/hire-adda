/**
 * The inbox's Platform 360 panel: a candidate's profile, applications and
 * saved jobs; an employer's company, its jobs on Hire Adda and the plan (the
 * owner's, for a member of their team).
 */
const mockPrisma = {
  waContact: { findUnique: jest.fn() },
  user: { findUnique: jest.fn() },
  jobApplication: { findMany: jest.fn(), count: jest.fn() },
  savedJob: { findMany: jest.fn() },
  subscription: { findFirst: jest.fn() },
  employerTeamMember: { findFirst: jest.fn() },
  jobPost: { groupBy: jest.fn(), findMany: jest.fn() },
};
jest.mock('../../config/prisma', () => ({ prisma: mockPrisma }));

import { getPlatformContext } from '../whatsapp-platform-context.service';

const at = new Date('2026-11-10T10:00:00Z');

beforeEach(() => {
  for (const model of Object.values(mockPrisma)) {
    for (const fn of Object.values(model)) (fn as jest.Mock).mockReset();
  }
  mockPrisma.waContact.findUnique.mockResolvedValue({ userId: 'u-1' });
  mockPrisma.subscription.findFirst.mockResolvedValue(null);
  mockPrisma.employerTeamMember.findFirst.mockResolvedValue(null);
});

describe('getPlatformContext', () => {
  it('has nothing to show for a contact with no account', async () => {
    mockPrisma.waContact.findUnique.mockResolvedValue({ userId: null });
    expect(await getPlatformContext('c-1')).toEqual({ user: null });
  });

  it("shows a candidate's profile, applications and saved jobs", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      id: 'u-1',
      email: 'asha@example.com',
      firstName: 'Asha',
      lastName: 'Rao',
      role: 'CANDIDATE',
      candidateProfile: {
        id: 'cp-1',
        profileCompleteness: 72,
        headline: 'Delivery partner',
        currentRole: 'Rider',
        currentCompany: 'Zippy',
        experienceYears: 2,
        currentLocation: null,
        city: 'Pune',
        state: 'Maharashtra',
        skills: [
          'Two-wheeler',
          'Navigation',
          'Hindi',
          'Marathi',
          'Customer service',
          'Cash',
          'UPI',
          'Smartphone',
          'Extra',
        ],
        resume: 'resumes/u-1.pdf',
        openToWork: 'ACTIVELY_LOOKING',
      },
      companyProfile: null,
    });
    mockPrisma.jobApplication.findMany.mockResolvedValue([
      { id: 'a-1', status: 'APPLIED', appliedAt: at, job: { title: 'Rider' } },
    ]);
    mockPrisma.jobApplication.count.mockResolvedValue(7);
    mockPrisma.savedJob.findMany.mockResolvedValue([
      {
        createdAt: at,
        job: { id: 'j-9', title: 'Courier', status: 'OPEN', company: { companyName: 'Fast Co' } },
      },
    ]);

    const ctx = await getPlatformContext('c-1');

    expect(ctx.candidate).toEqual({
      headline: 'Delivery partner',
      currentRole: 'Rider',
      currentCompany: 'Zippy',
      experienceYears: 2,
      location: 'Pune, Maharashtra',
      skills: [
        'Two-wheeler',
        'Navigation',
        'Hindi',
        'Marathi',
        'Customer service',
        'Cash',
        'UPI',
        'Smartphone',
      ],
      hasResume: true,
      openToWork: 'ACTIVELY_LOOKING',
      applicationsTotal: 7,
    });
    expect(ctx.savedJobs).toEqual([
      { jobId: 'j-9', title: 'Courier', company: 'Fast Co', status: 'OPEN', savedAt: at },
    ]);
    expect(ctx.applications).toHaveLength(1);
    expect(ctx.employer).toBeNull();
  });

  it("shows a team member their company's jobs and the owner's plan", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      id: 'u-1',
      email: 'hr@acme.example',
      firstName: 'Ravi',
      lastName: null,
      role: 'EMPLOYER',
      candidateProfile: null,
      companyProfile: null,
    });
    mockPrisma.employerTeamMember.findFirst.mockResolvedValue({
      role: 'RECRUITER',
      company: { id: 'co-1', companyName: 'Acme', isVerified: true, userId: 'owner-1' },
    });
    mockPrisma.jobPost.groupBy.mockResolvedValue([
      { status: 'OPEN', _count: { _all: 3 } },
      { status: 'CLOSED', _count: { _all: 2 } },
      { status: 'EXPIRED', _count: { _all: 1 } },
    ]);
    mockPrisma.jobPost.findMany.mockResolvedValue([
      {
        id: 'j-1',
        title: 'Warehouse helper',
        status: 'OPEN',
        publishedAt: at,
        _count: { applications: 14 },
      },
    ]);
    mockPrisma.subscription.findFirst.mockImplementation(
      async ({ where }: { where: { userId: string } }) =>
        where.userId === 'owner-1'
          ? { status: 'ACTIVE', currentEnd: at, plan: { name: 'Growth' } }
          : null
    );

    const ctx = await getPlatformContext('c-1');

    expect(ctx.employer).toEqual({
      companyId: 'co-1',
      companyName: 'Acme',
      verified: true,
      teamRole: 'RECRUITER',
      jobs: { open: 3, draft: 0, closed: 3 },
      recentJobs: [
        { id: 'j-1', title: 'Warehouse helper', status: 'OPEN', applications: 14, publishedAt: at },
      ],
    });
    // Only the jobs posted on Hire Adda count
    expect(mockPrisma.jobPost.groupBy.mock.calls[0][0].where).toEqual({
      companyId: 'co-1',
      sourceId: null,
    });
    expect(ctx.plan).toEqual({ name: 'Growth', status: 'ACTIVE', currentEnd: at });
    expect(ctx.candidate).toBeNull();
  });
});
