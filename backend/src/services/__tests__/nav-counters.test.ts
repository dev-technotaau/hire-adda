/**
 * The sidebar's attention counters (services/nav-counters.service.ts, 9 Nov
 * 2026): each is counted only for someone who may open its page, a counter
 * that fails is left out without failing the rest, and a cached value is used
 * as it is.
 */
import type { Request } from 'express';

const granted = new Set<string>();
const hasPermission = jest.fn(
  async (req: { user: { role: string } }, key: string) =>
    req.user.role === 'SUPER_ADMIN' || granted.has(key)
);
const loadEmployerContext = jest.fn();
const cache = new Map<string, string>();
const redis = {
  get: jest.fn(async (key: string) => cache.get(key) ?? null),
  set: jest.fn(async (key: string, value: string) => {
    cache.set(key, value);
    return 'OK';
  }),
};

/** Every model answers 0 (or no rows) unless a test says otherwise. */
const models = new Map<string, { count: jest.Mock; findMany: jest.Mock }>();
const model = (name: string) => {
  if (!models.has(name)) {
    models.set(name, {
      count: jest.fn().mockResolvedValue(0),
      findMany: jest.fn().mockResolvedValue([]),
    });
  }
  return models.get(name)!;
};
const prisma = new Proxy(
  { $queryRaw: jest.fn().mockResolvedValue([{ n: 0 }]) } as Record<string, unknown>,
  { get: (target, prop: string) => (prop in target ? target[prop] : model(prop)) }
);

const queue = (key: string, permission: string) => ({
  key,
  label: key,
  permission,
  count: jest.fn().mockResolvedValue(2),
});
const NEEDS_ATTENTION_QUEUES = [
  queue('assistedHiring', 'assisted_hiring.view'),
  queue('refundRequests', 'billing.refunds.view'),
  queue('disputes', 'billing.disputes.view'),
  queue('quoteRequests', 'billing.quotes.view'),
  queue('fraudFlags', 'billing.fraud.view'),
  queue('failedWebhooks', 'billing.webhooks.view'),
];

jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../config/prisma', () => ({ __esModule: true, default: prisma }));
jest.mock('../../config/redis', () => ({ redis }));
jest.mock('../../middleware/require-permission', () => ({
  hasPermission: (...args: unknown[]) => (hasPermission as jest.Mock)(...args),
}));
jest.mock('../../middleware/team-permission', () => ({
  loadEmployerContext: (...args: unknown[]) => loadEmployerContext(...args),
}));
jest.mock('../admin-insights.service', () => ({ NEEDS_ATTENTION_QUEUES }));
jest.mock('../gst-recheck.service', () => ({
  dueGstRechecks: jest.fn().mockResolvedValue([{ companyId: 'c1' }]),
}));
jest.mock('../../ingest/admin/overview', () => ({
  healthBoard: jest
    .fn()
    .mockResolvedValue([
      { sources: [{ health: { light: 'red' } }, { health: { light: 'green' } }] },
    ]),
}));

import { navCountersFor } from '../nav-counters.service';

const asUser = (role: string, id = 'u1') => ({ user: { id, role } }) as unknown as Request;

const STAFF_KEYS = [
  'verifications',
  'gstRechecksDue',
  'jobsToReview',
  'suggestionsToReview',
  'assistedHiring',
  'supportTickets',
  'hiringEnquiries',
  'contactMessages',
  'refundRequests',
  'refundsPending',
  'disputes',
  'quoteRequests',
  'fraudFlags',
  'failedWebhooks',
  'auditAlerts',
  'analyticsAlerts',
  'communityReports',
  'communityScheduleProblems',
  'xjSourcesFailing',
  'xjBoardsToReview',
  'xjConnectRequests',
  'xjSuspectRuns',
  'xjQuarantine',
  'xjCompanyReview',
  'xjDuplicates',
  'xjOptOutRequests',
  'xjGovFlags',
  'xjReports',
];

beforeEach(() => {
  granted.clear();
  cache.clear();
  models.clear();
  jest.clearAllMocks();
  loadEmployerContext.mockResolvedValue(null);
});

describe('staff', () => {
  it('a super admin gets every staff queue and nothing of the candidate or employer', async () => {
    const counts = await navCountersFor(asUser('SUPER_ADMIN'));
    expect(Object.keys(counts).sort()).toEqual([...STAFF_KEYS].sort());
    expect(counts.disputes).toBe(2);
    expect(counts.xjSourcesFailing).toBe(1);
    expect(counts.gstRechecksDue).toBe(1);
  });

  it('GSTIN re-checks are counted for super admins only, whatever an admin holds', async () => {
    granted.add('verifications.employer.view');
    granted.add('verifications.candidate.view');
    const counts = await navCountersFor(asUser('ADMIN'));
    expect(counts).toHaveProperty('verifications');
    expect(counts).not.toHaveProperty('gstRechecksDue');
  });

  it('an admin gets only the queues their permissions open', async () => {
    granted.add('support.tickets.view');
    granted.add('billing.disputes.view');
    const counts = await navCountersFor(asUser('ADMIN'));
    expect(Object.keys(counts).sort()).toEqual(['disputes', 'supportTickets']);
  });

  it('an agent without view_all counts their own assignments', async () => {
    granted.add('support.tickets.view');
    model('supportTicket').count.mockResolvedValue(3);
    const counts = await navCountersFor(asUser('ADMIN', 'agent-1'));
    expect(counts.supportTickets).toBe(3);
    expect(model('supportTicket').count).toHaveBeenCalledWith({
      where: expect.objectContaining({ assignedToId: 'agent-1' }),
    });
  });

  it('a reviewer counts only the subjects they review', async () => {
    granted.add('verifications.employer.view');
    await navCountersFor(asUser('ADMIN'));
    expect(model('verificationRequest').count).toHaveBeenCalledWith({
      where: { status: 'PENDING', user: { role: { in: ['EMPLOYER'] } } },
    });
  });

  it('leaves out a counter that fails, and answers the rest', async () => {
    granted.add('support.tickets.view_all');
    granted.add('billing.disputes.view');
    model('supportTicket').count.mockRejectedValue(new Error('db down'));
    const counts = await navCountersFor(asUser('ADMIN'));
    expect(counts).toEqual({ disputes: 2 });
  });

  it('uses a cached value as it is', async () => {
    granted.add('billing.disputes.view');
    cache.set('nav:count:disputes:all', '7');
    const counts = await navCountersFor(asUser('ADMIN'));
    expect(counts.disputes).toBe(7);
    expect(NEEDS_ATTENTION_QUEUES.find((q) => q.key === 'disputes')!.count).not.toHaveBeenCalled();
    expect(redis.set).not.toHaveBeenCalledWith(
      'nav:count:disputes:all',
      expect.anything(),
      'EX',
      15
    );
  });

  it('caches what it counted, for everyone in the same scope', async () => {
    granted.add('billing.quotes.view');
    await navCountersFor(asUser('ADMIN'));
    expect(redis.set).toHaveBeenCalledWith('nav:count:quoteRequests:all', '2', 'EX', 15);
  });
});

describe('candidates', () => {
  it('get their own counters only', async () => {
    const counts = await navCountersFor(asUser('CANDIDATE'));
    expect(Object.keys(counts).sort()).toEqual(
      [
        'applicationUpdates',
        'connectRequestsPending',
        'myPlansExpiring',
        'myTicketsAwaitingReply',
        'myVerificationChanges',
        'savedJobsClosingSoon',
      ].sort()
    );
  });
});

describe('employers', () => {
  const seat = (over: Record<string, unknown> = {}) => ({
    companyId: 'c1',
    ownerUserId: 'owner-1',
    status: 'ACTIVE',
    permissions: ['jobs.view'],
    ...over,
  });

  it("a member gets the company's counters their seat allows", async () => {
    loadEmployerContext.mockResolvedValue(seat());
    const counts = await navCountersFor(asUser('EMPLOYER', 'member-1'));
    expect(counts).toHaveProperty('jobsExpiringSoon');
    expect(counts).not.toHaveProperty('newApplications');
    expect(counts).not.toHaveProperty('subscriptionsHalted');
    expect(counts).toHaveProperty('myTicketsAwaitingReply');
  });

  it("a suspended seat gets none of the company's", async () => {
    loadEmployerContext.mockResolvedValue(seat({ status: 'SUSPENDED' }));
    const counts = await navCountersFor(asUser('EMPLOYER', 'member-1'));
    expect(Object.keys(counts)).toEqual(['myTicketsAwaitingReply']);
  });

  it("billing and the vendor inbox are the owner's", async () => {
    loadEmployerContext.mockResolvedValue(
      seat({ permissions: ['billing.view', 'vendors.manage'] })
    );
    await navCountersFor(asUser('EMPLOYER', 'member-1'));
    expect(model('subscription').count).toHaveBeenCalledWith({
      where: { userId: 'owner-1', status: 'HALTED' },
    });
    expect(model('vendorLead').count).toHaveBeenCalledWith({
      where: expect.objectContaining({ vendorProfile: { userId: 'owner-1' }, status: 'PENDING' }),
    });
  });
});
