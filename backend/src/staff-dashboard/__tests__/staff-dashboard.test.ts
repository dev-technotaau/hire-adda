/**
 * The staff dashboard (24 Dec 2026): each part only for someone who may open
 * its page, kept once for all staff, and null (never 0) when it can't be read.
 */
import type { Request } from 'express';

const granted = new Set<string>();
jest.mock('../../middleware/require-permission', () => ({
  hasPermission: async (req: { user: { role: string } }, key: string) =>
    req.user.role === 'SUPER_ADMIN' || granted.has(key),
}));

const queryRaw = jest.fn();
const model = { findMany: jest.fn(), groupBy: jest.fn(), count: jest.fn() };
jest.mock('../../config/prisma', () => {
  const prisma = new Proxy(
    {},
    { get: (_t, name) => (name === '$queryRaw' ? (...a: unknown[]) => queryRaw(...a) : model) }
  );
  return { __esModule: true, prisma, default: prisma };
});
const kept = new Map<string, string>();
jest.mock('../../config/redis', () => ({
  redis: {
    get: async (key: string) => kept.get(key) ?? null,
    set: async (key: string, value: string) => kept.set(key, value),
  },
}));
const warn = jest.fn();
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { warn: (...a: unknown[]) => warn(...a) },
}));
jest.mock('../../tracking/visits/traffic', () => ({ liveNow: async () => ({ activeVisits: 3 }) }));
jest.mock('../../services/admin-insights.service', () => ({
  getUnmatchedSearches: async () => [{ query: 'cook', location: null, people: 2 }],
}));
jest.mock('../../ingest/engine', () => ({ codeMasterOn: async () => true }));
jest.mock('../../ingest/policy/global-settings', () => ({
  getGlobalSettings: async () => ({ state: 'STOPPED', stateChangedAt: '2026-11-19T20:30:00.000Z' }),
}));
jest.mock('../../services/whatsapp-analytics.service', () => ({
  messageTotals: async () => ({ inbound: 1, outbound: 4, delivered: 3, read: 2, failed: 0 }),
}));
jest.mock('../../services/whatsapp-reporting-tz', () => ({
  reportingTz: async () => 'Asia/Kolkata',
}));
jest.mock('../../config/kafka', () => ({ kafka: {} }));
const kafkaHealth = jest.fn();
jest.mock('../../services/system-health', () => ({
  databaseUp: async () => true,
  searchUp: async () => false,
  redisHealth: () => 'disabled',
  kafkaHealth: () => kafkaHealth(),
  withinLimit: (p: Promise<unknown>) => p,
}));

import { latestActivityFor, staffDashboardFor } from '..';
import { isKnownPermission } from '../../config/permissions';
import { ACTIVITY } from '../activity';
import { CONSOLE_KEYS, SUPER_ADMIN_ONLY, consoleOf } from '../consoles';
import { FIGURES, FIGURE_KEYS } from '../figures';
import { whenOf } from '../when';

const NOW = new Date('2026-12-24T06:00:00Z');
const as = (role: string) => ({ user: { id: 'u1', role } }) as unknown as Request;
const text = (call: unknown[]) => JSON.stringify(call);

beforeEach(() => {
  granted.clear();
  kept.clear();
  jest.clearAllMocks();
  // Every count answers 5 now, 4 before; the records are a year old
  queryRaw.mockResolvedValue([
    { now: 5, before: 4, daily: { '2026-12-24': 2 }, since: new Date('2026-01-01T00:00:00Z') },
  ]);
  model.findMany.mockResolvedValue([]);
  model.groupBy.mockResolvedValue([{ role: 'CANDIDATE', _count: { _all: 2 } }]);
  kafkaHealth.mockResolvedValue({
    connected: true,
    consuming: true,
    healthy: false,
    totalLag: 20_000,
  });
});

describe('the periods', () => {
  it('compares with the same length just before, and charts 30 India days', () => {
    // 11:30 pm UTC is already the next day in India
    const when = whenOf(7, new Date('2026-12-23T23:30:00Z'));
    expect(when.from.toISOString()).toBe('2026-12-16T23:30:00.000Z');
    expect(when.prevFrom.toISOString()).toBe('2026-12-09T23:30:00.000Z');
    expect(when.chartDays).toHaveLength(30);
    expect(when.chartDays[29]).toBe('2026-12-24');
    expect(when.chartFrom.toISOString()).toBe('2026-11-24T18:30:00.000Z');
    expect(when.since).toEqual(when.chartFrom);
    expect(whenOf(30, NOW).since).toEqual(whenOf(30, NOW).prevFrom);
  });
});

describe('who sees what', () => {
  it('asks only for permissions that exist: a misspelt one would hide its part from every admin', () => {
    const asked = [
      ...Object.values(FIGURES).map((f) => f.permission),
      ...CONSOLE_KEYS.flatMap((key) => Object.values(consoleOf(key).needs)),
      ...Object.values(ACTIVITY).map((a) => a.permission),
    ].filter((key) => key !== SUPER_ADMIN_ONLY);
    expect(asked.filter((key) => !isKnownPermission(key))).toEqual([]);
  });

  it('gives a super admin every part', async () => {
    const d = await staffDashboardFor(as('SUPER_ADMIN'), 7, NOW);
    expect(Object.keys(d.figures).sort()).toEqual([...FIGURE_KEYS].sort());
    expect(Object.keys(d.consoles).sort()).toEqual([...CONSOLE_KEYS].sort());
    for (const key of CONSOLE_KEYS) {
      expect(Object.keys(d.consoles[key]!).sort()).toEqual(
        Object.keys(consoleOf(key).needs).sort()
      );
    }
    expect(d.live).toEqual({ visitors: 3, candidates: 2, employers: 0 });
    expect(d.consoles.externalJobs).toMatchObject({ engine: 'STOPPED' });
    expect(d.consoles.whatsapp).toMatchObject({ sent: 4, delivered: 3, received: 1 });
    expect(d.system).toEqual({ database: 'up', search: 'down', cache: 'off', events: 'behind' });
  });

  it('leaves out, not zeroes, what an admin may not see', async () => {
    granted.add('support.contact.view');
    granted.add('users.candidates.account.view');
    const d = await staffDashboardFor(as('ADMIN'), 7, NOW);
    expect(Object.keys(d.figures)).toEqual(['contactMessages']);
    // The staff count is a super admin's, whatever is granted
    expect(d.consoles).toEqual({ people: { candidates: null } });
    expect(d).not.toHaveProperty('sources');
    expect(d).not.toHaveProperty('searchesNothing');
    expect(d.live).toEqual({});
  });

  it('asks nothing of the database for an admin with no grants but the systems', async () => {
    const d = await staffDashboardFor(as('ADMIN'), 7, NOW);
    expect(d.figures).toEqual({});
    expect(d.consoles).toEqual({});
    expect(queryRaw).not.toHaveBeenCalled();
  });
});

describe('the numbers', () => {
  it('says how the period before was, and nothing when its records begin later', async () => {
    granted.add('analytics.overview');
    const week = await staffDashboardFor(as('ADMIN'), 7, NOW);
    expect(week.figures.candidates).toMatchObject({ now: 5, before: 4 });
    expect(week.figures.candidates!.daily[29]).toBe(2);
    // The applies on employers' sites began a week ago
    kept.clear();
    queryRaw.mockResolvedValue([
      { now: 5, before: 4, daily: null, since: new Date('2026-12-17T00:00:00Z') },
    ]);
    const again = await staffDashboardFor(as('ADMIN'), 7, NOW);
    expect(again.figures.employerSiteApplies).toMatchObject({ now: 5, before: null });
  });

  it('is null when it can’t be read, with the rest still there', async () => {
    granted.add('analytics.overview');
    queryRaw.mockImplementation((...call: unknown[]) =>
      text(call).includes('JobApplication')
        ? Promise.reject(new Error('down'))
        : Promise.resolve([{ now: 1, before: 1, daily: {}, since: new Date(0) }])
    );
    const d = await staffDashboardFor(as('ADMIN'), 7, NOW);
    expect(d.figures.applications).toBeNull();
    expect(d.figures.candidates).toMatchObject({ now: 1 });
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('is worked out once for all staff', async () => {
    granted.add('support.contact.view');
    await staffDashboardFor(as('ADMIN'), 7, NOW);
    const asked = queryRaw.mock.calls.length;
    await staffDashboardFor(as('ADMIN'), 7, NOW);
    expect(queryRaw).toHaveBeenCalledTimes(asked);
    // Another period is another answer
    await staffDashboardFor(as('ADMIN'), 30, NOW);
    expect(queryRaw.mock.calls.length).toBeGreaterThan(asked);
  });
});

describe('the latest', () => {
  it('is one list by time, of the kinds the viewer may open', async () => {
    granted.add('users.candidates.account.view');
    granted.add('support.contact.view');
    model.findMany.mockImplementation(async ({ where }: { where: Record<string, unknown> }) =>
      'role' in where
        ? [
            {
              id: 'c1',
              firstName: 'Asha',
              lastName: 'K',
              createdAt: new Date('2026-12-23T08:00:00Z'),
            },
          ]
        : [
            {
              id: 'm1',
              name: 'Ravi',
              subject: 'Hello',
              createdAt: new Date('2026-12-24T01:00:00Z'),
            },
          ]
    );
    const { items, incomplete } = await latestActivityFor(as('ADMIN'));
    expect(items.map((i) => i.kind)).toEqual(['contactMessage', 'candidate']);
    expect(items[1]).toMatchObject({ who: 'Asha K', at: '2026-12-23T08:00:00.000Z' });
    expect(incomplete).toBe(false);
  });

  it('says so when some of it couldn’t be read', async () => {
    granted.add('support.contact.view');
    model.findMany.mockRejectedValue(new Error('down'));
    expect(await latestActivityFor(as('ADMIN'))).toEqual({ items: [], incomplete: true });
  });
});
