/**
 * Bot flow condition steps: which rules hold, which branch is taken, and the
 * parts of an API answer a step keeps.
 */
jest.mock('../../config/prisma', () => ({ prisma: {} }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../utils/whatsapp-realtime', () => ({
  emitWa: jest.fn(),
  emitWaToOperator: jest.fn(),
}));
jest.mock('../whatsapp-agents', () => ({ isAssignableAgent: jest.fn() }));
jest.mock('../whatsapp-auto-media.service', () => ({
  assertAutoMediaUsable: jest.fn(),
  syncAutoMediaOwner: jest.fn(),
  releaseAutoMediaOwner: jest.fn(),
}));

import {
  pickBranch,
  readApiConfig,
  readPath,
  ruleHolds,
  stepBranches,
  type BranchContext,
} from '../whatsapp-botflow.service';

const ctx: BranchContext = {
  slots: { size: 'M', budget: '1,500' },
  tags: ['VIP', 'mumbai'],
  labels: ['billing'],
  attributes: { city: 'Pune', renews: '2026-12-01', lifecycle: 'customer' },
  score: 42,
  open: true,
};

describe('ruleHolds', () => {
  it('reads answers, fields, tags, labels, the score, the stage and the hours', () => {
    expect(ruleHolds({ subject: 'slot:size', operator: 'equals', value: 'm' }, ctx)).toBe(true);
    expect(ruleHolds({ subject: 'slot:budget', operator: 'gte', value: '1000' }, ctx)).toBe(true);
    expect(ruleHolds({ subject: 'attr:city', operator: 'in', value: 'Delhi, Pune' }, ctx)).toBe(
      true
    );
    expect(ruleHolds({ subject: 'attr:renews', operator: 'lt', value: '2027-01-01' }, ctx)).toBe(
      true
    );
    expect(ruleHolds({ subject: 'tag', operator: 'has', value: 'vip' }, ctx)).toBe(true);
    expect(ruleHolds({ subject: 'tag', operator: 'notHas', value: 'gold' }, ctx)).toBe(true);
    expect(ruleHolds({ subject: 'label', operator: 'has', value: 'billing' }, ctx)).toBe(true);
    expect(ruleHolds({ subject: 'score', operator: 'gt', value: '50' }, ctx)).toBe(false);
    expect(ruleHolds({ subject: 'stage', operator: 'equals', value: 'customer' }, ctx)).toBe(true);
    expect(ruleHolds({ subject: 'business_hours', operator: 'isFalse' }, ctx)).toBe(false);
    expect(ruleHolds({ subject: 'slot:missing', operator: 'notExists' }, ctx)).toBe(true);
  });

  it('reads the time of day, a window across midnight too, and the day of the week', () => {
    // 10:30 on a Saturday
    const at = { ...ctx, minutes: 10 * 60 + 30, weekday: 6 };
    expect(ruleHolds({ subject: 'time', operator: 'between', value: '09:00-18:00' }, at)).toBe(
      true
    );
    expect(ruleHolds({ subject: 'time', operator: 'notBetween', value: '09:00-18:00' }, at)).toBe(
      false
    );
    expect(ruleHolds({ subject: 'time', operator: 'between', value: '22:00-06:00' }, at)).toBe(
      false
    );
    expect(
      ruleHolds(
        { subject: 'time', operator: 'between', value: '22:00-06:00' },
        { ...at, minutes: 60 }
      )
    ).toBe(true);
    expect(ruleHolds({ subject: 'weekday', operator: 'in', value: 'sat,sun' }, at)).toBe(true);
    expect(
      ruleHolds({ subject: 'weekday', operator: 'notIn', value: 'Saturday, Sunday' }, at)
    ).toBe(false);
    // Without the clock, or with a malformed window, the rule does not hold
    expect(ruleHolds({ subject: 'time', operator: 'between', value: '09:00-18:00' }, ctx)).toBe(
      false
    );
    expect(ruleHolds({ subject: 'time', operator: 'between', value: '9 to 6' }, at)).toBe(false);
  });
});

describe('pickBranch', () => {
  it('takes the first branch whose rules hold, else none', () => {
    const branches = [
      {
        op: 'and' as const,
        rules: [{ subject: 'score', operator: 'gte', value: '80' }],
        next: 'hot',
      },
      {
        op: 'or' as const,
        rules: [
          { subject: 'tag', operator: 'has', value: 'gold' },
          { subject: 'attr:city', operator: 'equals', value: 'Pune' },
        ],
        next: 'pune',
      },
    ];
    expect(pickBranch(branches, ctx)).toBe('pune');
    expect(pickBranch(branches.slice(0, 1), ctx)).toBeNull();
  });

  it('reads stored branches defensively', () => {
    expect(
      stepBranches({
        branches: [{ rules: [{ subject: 'tag', value: 'x' }], next: 'a' }, null, { next: 'b' }],
      })
    ).toEqual([
      {
        label: undefined,
        op: 'and',
        rules: [{ subject: 'tag', operator: 'equals', value: 'x' }],
        next: 'a',
      },
    ]);
  });
});

describe('API answers', () => {
  it('reads a value by its path, into arrays too', () => {
    const answer = { data: { status: 'shipped', items: [{ name: 'Shoes' }] } };
    expect(readPath(answer, 'data.status')).toBe('shipped');
    expect(readPath(answer, 'data.items.0.name')).toBe('Shoes');
    expect(readPath(answer, 'data.nope.x')).toBeUndefined();
  });

  it('reads a stored request, defaulting the method', () => {
    expect(
      readApiConfig({ url: 'https://api.example.com/x', map: [{ path: 'a', slot: 'b' }] })
    ).toEqual({
      method: 'GET',
      url: 'https://api.example.com/x',
      headers: [],
      body: undefined,
      map: [{ path: 'a', slot: 'b' }],
      timeoutMs: undefined,
    });
    expect(readApiConfig({ method: 'POST' })).toBeNull();
  });
});
