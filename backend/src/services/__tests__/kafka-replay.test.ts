/**
 * Replaying events (services/kafka-replay.service.ts). The store keeps a copy
 * of each published event except searches (23 Nov 2026): analytics a replay
 * can't use, which had grown to 97% of the table. A replay counts what it
 * publishes, and says when the event server took nothing (24 Dec 2026).
 */
const kafkaEvent = {
  create: jest.fn(),
  findMany: jest.fn(),
  count: jest.fn(),
  groupBy: jest.fn(),
  aggregate: jest.fn(),
};
const kafkaDlqMessage = {
  findUnique: jest.fn(),
  findMany: jest.fn(),
  update: jest.fn(),
  deleteMany: jest.fn(),
  count: jest.fn(),
};
const sendEvent = jest.fn();

jest.mock('../../config/prisma', () => ({
  prisma: {
    kafkaEvent,
    kafkaDlqMessage,
    $transaction: (queries: Array<Promise<unknown>>) => Promise.all(queries),
  },
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../kafka/producer', () => ({ sendEvent: (...a: unknown[]) => sendEvent(...a) }));

import { kafkaReplayService } from '../kafka-replay.service';

const FROM = new Date('2026-12-01T00:00:00Z');
const TO = new Date('2026-12-02T00:00:00Z');
const event = (id: string, eventType = 'job.updated') => ({
  id,
  eventType,
  key: 'k',
  data: JSON.stringify({ jobId: 'j1' }),
});

beforeEach(() => {
  jest.resetAllMocks();
  sendEvent.mockResolvedValue(true);
});

describe('what is kept', () => {
  it('does not keep a search', async () => {
    await kafkaReplayService.storeEvent('search.performed', 'browse', { resultCount: 3 });
    expect(kafkaEvent.create).not.toHaveBeenCalled();
  });

  it('keeps the events a replay needs', async () => {
    kafkaEvent.create.mockResolvedValue({});
    await kafkaReplayService.storeEvent('user.registered', 'user-1', { userId: 'user-1' });
    expect(kafkaEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ eventType: 'user.registered', key: 'user-1' }),
    });
  });
});

describe('a replay', () => {
  it('counts first, by kind', async () => {
    kafkaEvent.groupBy.mockResolvedValue([
      { eventType: 'user.login', _count: { _all: 4 } },
      { eventType: 'job.closed', _count: { _all: 1 } },
    ]);
    expect(await kafkaReplayService.replayPreview(FROM, TO, ['user.login', 'job.closed'])).toEqual({
      total: 5,
      limit: 1000,
      kinds: [
        { eventType: 'user.login', count: 4 },
        { eventType: 'job.closed', count: 1 },
      ],
    });
    expect(kafkaEvent.groupBy.mock.calls[0][0].where).toEqual({
      publishedAt: { gte: FROM, lte: TO },
      eventType: { in: ['user.login', 'job.closed'] },
    });
  });

  it('says how many went, failed and were left', async () => {
    kafkaEvent.findMany.mockResolvedValue([event('1'), event('2'), { ...event('3'), data: '{' }]);
    kafkaEvent.count.mockResolvedValue(10);
    expect(await kafkaReplayService.replayEvents(FROM, TO)).toEqual({
      replayed: 2,
      errors: 1,
      left: 7,
    });
    // Its webhooks went the first time
    expect(sendEvent.mock.calls[0][3]).toEqual({ skipWebhooks: true });
  });

  it('is refused, not reported as done, when the event server takes nothing', async () => {
    sendEvent.mockResolvedValue(false);
    kafkaEvent.findMany.mockResolvedValue([event('1'), event('2'), event('3'), event('4')]);
    kafkaEvent.count.mockResolvedValue(4);
    await expect(kafkaReplayService.replayEvents(FROM, TO)).rejects.toMatchObject({
      statusCode: 503,
    });
    // It doesn't try the rest one by one
    expect(sendEvent).toHaveBeenCalledTimes(3);
  });
});

describe('an event that failed', () => {
  const failed = (value: unknown, more = {}) =>
    kafkaDlqMessage.findUnique.mockResolvedValue({
      id: 'd1',
      replayed: false,
      originalValue: typeof value === 'string' ? value : JSON.stringify(value),
      ...more,
    });

  it('is marked replayed only once it went out', async () => {
    failed({ eventType: 'job.updated', jobId: 'j1' });
    sendEvent.mockResolvedValue(false);
    await expect(kafkaReplayService.replayDlqMessage('d1')).rejects.toMatchObject({
      statusCode: 503,
    });
    expect(kafkaDlqMessage.update).not.toHaveBeenCalled();
    sendEvent.mockResolvedValue(true);
    await kafkaReplayService.replayDlqMessage('d1');
    expect(sendEvent).toHaveBeenLastCalledWith('job.updated', 'j1', expect.anything(), {
      skipWebhooks: true,
    });
    expect(kafkaDlqMessage.update).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['gone', () => kafkaDlqMessage.findUnique.mockResolvedValue(null), 404],
    ['replayed already', () => failed({ eventType: 'job.updated' }, { replayed: true }), 409],
    ['of a kind nobody knows', () => failed({ eventType: 'old.thing' }), 422],
    ['not readable', () => failed('{'), 422],
  ])('is refused in words when %s', async (_what, given, statusCode) => {
    given();
    await expect(kafkaReplayService.replayDlqMessage('d1')).rejects.toMatchObject({ statusCode });
    expect(sendEvent).not.toHaveBeenCalled();
  });

  it('can be dismissed, once', async () => {
    kafkaDlqMessage.deleteMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValue({ count: 0 });
    await kafkaReplayService.dismissDlqMessage('d1');
    await expect(kafkaReplayService.dismissDlqMessage('d1')).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('is listed by what happened, without the person’s details', async () => {
    const row = { id: 'd1', originalTopic: 'ha.users', stack: 'at x', error: 'why' };
    kafkaDlqMessage.findMany.mockResolvedValue([
      { ...row, originalValue: '{"eventType":"user.login","email":"a@b.in"}' },
      { ...row, id: 'd2', originalValue: 'not json' },
    ]);
    kafkaDlqMessage.count.mockResolvedValue(2);
    const { items } = await kafkaReplayService.getDlqMessages(1, 10, false);
    expect(items).toEqual([
      {
        id: 'd1',
        originalTopic: 'ha.users',
        error: 'why',
        eventType: 'user.login',
        replayable: true,
      },
      { id: 'd2', originalTopic: 'ha.users', error: 'why', eventType: null, replayable: false },
    ]);
  });
});
