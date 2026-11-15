/**
 * Tests for routing and SLAs (src/services/whatsapp-routing.service.ts): which
 * rule takes a chat, which agent gets it, and where a wait stands against its
 * target. These decide who a customer talks to and when a manager is told.
 */

jest.mock('../../config/prisma', () => ({ prisma: {} }));
jest.mock('../../config/redis', () => ({ redis: {} }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../utils/whatsapp-realtime', () => ({ emitWa: jest.fn() }));
jest.mock('../whatsapp-conversation.service', () => ({
  listAssignableAgents: jest.fn(),
  notifyAssigned: jest.fn(),
}));
jest.mock('../whatsapp-settings.service', () => ({ getWaSettings: jest.fn() }));
jest.mock('../whatsapp-botflow.service', () => ({ readFlowState: jest.fn() }));
jest.mock('../whatsapp-routing-alerts', () => ({ sendRoutingAlert: jest.fn() }));

import {
  escalationKeys,
  pickAgent,
  ruleMatches,
  slaState,
  slaTargetMinutes,
  type Candidate,
} from '../whatsapp-routing.service';

const agent = (key: string, extra: Partial<Candidate> = {}): Candidate => ({
  id: `a-${key}`,
  key,
  name: key,
  status: 'ONLINE',
  isActive: true,
  maxOpenChats: 0,
  lastAssignedAt: null,
  languages: [],
  openChats: 0,
  ...extra,
});

describe('ruleMatches', () => {
  const chat = { labels: ['Billing', 'vip'], language: 'hi', channelId: 'ch1' };

  it('matches on any of its labels, its languages and its numbers; empty lists match anything', () => {
    expect(
      ruleMatches({ matchLabels: ['billing'], matchLanguages: [], matchChannelIds: [] }, chat)
    ).toBe(true);
    expect(
      ruleMatches({ matchLabels: [], matchLanguages: ['hi', 'mr'], matchChannelIds: [] }, chat)
    ).toBe(true);
    expect(ruleMatches({ matchLabels: [], matchLanguages: [], matchChannelIds: [] }, chat)).toBe(
      true
    );
  });

  it('needs every list it sets to match', () => {
    expect(
      ruleMatches({ matchLabels: ['billing'], matchLanguages: ['ta'], matchChannelIds: [] }, chat)
    ).toBe(false);
    expect(
      ruleMatches({ matchLabels: [], matchLanguages: ['hi'], matchChannelIds: ['ch2'] }, chat)
    ).toBe(false);
    expect(
      ruleMatches(
        { matchLabels: [], matchLanguages: ['hi'], matchChannelIds: [] },
        { ...chat, language: null }
      )
    ).toBe(false);
  });
});

describe('pickAgent', () => {
  const t = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000);

  it('round-robin gives the chat to whoever had one longest ago', () => {
    const picked = pickAgent(
      [agent('asha', { lastAssignedAt: t(1) }), agent('ravi', { lastAssignedAt: t(30) })],
      'round_robin',
      { onlineOnly: true, language: null }
    );
    expect(picked?.key).toBe('ravi');
  });

  it('least busy gives it to whoever holds the fewest open chats', () => {
    const picked = pickAgent(
      [agent('asha', { openChats: 1 }), agent('ravi', { openChats: 4, lastAssignedAt: t(60) })],
      'least_busy',
      { onlineOnly: true, language: null }
    );
    expect(picked?.key).toBe('asha');
  });

  it('passes by anyone away, inactive, at their cap or excluded', () => {
    const candidates = [
      agent('away', { status: 'AWAY' }),
      agent('off', { isActive: false }),
      agent('full', { maxOpenChats: 3, openChats: 3 }),
      agent('breached'),
    ];
    expect(
      pickAgent(candidates, 'round_robin', {
        onlineOnly: true,
        language: null,
        exclude: ['breached'],
      })
    ).toBeNull();
    // Away agents take chats too when online is not required
    expect(pickAgent(candidates, 'round_robin', { onlineOnly: false, language: null })?.key).toBe(
      'away'
    );
  });

  it("prefers agents who speak the chat's language, without needing one", () => {
    const candidates = [agent('asha', { languages: ['en'] }), agent('ravi', { languages: ['hi'] })];
    expect(pickAgent(candidates, 'round_robin', { onlineOnly: true, language: 'hi' })?.key).toBe(
      'ravi'
    );
    expect(pickAgent(candidates, 'round_robin', { onlineOnly: true, language: 'ta' })?.key).toBe(
      'asha'
    );
  });
});

describe('SLAs', () => {
  it('warns at the share of the target, and breaches at the target', () => {
    expect(slaState(7 * 60, 10 * 60, 80)).toBe('ok');
    expect(slaState(8 * 60, 10 * 60, 80)).toBe('warn');
    expect(slaState(10 * 60, 10 * 60, 80)).toBe('breach');
    expect(slaState(100, 0, 80)).toBe('ok');
  });

  it('uses the first-reply target until the chat is answered, and again once it reopens', () => {
    const settings = { slaFirstResponseMinutes: 5, slaNextResponseMinutes: 15 };
    expect(slaTargetMinutes({ firstResponseAt: null, reopenedAt: null }, settings)).toBe(5);
    expect(
      slaTargetMinutes({ firstResponseAt: new Date(2026, 0, 2), reopenedAt: null }, settings)
    ).toBe(15);
    expect(
      slaTargetMinutes(
        { firstResponseAt: new Date(2026, 0, 2), reopenedAt: new Date(2026, 0, 3) },
        settings
      )
    ).toBe(5);
  });
});

describe('escalationKeys', () => {
  const a = (key: string, isManager: boolean, isActive = true) => ({ key, isManager, isActive });
  it('tells the managers', () => {
    expect(escalationKeys([a('ravi', true), a('asha', false), a('old', true, false)])).toEqual([
      'ravi',
    ]);
  });
  it('tells every active agent when nobody is a manager, never no one', () => {
    expect(escalationKeys([a('ravi', false), a('asha', false), a('old', false, false)])).toEqual([
      'ravi',
      'asha',
    ]);
    expect(escalationKeys([])).toEqual([]);
  });
});
