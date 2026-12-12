/**
 * The website's AI agent events, taken in (agent-traffic/ingest.ts, 11 Dec
 * 2026): each event checked on its own, texts cut, a question's contact
 * details hidden, a far-off time replaced by when it arrived.
 */
const createMany = jest.fn();
jest.mock('../../config/prisma', () => ({
  prisma: { agentEvent: { createMany: (...a: unknown[]) => createMany(...a) } },
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { agentEventsBatchSchema, eventTime, ingestAgentEvents, rowOf } from '../ingest';

const NOW = new Date('2026-12-11T10:00:00.000Z');

const search = (extra: Record<string, unknown> = {}) => ({
  at: '2026-12-11T09:59:50.000Z',
  channel: 'search',
  door: 'well_known',
  method: 'GET',
  outcome: 'answered',
  status: 200,
  agent: 'ChatGPT-User',
  agentKind: 'ai_assistant',
  userAgent: 'Mozilla/5.0 AppleWebKit/537.36; compatible; ChatGPT-User/1.0',
  question: 'python developer in pune',
  format: 'markdown',
  types: ['jobs', 'companies'],
  limit: 10,
  results: 10,
  resultKinds: { job: 8, landing: 2 },
  cache: 'MISS',
  durationMs: 182,
  ...extra,
});

beforeEach(() => {
  createMany.mockReset();
  createMany.mockResolvedValue({ count: 0 });
});

describe('rowOf', () => {
  it('keeps a search question as its row', () => {
    const row = rowOf(search(), NOW);
    expect(row).toMatchObject({
      at: new Date('2026-12-11T09:59:50.000Z'),
      channel: 'search',
      door: 'well_known',
      outcome: 'answered',
      agent: 'ChatGPT-User',
      agentKind: 'ai_assistant',
      question: 'python developer in pune',
      types: ['jobs', 'companies'],
      limit: 10,
      results: 10,
      resultKinds: { job: 8, landing: 2 },
      cache: 'MISS',
      durationMs: 182,
    });
  });

  it('never keeps a phone number or an email in a question', () => {
    const row = rowOf(
      search({ question: 'jobs for me 98765 43210 or rahul.sharma@example.com in pune' }),
      NOW
    );
    expect(row?.question).not.toMatch(/98765|43210|rahul\.sharma|example\.com/);
    expect(row?.question).toContain('[contact hidden]');
  });

  it('keeps a page without its query, and cuts long texts to their columns', () => {
    const row = rowOf(
      {
        channel: 'markdown',
        door: 'accept',
        outcome: 'rendered',
        agent: 'ClaudeBot',
        agentKind: 'ai_training',
        path: '/jobs?q=someone+private&utm_source=x',
        userAgent: `ClaudeBot/1.0 ${'x'.repeat(400)}`,
        htmlBytes: 250_000,
        markdownBytes: 9_000,
        tokens: 2_250,
      },
      NOW
    );
    expect(row?.path).toBe('/jobs');
    expect(row?.userAgent).toHaveLength(300);
    expect(row?.types).toEqual([]);
    expect(row?.htmlBytes).toBe(250_000);
  });

  it('leaves out what is not in the catalog', () => {
    expect(rowOf(search({ channel: 'email' }), NOW)).toBeNull();
    // An outcome of another channel
    expect(rowOf(search({ outcome: 'rendered' }), NOW)).toBeNull();
    expect(rowOf(search({ agentKind: 'robot' }), NOW)).toBeNull();
    expect(rowOf(search({ outcome: 'DROP TABLE' }), NOW)).toBeNull();
    expect(rowOf(search({ resultKinds: { 'Not a kind': 2 } }), NOW)).toBeNull();
    expect(rowOf(null, NOW)).toBeNull();
    expect(rowOf('event', NOW)).toBeNull();
  });

  it('keeps numbers in range', () => {
    const row = rowOf(search({ limit: 5000, results: -3, durationMs: 9.6, status: 42 }), NOW);
    expect(row).toMatchObject({ limit: 999, results: 0, durationMs: 10, status: 100 });
  });
});

describe('eventTime', () => {
  it('keeps the time sent, unless it is far off', () => {
    expect(eventTime('2026-12-11T09:00:00.000Z', NOW)).toEqual(
      new Date('2026-12-11T09:00:00.000Z')
    );
    // Two days late, or in the future: the time it arrived
    expect(eventTime('2026-12-09T09:00:00.000Z', NOW)).toEqual(NOW);
    expect(eventTime('2026-12-11T10:05:00.000Z', NOW)).toEqual(NOW);
    expect(eventTime('not a date', NOW)).toEqual(NOW);
    expect(eventTime(null, NOW)).toEqual(NOW);
  });
});

describe('ingestAgentEvents', () => {
  it('keeps what fits and counts what does not, in one insert', async () => {
    const result = await ingestAgentEvents([search(), { channel: 'nope' }, search()], NOW);
    expect(result).toEqual({ accepted: 2, rejected: 1 });
    expect(createMany).toHaveBeenCalledTimes(1);
    expect((createMany.mock.calls[0][0] as { data: unknown[] }).data).toHaveLength(2);
  });

  it('writes nothing when nothing fits', async () => {
    expect(await ingestAgentEvents([{}, 3], NOW)).toEqual({ accepted: 0, rejected: 2 });
    expect(createMany).not.toHaveBeenCalled();
  });
});

describe('agentEventsBatchSchema', () => {
  it('takes 1 to 200 events', () => {
    expect(agentEventsBatchSchema.safeParse({ events: [] }).success).toBe(false);
    expect(agentEventsBatchSchema.safeParse({ events: [{}] }).success).toBe(true);
    expect(agentEventsBatchSchema.safeParse({ events: Array(201).fill({}) }).success).toBe(false);
  });
});
