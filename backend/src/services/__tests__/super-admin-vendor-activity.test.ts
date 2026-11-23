/**
 * Super-admin vendor activity (22 Nov 2026): where each accepted request
 * stands in the hire follow-up, the platform-wide request and connect lists,
 * one employer's side of both, and a vendor's connects this cycle.
 */
const prisma = {
  vendorLead: { findMany: jest.fn(), count: jest.fn(), groupBy: jest.fn() },
  vendorEmployerConnect: { findMany: jest.fn(), count: jest.fn(), groupBy: jest.fn() },
  user: { findUnique: jest.fn(), findMany: jest.fn() },
  companyProfile: { findUnique: jest.fn() },
  employerTeamMember: { findFirst: jest.fn() },
  vendorProfile: { findUnique: jest.fn() },
};
const getActiveEntitlementsForUser = jest.fn();

jest.mock('../../config/prisma', () => ({ prisma }));
jest.mock('../entitlement.service', () => ({
  getActiveEntitlementsForUser: (...a: unknown[]) => getActiveEntitlementsForUser(...a),
}));

import {
  FOLLOW_UP_STATES,
  FOLLOW_UP_WHERE,
  MAX_FOLLOW_UPS,
  followUpStateOf,
  funnelFromCounts,
  type FollowUpFields,
  type FollowUpState,
} from '../vendor-follow-up';
import {
  connectUsageOf,
  followUpFunnel,
  getEmployerVendorActivity,
  listVendorConnects,
  listVendorRequests,
} from '../super-admin-vendor-activity.service';
import { NotFoundError } from '../../exceptions';

const ASKED = new Date('2026-11-01T00:00:00Z');
const LATER = new Date('2026-12-01T00:00:00Z');

function lead(over: Partial<FollowUpFields> = {}): FollowUpFields {
  return {
    status: 'ACCEPTED',
    hireOutcome: null,
    hireVoidedAt: null,
    followUpSentAt: null,
    followUpAt: null,
    followUpCount: 0,
    ...over,
  };
}

/** Whether a request matches one of FOLLOW_UP_WHERE's filters (only the shapes they use) */
function matchesWhere(row: FollowUpFields, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([field, cond]) => {
    const value = (row as unknown as Record<string, unknown>)[field];
    if (cond === null) return value === null || value === undefined;
    if (typeof cond === 'object' && cond !== null) {
      const c = cond as { not?: unknown; lt?: number; gte?: number };
      if ('not' in c) {
        return c.not === null ? value !== null && value !== undefined : value !== c.not;
      }
      if (c.lt !== undefined) return (value as number) < c.lt;
      if (c.gte !== undefined) return (value as number) >= c.gte;
    }
    return value === cond;
  });
}

const SAMPLES: Array<[FollowUpFields, FollowUpState]> = [
  [lead(), 'NOT_ASKED'],
  // A request accepted before the follow-up existed: no date, never asked
  [lead({ followUpAt: null, followUpCount: 0 }), 'NOT_ASKED'],
  // "Not yet" before any ask: still not asked
  [lead({ followUpAt: LATER }), 'NOT_ASKED'],
  [lead({ followUpSentAt: ASKED, followUpCount: 1 }), 'WAITING'],
  [lead({ followUpSentAt: ASKED, followUpCount: 2 }), 'WAITING'],
  [lead({ followUpSentAt: ASKED, followUpAt: LATER, followUpCount: 1 }), 'NOT_YET'],
  [lead({ followUpSentAt: ASKED, followUpCount: MAX_FOLLOW_UPS }), 'NO_FINAL_ANSWER'],
  [lead({ hireOutcome: 'HIRED', followUpSentAt: ASKED, followUpCount: 1 }), 'HIRED'],
  // Answered before being asked
  [lead({ hireOutcome: 'HIRED' }), 'HIRED'],
  [lead({ hireOutcome: 'HIRED', hireVoidedAt: LATER }), 'HIRE_REMOVED'],
  [lead({ hireOutcome: 'NOT_HIRED', followUpSentAt: ASKED, followUpCount: 3 }), 'NOT_HIRED'],
];

beforeEach(() => {
  jest.clearAllMocks();
  prisma.vendorLead.findMany.mockResolvedValue([]);
  prisma.vendorLead.count.mockResolvedValue(0);
  prisma.vendorLead.groupBy.mockResolvedValue([]);
  prisma.vendorEmployerConnect.findMany.mockResolvedValue([]);
  prisma.vendorEmployerConnect.count.mockResolvedValue(0);
  prisma.vendorEmployerConnect.groupBy.mockResolvedValue([]);
  prisma.user.findMany.mockResolvedValue([]);
});

describe('the hire follow-up state', () => {
  it('names where each accepted request stands', () => {
    for (const [row, state] of SAMPLES) expect(followUpStateOf(row)).toBe(state);
  });

  it('has no state for a request that was never accepted', () => {
    for (const status of ['PENDING', 'RESPONDED', 'DECLINED', 'EXPIRED']) {
      expect(followUpStateOf(lead({ status }))).toBeNull();
    }
  });

  it('puts every accepted request in exactly one filter, the same one it is named', () => {
    for (const [row, state] of SAMPLES) {
      const matched = FOLLOW_UP_STATES.filter((s) =>
        matchesWhere(row, FOLLOW_UP_WHERE[s] as Record<string, unknown>)
      );
      expect(matched).toEqual([state]);
    }
  });

  it('adds the states up into the funnel', () => {
    const counts = {
      NOT_ASKED: 4,
      WAITING: 3,
      NOT_YET: 2,
      NO_FINAL_ANSWER: 1,
      HIRED: 6,
      HIRE_REMOVED: 1,
      NOT_HIRED: 2,
    };
    expect(funnelFromCounts(counts)).toEqual({
      accepted: 19,
      counts,
      asked: 15,
      answered: 9,
      // 6 hired of 8 hired-or-not answers (the removed hire left out)
      hireRate: 0.75,
    });
  });

  it('gives no hire rate before any hired-or-not answer', () => {
    const none = Object.fromEntries(FOLLOW_UP_STATES.map((s) => [s, 0])) as Record<
      FollowUpState,
      number
    >;
    expect(funnelFromCounts({ ...none, HIRE_REMOVED: 2 }).hireRate).toBeNull();
  });

  it('counts each state within the requests asked about', async () => {
    prisma.vendorLead.count.mockResolvedValue(2);
    const funnel = await followUpFunnel({ vendorProfileId: 'vp-1' });
    expect(prisma.vendorLead.count).toHaveBeenCalledTimes(FOLLOW_UP_STATES.length);
    expect(prisma.vendorLead.count).toHaveBeenCalledWith({
      where: { AND: [{ vendorProfileId: 'vp-1' }, FOLLOW_UP_WHERE.WAITING] },
    });
    expect(funnel.accepted).toBe(2 * FOLLOW_UP_STATES.length);
  });
});

describe('listVendorRequests', () => {
  const ROW = {
    id: 'lead-1',
    status: 'ACCEPTED',
    requirementText: 'Five Java developers for our Pune office',
    hireOutcome: null,
    hireVoidedAt: null,
    followUpSentAt: ASKED,
    followUpAt: null,
    followUpCount: 1,
    createdAt: ASKED,
  };

  it('lists every request by default, newest first, with where its follow-up stands', async () => {
    prisma.vendorLead.findMany.mockResolvedValue([ROW]);
    prisma.vendorLead.count.mockResolvedValue(1);
    prisma.vendorLead.groupBy.mockResolvedValue([
      { status: 'ACCEPTED', _count: { _all: 1 } },
      { status: 'PENDING', _count: { _all: 3 } },
    ]);
    const result = await listVendorRequests();
    const args = prisma.vendorLead.findMany.mock.calls[0][0];
    expect(args.where).toEqual({});
    expect(args.orderBy).toEqual([{ createdAt: 'desc' }, { id: 'desc' }]);
    expect(args.take).toBe(25);
    expect(result.items[0]).toMatchObject({ id: 'lead-1', followUp: 'WAITING' });
    expect(result.statusCounts).toEqual({ ACCEPTED: 1, PENDING: 3 });
    expect(result.pagination).toEqual({ total: 1, page: 1, limit: 25, pages: 1 });
  });

  it('filters by status, follow-up, vendor, employer, company, dates and words', async () => {
    const from = new Date('2026-11-01T00:00:00Z');
    const to = new Date('2026-11-30T23:59:59Z');
    await listVendorRequests({
      q: ' java ',
      status: 'ACCEPTED',
      followUp: 'NOT_YET',
      vendorProfileId: 'vp-1',
      employerUserId: 'owner-1',
      companyId: 'co-1',
      from,
      to,
    });
    const where = prisma.vendorLead.findMany.mock.calls[0][0].where;
    expect(where.AND).toEqual([
      { status: 'ACCEPTED' },
      FOLLOW_UP_WHERE.NOT_YET,
      { vendorProfileId: 'vp-1' },
      { employerId: 'owner-1' },
      { employer: { companyProfile: { is: { id: 'co-1' } } } },
      { createdAt: { gte: from, lte: to } },
      {
        OR: [
          { requirementText: { contains: 'java', mode: 'insensitive' } },
          { vendorProfile: { businessName: { contains: 'java', mode: 'insensitive' } } },
          { employer: { email: { contains: 'java', mode: 'insensitive' } } },
          {
            employer: {
              companyProfile: { is: { companyName: { contains: 'java', mode: 'insensitive' } } },
            },
          },
          { jobPost: { is: { title: { contains: 'java', mode: 'insensitive' } } } },
        ],
      },
    ]);
    // The status counts keep the other filters but not the status
    const countsWhere = prisma.vendorLead.groupBy.mock.calls[0][0].where;
    expect(countsWhere.AND).toHaveLength(6);
    expect(countsWhere.AND).not.toContainEqual({ status: 'ACCEPTED' });
  });

  it('keeps pages within bounds', async () => {
    await listVendorRequests({ page: 0, limit: 5000 });
    const args = prisma.vendorLead.findMany.mock.calls[0][0];
    expect(args.take).toBe(100);
    expect(args.skip).toBe(0);
  });

  it('sorts by a column it knows, the id breaking ties', async () => {
    await listVendorRequests({ sort: { sortBy: 'vendor', sortOrder: 'asc' } });
    expect(prisma.vendorLead.findMany.mock.calls[0][0].orderBy).toEqual([
      { vendorProfile: { businessName: 'asc' } },
      { id: 'asc' },
    ]);
  });
});

describe('listVendorConnects', () => {
  const CONNECT = {
    id: 'c-1',
    source: 'MARKETPLACE',
    createdAt: ASKED,
    actorId: 'member-1',
    company: { id: 'co-1', companyName: 'Acme', slug: 'acme', userId: 'owner-1' },
    vendorUser: { id: 'vendor-owner', email: 'v@agency.test', vendorProfile: null },
  };

  it('names the team member who connected, and no one for a backfilled reveal', async () => {
    prisma.vendorEmployerConnect.findMany.mockResolvedValue([
      CONNECT,
      { ...CONNECT, id: 'c-2', source: 'BACKFILL', actorId: null },
    ]);
    prisma.vendorEmployerConnect.count.mockResolvedValue(2);
    prisma.vendorEmployerConnect.groupBy.mockResolvedValue([
      { source: 'MARKETPLACE', _count: { _all: 1 } },
      { source: 'BACKFILL', _count: { _all: 1 } },
    ]);
    prisma.user.findMany.mockResolvedValue([
      { id: 'member-1', email: 'm@agency.test', firstName: 'Asha', lastName: 'Rao' },
    ]);
    const result = await listVendorConnects();
    expect(prisma.user.findMany).toHaveBeenCalledWith({
      where: { id: { in: ['member-1'] } },
      select: { id: true, email: true, firstName: true, lastName: true },
    });
    expect(result.items[0].actor).toEqual({
      id: 'member-1',
      email: 'm@agency.test',
      name: 'Asha Rao',
    });
    expect(result.items[0]).not.toHaveProperty('actorId');
    expect(result.items[1].actor).toBeNull();
    expect(result.sourceCounts).toEqual({ MARKETPLACE: 1, BACKFILL: 1 });
  });

  it('filters by source, vendor, company, dates and words', async () => {
    const from = new Date('2026-11-01T00:00:00Z');
    await listVendorConnects({
      q: 'acme',
      source: 'JOB_BOARD',
      vendorProfileId: 'vp-1',
      companyId: 'co-1',
      from,
    });
    const where = prisma.vendorEmployerConnect.findMany.mock.calls[0][0].where;
    expect(where.AND).toEqual([
      { source: 'JOB_BOARD' },
      { vendorUser: { vendorProfile: { is: { id: 'vp-1' } } } },
      { companyId: 'co-1' },
      { createdAt: { gte: from } },
      {
        OR: [
          { company: { companyName: { contains: 'acme', mode: 'insensitive' } } },
          { vendorUser: { email: { contains: 'acme', mode: 'insensitive' } } },
          {
            vendorUser: {
              vendorProfile: { is: { businessName: { contains: 'acme', mode: 'insensitive' } } },
            },
          },
        ],
      },
    ]);
    const countsWhere = prisma.vendorEmployerConnect.groupBy.mock.calls[0][0].where;
    expect(countsWhere.AND).not.toContainEqual({ source: 'JOB_BOARD' });
  });

  it('looks up no team members when there are none to name', async () => {
    await listVendorConnects();
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });
});

describe('getEmployerVendorActivity', () => {
  const COMPANY = {
    id: 'co-1',
    companyName: 'Acme',
    slug: 'acme',
    isVerified: true,
    openToVendors: true,
    userId: 'owner-1',
  };

  it('needs a real user', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(getEmployerVendorActivity('nobody')).rejects.toBeInstanceOf(NotFoundError);
  });

  it("shows the company owner's requests, follow-ups and the vendors that connected", async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'owner-1' });
    prisma.companyProfile.findUnique.mockResolvedValue(COMPANY);
    prisma.vendorLead.count.mockResolvedValue(1);
    prisma.vendorLead.groupBy.mockResolvedValue([{ status: 'PENDING', _count: { _all: 2 } }]);
    prisma.vendorEmployerConnect.count.mockResolvedValue(3);
    prisma.vendorProfile.findUnique.mockResolvedValue(null);
    const result = await getEmployerVendorActivity('owner-1');
    expect(result.company).toEqual({ ...COMPANY, viaTeam: false });
    expect(prisma.vendorLead.findMany.mock.calls[0][0].where).toEqual({ employerId: 'owner-1' });
    expect(prisma.vendorEmployerConnect.findMany.mock.calls[0][0].where).toEqual({
      companyId: 'co-1',
    });
    expect(result.requestsSent?.byStatus).toEqual({ PENDING: 2 });
    expect(result.connectedBy?.total).toBe(3);
    expect(result.asVendor).toBeNull();
  });

  it("shows a team member their company's activity", async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'member-1' });
    prisma.companyProfile.findUnique.mockResolvedValue(null);
    prisma.employerTeamMember.findFirst.mockResolvedValue({ company: COMPANY });
    prisma.vendorProfile.findUnique.mockResolvedValue(null);
    const result = await getEmployerVendorActivity('member-1');
    expect(prisma.employerTeamMember.findFirst.mock.calls[0][0].where).toEqual({
      userId: 'member-1',
      status: 'ACTIVE',
    });
    expect(result.company).toEqual({ ...COMPANY, viaTeam: true });
    // Requests are kept on the company owner
    expect(prisma.vendorLead.findMany.mock.calls[0][0].where).toEqual({ employerId: 'owner-1' });
  });

  it('adds its own vendor side when the company runs a vendor profile', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'owner-1' });
    prisma.companyProfile.findUnique.mockResolvedValue(COMPANY);
    prisma.vendorProfile.findUnique.mockResolvedValue({
      id: 'vp-9',
      slug: 'acme-staffing',
      businessName: 'Acme Staffing',
    });
    prisma.vendorEmployerConnect.count.mockImplementation(
      async ({ where }: { where: Record<string, unknown> }) => (where.vendorUserId ? 7 : 3)
    );
    prisma.vendorLead.count.mockImplementation(
      async ({ where }: { where: Record<string, unknown> }) => (where.vendorProfileId ? 4 : 0)
    );
    const result = await getEmployerVendorActivity('owner-1');
    expect(result.asVendor).toEqual({
      id: 'vp-9',
      slug: 'acme-staffing',
      businessName: 'Acme Staffing',
      connectsMade: 7,
      requestsReceived: 4,
    });
  });

  it('has nothing to show for an account without a company', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'u-1' });
    prisma.companyProfile.findUnique.mockResolvedValue(null);
    prisma.employerTeamMember.findFirst.mockResolvedValue(null);
    const result = await getEmployerVendorActivity('u-1');
    expect(result).toEqual({
      company: null,
      requestsSent: null,
      followUps: null,
      connectedBy: null,
      asVendor: null,
    });
    expect(prisma.vendorLead.findMany).not.toHaveBeenCalled();
  });
});

describe('connectUsageOf', () => {
  it("reads the vendor company's employer connects this cycle", async () => {
    getActiveEntitlementsForUser.mockResolvedValue({
      resources: { VENDOR_LEAD: { totalAllocated: 30, totalConsumed: 12, totalRemaining: 18 } },
    });
    await expect(connectUsageOf('owner-1')).resolves.toEqual({
      total: 30,
      used: 12,
      remaining: 18,
    });
  });

  it('is empty without the plan, or when the lookup fails', async () => {
    getActiveEntitlementsForUser.mockResolvedValue({ resources: {} });
    await expect(connectUsageOf('owner-1')).resolves.toBeNull();
    getActiveEntitlementsForUser.mockRejectedValue(new Error('down'));
    await expect(connectUsageOf('owner-1')).resolves.toBeNull();
  });
});
