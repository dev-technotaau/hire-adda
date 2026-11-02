import type { Request, Response } from 'express';

const mockGetConsumerLag = jest.fn();
const mockGetConsumerGroupMembers = jest.fn();

jest.mock('../../config/prisma', () => ({
  __esModule: true,
  default: { $queryRawUnsafe: jest.fn(async () => [{ ok: 1 }]) },
}));
jest.mock('../../config/redis', () => ({ redis: { status: 'ready' } }));
jest.mock('../../config/elasticsearch', () => ({
  __esModule: true,
  default: { cluster: { health: jest.fn() } },
}));
jest.mock('../../middleware/cluster-only', () => ({ fromCluster: () => false }));
jest.mock('../../utils/kafka-lag-monitor', () => ({
  getConsumerLag: () => mockGetConsumerLag(),
  getConsumerGroupMembers: () => mockGetConsumerGroupMembers(),
}));

import { checkReadiness } from '../health.controller';

const request = { headers: {}, ip: '203.0.113.1' } as unknown as Request;

interface FakeResponse {
  status: jest.Mock;
  json: jest.Mock;
}

function fakeResponse(): FakeResponse {
  const res: FakeResponse = { status: jest.fn(() => res), json: jest.fn() };
  return res;
}

async function readiness() {
  const res = fakeResponse();
  await checkReadiness(request, res as unknown as Response);
  return { statusCode: res.status.mock.calls[0][0], payload: res.json.mock.calls[0][0] };
}

describe('checkReadiness and Kafka', () => {
  beforeEach(() => jest.clearAllMocks());

  it('reads as not healthy with nobody in the group, even with no lag at all', async () => {
    mockGetConsumerLag.mockResolvedValue({});
    mockGetConsumerGroupMembers.mockReturnValue(0);

    const { statusCode, payload } = await readiness();

    expect(payload.checks.kafka).toEqual({ connected: true, consuming: false, healthy: false });
    // Informational: it never takes the pod out of service.
    expect(statusCode).toBe(200);
  });

  it('reads as healthy with a consumer in the group and little lag', async () => {
    mockGetConsumerLag.mockResolvedValue({ 'ha.users': 3 });
    mockGetConsumerGroupMembers.mockReturnValue(1);

    const { payload } = await readiness();

    expect(payload.checks.kafka).toEqual({ connected: true, consuming: true, healthy: true });
  });

  it('reads as not healthy when far behind, with a consumer in the group', async () => {
    mockGetConsumerLag.mockResolvedValue({ 'ha.users': 10_000 });
    mockGetConsumerGroupMembers.mockReturnValue(1);

    const { payload } = await readiness();

    expect(payload.checks.kafka).toEqual({ connected: true, consuming: true, healthy: false });
  });

  it('answers inside the probe timeout when Kafka does not answer at all', async () => {
    jest.useFakeTimers();
    try {
      mockGetConsumerLag.mockReturnValue(new Promise(() => {}));
      const res = fakeResponse();

      const answering = checkReadiness(request, res as unknown as Response);
      await jest.advanceTimersByTimeAsync(2_000);
      await answering;

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json.mock.calls[0]).toEqual([
        expect.objectContaining({
          status: 'ready',
          checks: expect.objectContaining({
            kafka: { connected: false, consuming: false, healthy: false },
          }),
        }),
      ]);
    } finally {
      jest.useRealTimers();
    }
  });
});
