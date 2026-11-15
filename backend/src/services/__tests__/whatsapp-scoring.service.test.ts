/**
 * Lead scoring: which events a rule scores.
 */
jest.mock('../../config/prisma', () => ({ prisma: {} }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../utils/whatsapp-realtime', () => ({ emitWa: jest.fn() }));
jest.mock('../whatsapp-settings.service', () => ({ getWaSettings: jest.fn() }));
jest.mock('../whatsapp-contact-events', () => ({ contactEvent: jest.fn() }));

import { scoreRuleMatches } from '../whatsapp-scoring.service';

const rule = (event: string, match: Record<string, string | number> | null = null) => ({
  event,
  match,
});

describe('scoreRuleMatches', () => {
  it('scores every event of its kind when it has no match', () => {
    expect(scoreRuleMatches(rule('order_placed'), 'order_placed', {})).toBe(true);
    expect(scoreRuleMatches(rule('order_placed'), 'link_clicked', {})).toBe(false);
  });

  it('matches words in a message, in any case', () => {
    const r = rule('message_received', { text: 'price' });
    expect(scoreRuleMatches(r, 'message_received', { text: 'What is the PRICE?' })).toBe(true);
    expect(scoreRuleMatches(r, 'message_received', { text: 'hello' })).toBe(false);
    expect(scoreRuleMatches(r, 'message_received', { type: 'IMAGE' })).toBe(false);
  });

  it('matches a link, a form, a tag and a stage', () => {
    expect(
      scoreRuleMatches(rule('link_clicked', { linkId: 'l1' }), 'link_clicked', { linkId: 'l1' })
    ).toBe(true);
    expect(
      scoreRuleMatches(rule('link_clicked', { linkId: 'l1' }), 'link_clicked', { linkId: 'l2' })
    ).toBe(false);
    expect(
      scoreRuleMatches(rule('flow_submitted', { flowId: 'f' }), 'flow_submitted', { flowId: 'f' })
    ).toBe(true);
    expect(scoreRuleMatches(rule('tag_added', { tag: 'VIP' }), 'tag_added', { tag: 'vip' })).toBe(
      true
    );
    expect(
      scoreRuleMatches(rule('lifecycle_changed', { stage: 'customer' }), 'lifecycle_changed', {
        stage: 'lead',
      })
    ).toBe(false);
  });

  it('matches a field and, when given, its value', () => {
    const r = rule('field_changed', { key: 'plan', value: 'gold' });
    expect(scoreRuleMatches(r, 'field_changed', { key: 'plan', value: 'Gold' })).toBe(true);
    expect(scoreRuleMatches(r, 'field_changed', { key: 'plan', value: 'silver' })).toBe(false);
    expect(
      scoreRuleMatches(rule('field_changed', { key: 'plan' }), 'field_changed', {
        key: 'plan',
        value: 1,
      })
    ).toBe(true);
  });

  it('matches a rating range', () => {
    const low = rule('rated', { maxScore: 2 });
    expect(scoreRuleMatches(low, 'rated', { score: 1 })).toBe(true);
    expect(scoreRuleMatches(low, 'rated', { score: 4 })).toBe(false);
    expect(scoreRuleMatches(rule('rated', { minScore: 4 }), 'rated', { score: 5 })).toBe(true);
  });
});
