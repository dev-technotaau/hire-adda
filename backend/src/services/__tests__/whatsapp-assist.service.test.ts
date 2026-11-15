/**
 * The free assistant: its word handling, how sure an FAQ match is, intent and
 * mood from word lists (English, Hindi, Hinglish, emoji), the handoff summary,
 * and the intent tag on the contact.
 */
const mockPrisma = {
  waSettings: { findUnique: jest.fn() },
  waConversation: { update: jest.fn() },
  waContact: { findUnique: jest.fn(), update: jest.fn() },
};
const mockAnnounce = jest.fn();
jest.mock('../../config/prisma', () => ({ prisma: mockPrisma }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { warn: jest.fn(), debug: jest.fn(), info: jest.fn(), error: jest.fn() },
}));
jest.mock('../whatsapp-contact-events', () => ({
  announceTagChanges: (...a: unknown[]) => mockAnnounce(...a),
}));

import {
  analyseInbound,
  asksForPerson,
  buildIndex,
  confidentFaq,
  detectIntent,
  detectSentiment,
  intentsWith,
  looksLikeQuestion,
  search,
  summarise,
  tokens,
} from '../whatsapp-assist.service';

const index = buildIndex([
  {
    id: 'f-price',
    kind: 'faq',
    title: 'What does the premium plan cost?',
    text: 'Premium is ₹999 a month.',
    rich: false,
  },
  {
    id: 'f-apply',
    kind: 'faq',
    title: 'How do I apply for jobs?',
    text: 'Open a job and tap Apply.',
    rich: false,
  },
  {
    id: 'f-refund',
    kind: 'faq',
    title: 'How do refunds work?',
    text: 'Refunds reach your account in 5-7 days.',
    rich: false,
  },
  {
    id: 'c-hours',
    kind: 'canned',
    title: 'Office hours',
    text: 'We are open 10am to 7pm, Monday to Saturday.',
    rich: false,
  },
]);

beforeEach(() => {
  for (const model of Object.values(mockPrisma)) {
    for (const fn of Object.values(model)) (fn as jest.Mock).mockReset();
  }
  mockAnnounce.mockReset();
});

describe('tokens', () => {
  it('drops filler words in English and Hinglish, stems and folds synonyms', () => {
    expect(tokens('Hi sir, can you please tell me the fees?')).toEqual(['price']);
    expect(tokens('mujhe naukri chahiye')).toEqual(['job']);
    expect(tokens('I booked two slots')).toEqual(['book', 'slot']);
  });
});

describe('FAQ matching', () => {
  it('is sure of an FAQ the question clearly matches', () => {
    const best = confidentFaq(index, 'price of the premium plan?', 0.7);
    expect(best?.doc.id).toBe('f-price');
    expect(best?.confidence).toBeGreaterThan(0.9);
  });

  it('finds the FAQ in other words, and stays quiet on a loose overlap', () => {
    expect(confidentFaq(index, 'how can i apply for a job', 0.7)?.doc.id).toBe('f-apply');
    expect(
      confidentFaq(index, 'my payment failed and I want my money, refund please', 0.7)
    ).toBeNull();
    expect(confidentFaq(index, 'hello', 0.7)).toBeNull();
  });

  it('offers saved replies as suggestions too', () => {
    expect(search(index, 'what are your timings')[0]?.doc.id).toBe('c-hours');
  });
});

describe('intent', () => {
  it('reads what a message is about, the more specific first', () => {
    expect(detectIntent('Hi, what is the price of premium?')?.key).toBe('pricing');
    expect(detectIntent('Worst service, I want a refund now')?.key).toBe('complaint');
    expect(detectIntent('mera paisa wapas karo')?.key).toBe('refund');
    expect(detectIntent('मुझे नौकरी चाहिए')?.key).toBe('jobs');
    expect(detectIntent('ok')).toBeNull();
  });

  it("takes the operator's own intents and keywords", () => {
    const intents = intentsWith([
      { key: 'franchise', label: 'Franchise', keywords: ['franchise', 'dealership'] },
      { key: 'pricing', keywords: ['quotation'] },
    ]);
    expect(detectIntent('Do you offer a dealership?', intents)).toEqual({
      key: 'franchise',
      label: 'Franchise',
    });
    expect(detectIntent('send me a quotation', intents)?.key).toBe('pricing');
  });
});

describe('asking for a person', () => {
  it('hears a request for a person in English, Hinglish and Hindi', () => {
    for (const text of [
      'Can I talk to someone please?',
      'I want to speak with a human',
      'connect me to an agent',
      'agent',
      'Human please',
      'customer care number?',
      'please call me back',
      'mujhe kisi se baat karni hai',
      'agent se baat karao',
      'किसी से बात करनी है',
    ]) {
      expect([text, asksForPerson(text)]).toEqual([text, true]);
    }
  });

  it('does not mistake a question about jobs for one', () => {
    for (const text of [
      'Do you have sales agent jobs in Pune?',
      'I am a manager with 5 years experience',
      'ok talk to you later',
      'thanks',
      '',
    ]) {
      expect([text, asksForPerson(text)]).toEqual([text, false]);
    }
  });
});

describe('looksLikeQuestion', () => {
  it('reads a question by its mark or its first word, in English, Hinglish and Hindi', () => {
    expect(looksLikeQuestion('price for premium?')).toBe(true);
    expect(looksLikeQuestion('How do I reset my password')).toBe(true);
    expect(looksLikeQuestion('salary kitni hai')).toBe(true);
    expect(looksLikeQuestion('नौकरी कब मिलेगी')).toBe(true);
    expect(looksLikeQuestion('ok thanks')).toBe(false);
    expect(looksLikeQuestion('I applied yesterday')).toBe(false);
  });
});

describe('mood', () => {
  it('reads the mood, with negation either side and emoji', () => {
    expect(detectSentiment('Very good service, thanks!').label).toBe('positive');
    expect(detectSentiment('This is not good at all').label).toBe('negative');
    expect(detectSentiment('service accha nahi hai').label).toBe('negative');
    expect(detectSentiment('bahut bekar 😡').label).toBe('negative');
    expect(detectSentiment('When does the office open?')).toEqual({ label: 'neutral', score: 0 });
  });
});

describe('summarise', () => {
  it('says what they want, their mood, what they said and our last reply', () => {
    const at = new Date('2026-11-15T10:00:00Z');
    const lines = summarise(
      [
        { direction: 'INBOUND', text: 'hi', createdAt: at },
        { direction: 'OUTBOUND', text: 'Hello! How can we help?', createdAt: at },
        { direction: 'INBOUND', text: 'My refund for order 1182 has not come', createdAt: at },
        { direction: 'INBOUND', text: 'When will the refund reach my account?', createdAt: at },
      ],
      { name: 'Asha', intent: { label: 'Refund or cancellation' }, mood: 'negative' }
    );
    expect(lines[0]).toBe('Customer: Asha');
    expect(lines).toContain('Wants: Refund or cancellation');
    expect(lines).toContain('Mood: upset');
    expect(lines).toContain('Said: “When will the refund reach my account?”');
    expect(lines[lines.length - 1]).toBe('Last from us: “Hello! How can we help?”');
  });
});

describe('analyseInbound', () => {
  it("records the chat's intent and mood, and tags the contact when asked", async () => {
    mockPrisma.waSettings.findUnique.mockResolvedValue({
      assistIntents: null,
      assistAutoTag: true,
    });
    mockPrisma.waConversation.update.mockResolvedValue({});
    mockPrisma.waContact.findUnique.mockResolvedValue({ tags: ['vip'] });
    mockPrisma.waContact.update.mockResolvedValue({});
    await analyseInbound({
      conversationId: 'conv-1',
      contactId: 'c-1',
      text: 'Worst service ever',
    });
    expect(mockPrisma.waConversation.update.mock.calls[0][0].data).toMatchObject({
      intent: 'complaint',
      sentiment: 'negative',
    });
    expect(mockPrisma.waContact.update.mock.calls[0][0].data).toEqual({
      tags: ['vip', 'intent:complaint'],
    });
    expect(mockAnnounce.mock.calls[0]).toEqual(['c-1', ['vip'], ['vip', 'intent:complaint']]);
  });

  it('keeps what the chat was about when the customer only says thanks', async () => {
    mockPrisma.waSettings.findUnique.mockResolvedValue({
      assistIntents: null,
      assistAutoTag: true,
    });
    mockPrisma.waConversation.update.mockResolvedValue({});
    await analyseInbound({ conversationId: 'conv-1', contactId: 'c-1', text: 'thank you' });
    expect(mockPrisma.waConversation.update.mock.calls[0][0].data.intent).toBeUndefined();
    expect(mockPrisma.waContact.update).not.toHaveBeenCalled();
  });
});
