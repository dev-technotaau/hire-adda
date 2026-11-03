const mockAdmin = {
  connect: jest.fn(),
  disconnect: jest.fn(async () => undefined),
  fetchOffsets: jest.fn(),
  fetchTopicOffsets: jest.fn(),
  describeGroups: jest.fn(),
};

jest.mock('../../config/kafka', () => ({ kafka: { admin: () => mockAdmin } }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { error: jest.fn(), debug: jest.fn() },
}));

import { getConsumerGroupMembers, getConsumerLag } from '../kafka-lag-monitor';

const CACHE_TTL_MS = 10_000;

describe('kafka lag monitor', () => {
  // Fake timers restart from the real clock in each test, which would put a test back inside
  // the cache the last one filled (it lives in the module). So time only moves on.
  let clock = Date.now();

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    clock += CACHE_TTL_MS * 2;
    jest.setSystemTime(clock);
  });

  afterEach(() => jest.useRealTimers());

  it('reads the lag and how many consumers are in the group', async () => {
    mockAdmin.fetchOffsets.mockResolvedValue([
      { topic: 'ha.users', partitions: [{ partition: 0, offset: '5' }] },
    ]);
    mockAdmin.fetchTopicOffsets.mockResolvedValue([{ partition: 0, high: '7' }]);
    mockAdmin.describeGroups.mockResolvedValue({ groups: [{ members: [{ memberId: 'one' }] }] });

    await expect(getConsumerLag()).resolves.toEqual({ 'ha.users': 2 });

    expect(getConsumerGroupMembers()).toBe(1);
  });

  it('shows a group with nobody in it, which lag alone reads as no lag at all', async () => {
    mockAdmin.fetchOffsets.mockResolvedValue([]);
    mockAdmin.describeGroups.mockResolvedValue({ groups: [{ members: [] }] });

    await expect(getConsumerLag()).resolves.toEqual({});

    expect(getConsumerGroupMembers()).toBe(0);
  });

  it('takes one reading at a time, so probes during an outage do not pile up', async () => {
    mockAdmin.fetchOffsets.mockResolvedValue([]);
    mockAdmin.describeGroups.mockResolvedValue({ groups: [{ members: [] }] });

    await Promise.all([getConsumerLag(), getConsumerLag(), getConsumerLag()]);

    expect(mockAdmin.connect).toHaveBeenCalledTimes(1);
  });

  it('answers from its cache within ten seconds', async () => {
    mockAdmin.fetchOffsets.mockResolvedValue([]);
    mockAdmin.describeGroups.mockResolvedValue({ groups: [{ members: [] }] });

    await getConsumerLag();
    jest.setSystemTime(Date.now() + CACHE_TTL_MS - 1);
    await getConsumerLag();

    expect(mockAdmin.connect).toHaveBeenCalledTimes(1);
  });
});
