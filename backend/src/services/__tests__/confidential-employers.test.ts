/**
 * Who looked at a candidate's profile, when the company is behind a
 * confidential job they applied to (services/confidential-employers.ts, 22
 * Dec 2026): the view counts, the company isn't named.
 */
const prisma = {
  jobPost: { findMany: jest.fn() },
  companyProfile: { findMany: jest.fn() },
  employerTeamMember: { findMany: jest.fn() },
  profileView: { findMany: jest.fn(), count: jest.fn() },
  $transaction: jest.fn((queries: Array<Promise<unknown>>) => Promise.all(queries)),
};
jest.mock('../../config/prisma', () => ({ prisma }));
jest.mock('@/constants', () => ({ PAGINATION: { DEFAULT_LIMIT: 20 } }), { virtual: true });

import { confidentialEmployersOf, peopleOfCompanies } from '../confidential-employers';
import { profileViewService } from '../profile-view.service';

const viewer = (id: string, companyName: string | null) => ({
  id: `view-${id}`,
  viewerId: id,
  profileUserId: 'cand',
  viewType: 'CANDIDATE_PROFILE',
  createdAt: new Date('2026-12-20T00:00:00Z'),
  viewer: {
    id,
    firstName: 'Asha',
    lastName: 'Rao',
    avatar: 'a.png',
    role: 'EMPLOYER',
    companyProfile: companyName ? { companyName } : null,
  },
});

beforeEach(() => jest.clearAllMocks());

it('finds the companies behind the confidential jobs they applied to', async () => {
  prisma.jobPost.findMany.mockResolvedValue([{ companyId: 'c1' }, { companyId: null }]);
  expect([...(await confidentialEmployersOf('cand'))]).toEqual(['c1']);
  expect(prisma.jobPost.findMany.mock.calls[0][0].where).toEqual({
    isConfidential: true,
    applications: { some: { candidate: { userId: 'cand' } } },
  });
});

it('counts the owner and the team as the company’s people', async () => {
  prisma.companyProfile.findMany.mockResolvedValue([{ userId: 'owner' }]);
  prisma.employerTeamMember.findMany.mockResolvedValue([{ userId: 'member' }, { userId: null }]);
  const people = await peopleOfCompanies(['owner', 'member', 'other'], new Set(['c1']));
  expect([...people].sort()).toEqual(['member', 'owner']);
});

it('asks nothing when there is nobody to check', async () => {
  expect(await peopleOfCompanies([], new Set(['c1']))).toEqual(new Set());
  expect(await peopleOfCompanies(['u1'], new Set())).toEqual(new Set());
  expect(prisma.companyProfile.findMany).not.toHaveBeenCalled();
});

it('lists the view without saying who it was, and names the others', async () => {
  prisma.profileView.findMany.mockResolvedValue([
    viewer('owner', 'Acme Staffing'),
    viewer('member', null),
    viewer('open', 'Open Co'),
  ]);
  prisma.profileView.count.mockResolvedValue(3);
  prisma.jobPost.findMany.mockResolvedValue([{ companyId: 'c1' }]);
  prisma.companyProfile.findMany.mockResolvedValue([{ userId: 'owner' }]);
  prisma.employerTeamMember.findMany.mockResolvedValue([{ userId: 'member' }]);

  const { views, pagination } = await profileViewService.getProfileViews('cand');
  expect(pagination.total).toBe(3);
  for (const hidden of views.slice(0, 2)) {
    expect(hidden.viewerId).toBeNull();
    expect(hidden.viewer).toMatchObject({ id: null, firstName: null, lastName: null });
    expect(hidden.viewer.companyProfile).toEqual({ companyName: 'Confidential Company' });
  }
  expect(views[2]!.viewer.companyProfile).toEqual({ companyName: 'Open Co' });
  expect(views[2]!.viewer.firstName).toBe('Asha');
});
