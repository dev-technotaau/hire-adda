/**
 * The KafkaEvent replay store keeps a copy of each published event, except
 * searches (23 Nov 2026): analytics that a replay can't use, which had grown
 * to 97% of the table.
 */
const create = jest.fn();

jest.mock('../../config/prisma', () => ({ prisma: { kafkaEvent: { create } } }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../kafka/producer', () => ({ publishEvent: jest.fn() }));

import { kafkaReplayService } from '../kafka-replay.service';

beforeEach(() => {
  create.mockReset();
  create.mockResolvedValue({});
});

it('does not keep a search', async () => {
  await kafkaReplayService.storeEvent('search.performed', 'browse', { resultCount: 3 });
  expect(create).not.toHaveBeenCalled();
});

it('keeps the events a replay needs', async () => {
  await kafkaReplayService.storeEvent('user.registered', 'user-1', { userId: 'user-1' });
  expect(create).toHaveBeenCalledWith({
    data: expect.objectContaining({ eventType: 'user.registered', key: 'user-1' }),
  });
});
