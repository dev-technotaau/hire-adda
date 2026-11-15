/**
 * Automations: which events fire a trigger, and the tokens a step's text reads.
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
jest.mock('../whatsapp-settings.service', () => ({ getWaSettings: jest.fn() }));
jest.mock('../whatsapp-contact-events', () => ({
  contactEvent: jest.fn(),
  announceAttributeChanges: jest.fn(),
  announceTagChanges: jest.fn(),
  MAX_EVENT_DEPTH: 3,
  WA_CONTACT_EVENTS: ['message_received', 'tag_added', 'score_changed', 'flow_submitted'],
}));
jest.mock('../whatsapp-contact-fields.service', () => ({ normaliseAttributes: jest.fn() }));
jest.mock('../whatsapp-automation-alerts', () => ({ notifyAutomationStaff: jest.fn() }));
jest.mock('../whatsapp-staff-alerts', () => ({ alertAutomationNotice: jest.fn() }));

import { fillTokens, notifyTargets, triggerMatches } from '../whatsapp-automation.service';

const auto = (trigger: string, triggerConfig: Record<string, unknown> | null = null) => ({
  trigger,
  triggerConfig: triggerConfig as never,
});

describe('triggerMatches', () => {
  it('fires on its own event only', () => {
    expect(triggerMatches(auto('tag_added'), 'tag_added', { tag: 'vip' })).toBe(true);
    expect(triggerMatches(auto('tag_added'), 'message_received', {})).toBe(false);
  });

  it('matches what the trigger names: a tag, words in a message, a form', () => {
    expect(triggerMatches(auto('tag_added', { tag: 'vip' }), 'tag_added', { tag: 'VIP' })).toBe(
      true
    );
    expect(triggerMatches(auto('tag_added', { tag: 'vip' }), 'tag_added', { tag: 'gold' })).toBe(
      false
    );
    expect(
      triggerMatches(auto('message_received', { text: 'refund' }), 'message_received', {
        text: 'I want a REFUND please',
      })
    ).toBe(true);
    expect(
      triggerMatches(auto('flow_submitted', { flowId: 'f1' }), 'flow_submitted', { flowId: 'f2' })
    ).toBe(false);
  });

  it('fires once when a score crosses a mark, not while it stays above', () => {
    const a = auto('score_changed', { reaches: 50 });
    expect(triggerMatches(a, 'score_changed', { from: 45, score: 55 })).toBe(true);
    expect(triggerMatches(a, 'score_changed', { from: 55, score: 60 })).toBe(false);
    expect(triggerMatches(a, 'score_changed', { from: 30, score: 40 })).toBe(false);
  });
});

describe('fillTokens', () => {
  const contact = {
    name: null,
    profileName: 'Asha',
    phone: '+919800000000',
    attributes: { city: 'Pune', plan: 'Gold' },
    score: 42,
  };

  it('reads the contact, its fields, the answers and what they wrote', () => {
    expect(
      fillTokens(
        'Hi {{name}} from {{attr.city}} ({{score}}): {{answers.size}} / {{text}}',
        contact,
        { answers: { size: 'M' }, text: 'hello' }
      )
    ).toBe('Hi Asha from Pune (42): M / hello');
  });

  it('uses the fallback when a value is missing', () => {
    expect(fillTokens('Hi {{attr.company|there}}', contact, {})).toBe('Hi there');
    expect(fillTokens('Plan: {{ attr.plan }}', contact, {})).toBe('Plan: Gold');
  });
});

describe('notifyTargets', () => {
  const { prisma } = jest.requireMock('../../config/prisma') as {
    prisma: Record<string, unknown>;
  };
  beforeEach(() => {
    prisma.waAgent = {
      findMany: jest.fn(async () => [
        { key: 'ravi', skills: ['Sales'] },
        { key: 'asha', skills: ['support'] },
      ]),
    };
  });

  it('tells a team: the agents with that skill', async () => {
    expect(await notifyTargets('skill:sales', null)).toEqual(['ravi']);
  });

  it('tells every agent, or one by key', async () => {
    expect(await notifyTargets('everyone', null)).toEqual(['ravi', 'asha']);
    expect(await notifyTargets('asha', null)).toEqual(['asha']);
  });
});
