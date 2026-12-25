/**
 * What a paid order gives (entitlement.service, plan-days.ts; 23 Dec 2026):
 * 3 months of Candidate Premium are 90 days and three times its credits, and
 * its days add up: bought again while it runs, the new days start when the
 * running ones end. Taking the earlier one back moves the later ones up. The
 * employer plans still run side by side.
 */
const DAY = 86_400_000;
const PAID = new Date('2026-12-24T06:00:00Z');
const after = (days: number, from = PAID) => new Date(from.getTime() + days * DAY);

interface Held {
  id: string;
  userId: string;
  planId: string;
  status: string;
  validFrom: Date;
  validUntil: Date;
  sourceOrderId: string | null;
  metadata: Record<string, unknown> | null;
}
let held: Held[] = [];
let order: Record<string, unknown>;
const createResources = jest.fn();

const prisma = {
  order: { findUnique: jest.fn(async () => order) },
  entitlement: {
    findFirst: jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
      if (where.id) {
        return held.find((e) => e.id === where.id && e.status === 'ACTIVE') ?? null;
      }
      // Has this order given its plan already?
      if (where.sourceOrderId) {
        return held.find((e) => e.sourceOrderId === where.sourceOrderId) ?? null;
      }
      // The one of the same plan that ends last
      const from = (where.validUntil as { gt: Date }).gt;
      return (
        held
          .filter((e) => e.planId === where.planId && e.status === 'ACTIVE' && e.validUntil > from)
          .sort((a, b) => b.validUntil.getTime() - a.validUntil.getTime())[0] ?? null
      );
    }),
    // A copy, as a database gives: a later update doesn't change what was read
    findUnique: jest.fn(async ({ where }: { where: { id: string } }) => ({
      ...held.find((e) => e.id === where.id),
    })),
    findMany: jest.fn(async ({ where }: { where: { metadata?: { equals: string } } }) =>
      where.metadata
        ? held.filter(
            (e) => e.status === 'ACTIVE' && e.metadata?.follows === where.metadata!.equals
          )
        : []
    ),
    create: jest.fn(async ({ data }: { data: Omit<Held, 'id'> }) => {
      const ent: Held = { ...data, id: `ent-${held.length + 1}`, metadata: data.metadata ?? null };
      held.push(ent);
      return ent;
    }),
    update: jest.fn(async ({ where, data }: { where: { id: string }; data: Partial<Held> }) => {
      const ent = held.find((e) => e.id === where.id)!;
      return Object.assign(ent, data);
    }),
  },
  entitlementResource: { createMany: createResources, findMany: jest.fn(async () => []) },
  resourceLedger: { create: jest.fn() },
  employerTeamMember: { findFirst: jest.fn(async () => null), findMany: jest.fn(async () => []) },
  companyProfile: { findUnique: jest.fn(async () => null) },
  $transaction: jest.fn(async (run: (tx: unknown) => unknown) => run(prisma)),
} as Record<string, unknown> & { entitlement: { update: jest.Mock } };

jest.mock('../../config/prisma', () => ({ prisma }));
jest.mock('../../config/redis', () => ({
  redis: { get: jest.fn(async () => null), set: jest.fn(), del: jest.fn(), setex: jest.fn() },
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../config/env', () => ({ env: { NODE_ENV: 'test' } }));
jest.mock('../../config/firebase', () => ({ firestore: null }));
jest.mock('../../routes/metrics.routes', () => ({
  billingEntitlementConsumptionsTotal: { inc: jest.fn() },
}));
jest.mock('../../socket', () => ({ getIO: () => ({ to: () => ({ emit: jest.fn() }) }) }));
jest.mock('../../kafka/producer', () => ({ publishEvent: jest.fn() }));
jest.mock('../candidate-trust', () => ({ promptIdCheckForBadge: jest.fn() }));
jest.mock('../team-seat-notices', () => ({ announceSeatChange: jest.fn() }));
jest.mock('../downgrade.service', () => ({ clearPendingDowngrade: jest.fn() }));

import { grantEntitlementForOrder, revokeEntitlement } from '../entitlement.service';
import { runsOn } from '../plan-days';

const PREMIUM = {
  code: 'CAND_PREMIUM',
  name: 'Candidate Premium',
  category: 'CANDIDATE_PREMIUM',
  billingCycle: 'ONE_TIME',
  validityDays: 30,
  isCustom: false,
  resources: [{ unit: 'BOOST_DAYS', quantity: 7 }],
};
const paid = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  userId: 'candidate-1',
  planId: 'plan-premium',
  status: 'PAID',
  paidAt: PAID,
  quantity: 1,
  termMonths: null,
  planSnapshot: { validityDays: 30 },
  couponId: null,
  upgradeFromOrderId: null,
  upgradeFromOrder: null,
  plan: PREMIUM,
  ...over,
});
const threeMonths = { termMonths: 3, planSnapshot: { validityDays: 90 } };

async function pay(id: string, over: Record<string, unknown> = {}) {
  order = paid(id, over);
  return grantEntitlementForOrder(id);
}
const given = () => createResources.mock.calls.at(-1)?.[0].data;

beforeEach(() => {
  jest.clearAllMocks();
  held = [];
});

describe('a paid order of Candidate Premium', () => {
  it('for one month gives 30 days and 7 boost days', async () => {
    const ent = await pay('o1');
    expect(ent.validUntil).toEqual(after(30));
    expect(given()).toEqual([expect.objectContaining({ unit: 'BOOST_DAYS', allocated: 7 })]);
  });

  it('for 3 months gives 90 days and 21 boost days', async () => {
    const ent = await pay('o1', threeMonths);
    expect(ent.validFrom).toEqual(PAID);
    expect(ent.validUntil).toEqual(after(90));
    expect(given()).toEqual([expect.objectContaining({ unit: 'BOOST_DAYS', allocated: 21 })]);
  });

  it('gives it once, however many times the payment is reported', async () => {
    await pay('o1', threeMonths);
    await pay('o1', threeMonths);
    expect(held).toHaveLength(1);
  });
});

describe('Candidate Premium bought again while it runs', () => {
  it('starts the new days when the running ones end; its credits can be used at once', async () => {
    const first = await pay('o1');
    const second = await pay('o2', { ...threeMonths, paidAt: after(20) });
    expect(second.validFrom).toEqual(after(20));
    // Day 30, and 90 days more
    expect(second.validUntil).toEqual(after(120));
    expect(second.metadata).toEqual({ follows: first.id, days: 90 });
  });

  it('starts now once the last one has ended', async () => {
    await pay('o1');
    const second = await pay('o2', { paidAt: after(31) });
    expect(second.validUntil).toEqual(after(61));
    expect(second.metadata).toBeNull();
  });

  it('moves the later days up when the earlier plan is taken back', async () => {
    const first = await pay('o1');
    await pay('o2', { ...threeMonths, paidAt: after(1) });
    await pay('o3', { paidAt: after(2) });
    expect(held[2].validUntil).toEqual(after(150));

    await revokeEntitlement({ entitlementId: first.id, reason: 'Refunded', revokedBy: 'staff' });
    // The 3 months start when they were bought, and the month after them follows on
    expect(held[1].validUntil).toEqual(after(91));
    expect(held[2].validUntil).toEqual(after(121));
    expect(held[2].metadata).toMatchObject({ follows: held[1].id, days: 30 });
  });
});

describe('an employer’s plan bought again', () => {
  it('runs beside the first, as before: it is bought for its credits', async () => {
    const plan = {
      ...PREMIUM,
      code: 'EMP_STANDARD',
      category: 'EMPLOYER_JOB_POST',
      validityDays: 15,
      resources: [{ unit: 'JOB_POST', quantity: 1 }],
    };
    const employer = { plan, planId: 'plan-standard', planSnapshot: { validityDays: 15 } };
    await pay('o1', employer);
    const second = await pay('o2', { ...employer, paidAt: after(5) });
    expect(second.validUntil).toEqual(after(20));
    expect(second.metadata).toBeNull();
  });
});

describe('when a held plan ends', () => {
  const ent = (id: string, days: number, over = {}) => ({
    id,
    planId: 'plan-premium',
    planCategory: 'CANDIDATE_PREMIUM' as const,
    validUntil: after(days).toISOString(),
    ...over,
  });

  it('is at the end of the last days bought, for Candidate Premium only', () => {
    const both = [ent('a', 2), ent('b', 92)];
    expect(runsOn(both[0], both)).toBe(true);
    expect(runsOn(both[1], both)).toBe(false);
    const employer = both.map((e) => ({ ...e, planCategory: 'EMPLOYER_JOB_POST' as const }));
    expect(runsOn(employer[0], employer)).toBe(false);
  });
});
