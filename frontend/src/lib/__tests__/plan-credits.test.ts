/**
 * The header's plan-and-credits menu (23 Nov 2026): which credits it lists and
 * where they come from, each plan's end, and what it warns about.
 */
import {
  attentionItems,
  creditLevel,
  creditNoun,
  creditRows,
  followedBy,
  overallLevel,
  pickPrimaryEntitlement,
  planLines,
} from '../plan-credits';
import type {
  EntitlementSnapshot,
  ResolvedEntitlement,
  ResolvedResource,
  ResourceUnit,
} from '@/types/entitlement';

const NOW = new Date('2026-11-23T06:00:00Z').getTime();
const inDays = (d: number) => new Date(NOW + d * 86_400_000).toISOString();

function res(unit: ResourceUnit, allocated: number, consumed = 0): ResolvedResource {
  const remaining = Math.max(0, allocated - consumed);
  return {
    unit,
    allocated,
    consumed,
    carriedForward: 0,
    remaining,
    totalAllocated: allocated,
    totalConsumed: consumed,
    totalRemaining: remaining,
    lastConsumedAt: null,
  };
}

function ent(over: Partial<ResolvedEntitlement> & { resources?: ResolvedResource[] }) {
  return {
    id: 'e1',
    planId: 'p1',
    planCode: 'PLAN',
    planName: 'Plan',
    planPricePaise: 49_900,
    source: 'PURCHASE',
    validFrom: inDays(-5),
    validUntil: inDays(20),
    autoRenew: false,
    gracePeriodUntil: null,
    cancelledAt: null,
    status: 'ACTIVE',
    features: [],
    resources: [],
    metadata: null,
    ...over,
  } as ResolvedEntitlement;
}

/** A snapshot whose totals add up the plans' own resources */
function snap(
  entitlements: ResolvedEntitlement[],
  features: Record<string, boolean> = {},
): EntitlementSnapshot {
  const resources: Partial<Record<ResourceUnit, ResolvedResource>> = {};
  for (const e of entitlements) {
    for (const r of e.resources) {
      const t = resources[r.unit];
      resources[r.unit] = t
        ? {
            ...t,
            totalAllocated: t.totalAllocated + r.totalAllocated,
            totalConsumed: t.totalConsumed + r.totalConsumed,
            totalRemaining: t.totalRemaining + r.totalRemaining,
          }
        : { ...r };
    }
  }
  return {
    entitlements,
    features,
    resources,
    nextExpiryAt: entitlements.length
      ? [...entitlements].sort((a, b) => a.validUntil.localeCompare(b.validUntil))[0].validUntil
      : null,
    hasAnyActive: entitlements.length > 0,
  } as EntitlementSnapshot;
}

describe('creditRows', () => {
  it('lists the credits in a fixed order and leaves out seats, listing days and applications', () => {
    const s = snap([
      ent({
        resources: [
          res('SEAT', 3),
          res('CV_UNLOCK', 30, 10),
          res('APPLICATIONS', 100),
          res('JOB_DAYS_LIVE', 30),
          res('JOB_POST', 5, 3),
        ],
      }),
    ]);
    expect(creditRows(s).map((r) => [r.unit, r.remaining, r.total])).toEqual([
      ['JOB_POST', 2, 5],
      ['CV_UNLOCK', 20, 30],
    ]);
  });

  it('says Unlimited for a plan feature even without a pool, and for the old huge allocation', () => {
    const s = snap([ent({ resources: [res('VENDOR_LEAD', 1_000_000, 4)] })], {
      'feature.cv_unlock_unlimited': true,
    });
    const rows = creditRows(s);
    expect(rows.find((r) => r.unit === 'CV_UNLOCK')).toMatchObject({ unlimited: true, total: 0 });
    expect(rows.find((r) => r.unit === 'VENDOR_LEAD')).toMatchObject({ unlimited: true, used: 4 });
  });

  it('skips a credit a plan grants none of', () => {
    expect(creditRows(snap([ent({ resources: [res('SEARCH_RESULT', 0)] })]))).toEqual([]);
  });

  it('names the plans a credit comes from, soonest ending first, only those with some left', () => {
    const s = snap([
      ent({
        id: 'a',
        planName: 'Employer Premium',
        validUntil: inDays(19),
        resources: [res('CV_UNLOCK', 20, 0)],
      }),
      ent({
        id: 'b',
        planName: 'CV Pro',
        validUntil: inDays(9),
        resources: [res('CV_UNLOCK', 10, 2)],
      }),
      ent({
        id: 'c',
        planName: 'CV Lite',
        validUntil: inDays(3),
        resources: [res('CV_UNLOCK', 5, 5)],
      }),
    ]);
    const cv = creditRows(s).find((r) => r.unit === 'CV_UNLOCK');
    expect(cv?.sources.map((x) => [x.planName, x.remaining])).toEqual([
      ['CV Pro', 8],
      ['Employer Premium', 20],
    ]);
  });
});

describe('creditLevel and its words', () => {
  it('is out at none, low at a fifth or less once some were used, fine otherwise', () => {
    expect(creditLevel({ unlimited: false, total: 30, remaining: 0 })).toBe('out');
    expect(creditLevel({ unlimited: false, total: 30, remaining: 6 })).toBe('low');
    expect(creditLevel({ unlimited: false, total: 30, remaining: 7 })).toBe('ok');
    expect(creditLevel({ unlimited: false, total: 2, remaining: 1 })).toBe('low');
    // A single credit nobody has used isn't running low
    expect(creditLevel({ unlimited: false, total: 1, remaining: 1 })).toBe('ok');
    expect(creditLevel({ unlimited: true, total: 0, remaining: 0 })).toBe('ok');
  });

  it('names one or many', () => {
    expect(creditNoun('JOB_POST', 1)).toBe('job post');
    expect(creditNoun('JOB_POST', 3)).toBe('job posts');
    expect(creditNoun('CV_UNLOCK', 1)).toBe('CV unlock');
    expect(creditNoun('CV_UNLOCK', 0)).toBe('CV unlocks');
    expect(creditNoun('VENDOR_LEAD', 2)).toBe('employer connects');
  });
});

describe('planLines', () => {
  it('lists plans soonest ending first, with days left, renewals and free plans', () => {
    const lines = planLines(
      snap([
        ent({ id: 'vc', planName: 'Vendor Connect', validUntil: inDays(2), autoRenew: true }),
        ent({ id: 'free', planName: 'Free', planPricePaise: 0, validUntil: inDays(6) }),
        ent({ id: 'cv', planName: 'CV Pro', validUntil: inDays(1.5) }),
      ]),
      NOW,
    );
    expect(lines.map((l) => [l.name, l.daysLeft, l.renews, l.free, l.endingSoon])).toEqual([
      ['CV Pro', 2, false, false, true],
      ['Vendor Connect', 2, true, false, false],
      ['Free', 6, false, true, false],
    ]);
  });

  it('treats a cancelled subscription as ending, not renewing', () => {
    const [line] = planLines(
      snap([ent({ autoRenew: true, cancelledAt: inDays(-1), validUntil: inDays(3) })]),
      NOW,
    );
    expect(line).toMatchObject({ renews: false, endingSoon: true });
  });
});

describe('Candidate Premium bought again while it runs', () => {
  const premium = (id: string, days: number) =>
    ent({
      id,
      planId: 'premium',
      planName: 'Candidate Premium',
      planCategory: 'CANDIDATE_PREMIUM',
      validUntil: inDays(days),
    });
  const both = [premium('first', 2), premium('second', 92)];

  it('is one plan ending when the last days do, with no warning in between', () => {
    const lines = planLines(snap(both), NOW);
    expect(lines.map((l) => [l.id, l.daysLeft, l.endingSoon])).toEqual([['second', 92, false]]);
    expect(followedBy(both[0], both)?.id).toBe('second');
    expect(followedBy(both[1], both)).toBeNull();
  });

  it('but an employer’s plan bought twice stays two, each with its own end', () => {
    const employer = both.map((e) => ({ ...e, planCategory: 'EMPLOYER_JOB_POST' }));
    expect(planLines(snap(employer), NOW)).toHaveLength(2);
  });
});

describe('attentionItems', () => {
  it('puts a failed renewal first, then an ended plan, plans ending soon, then credits', () => {
    const s = snap([
      ent({
        id: 'a',
        planName: 'CV Pro',
        validUntil: inDays(2),
        resources: [res('CV_UNLOCK', 30, 30), res('JOB_POST', 5, 4)],
      }),
      ent({
        id: 'b',
        planName: 'Candidate Premium',
        validUntil: inDays(1),
        resources: [res('BOOST_DAYS', 7, 7)],
      }),
    ]);
    const items = attentionItems({
      hasFailingRenewal: true,
      plans: planLines(s, NOW),
      rows: creditRows(s),
      nextExpiryAt: inDays(-0.01),
      now: NOW,
    });
    expect(items.map((i) => [i.kind, i.tone, i.text])).toEqual([
      [
        'renewal',
        'danger',
        'A renewal payment failed. Update your payment method to keep your plan.',
      ],
      ['expired', 'danger', 'A plan has ended.'],
      ['ending', 'warning', 'Candidate Premium ends in 1 day.'],
      ['ending', 'warning', 'CV Pro ends in 2 days.'],
      ['credit', 'warning', 'Only 1 job post left.'],
      ['credit', 'warning', 'No CV unlocks left.'],
    ]);
    // Boost days used up are no alarm
    expect(items.some((i) => i.text.includes('boost'))).toBe(false);
    expect(overallLevel(items)).toBe('danger');
  });

  it('is empty when all is well, and a renewing plan ending soon is no warning', () => {
    const s = snap([
      ent({ autoRenew: true, validUntil: inDays(1), resources: [res('VENDOR_LEAD', 30, 3)] }),
    ]);
    const items = attentionItems({
      hasFailingRenewal: false,
      plans: planLines(s, NOW),
      rows: creditRows(s),
      nextExpiryAt: s.nextExpiryAt,
      now: NOW,
    });
    expect(items).toEqual([]);
    expect(overallLevel(items)).toBe('ok');
  });

  it('warns, without danger, when only credits run low', () => {
    const s = snap([ent({ resources: [res('SEARCH_RESULT', 500, 450)] })]);
    const items = attentionItems({
      hasFailingRenewal: false,
      plans: planLines(s, NOW),
      rows: creditRows(s),
      nextExpiryAt: s.nextExpiryAt,
      now: NOW,
    });
    expect(items.map((i) => i.text)).toEqual(['Only 50 search results left.']);
    expect(overallLevel(items)).toBe('warning');
  });
});

describe('pickPrimaryEntitlement', () => {
  it('names an active plan ending last', () => {
    const picked = pickPrimaryEntitlement([
      ent({ id: 'a', status: 'ACTIVE', validUntil: inDays(5) }),
      ent({ id: 'b', status: 'GRACE', validUntil: inDays(40) }),
      ent({ id: 'c', status: 'ACTIVE', validUntil: inDays(25) }),
    ]);
    expect(picked?.id).toBe('c');
    expect(pickPrimaryEntitlement([])).toBeNull();
  });
});
