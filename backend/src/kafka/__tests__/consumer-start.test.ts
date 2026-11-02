/**
 * The leader starts each consumer once, so a start that fails and stays failed leaves it off
 * with nothing to say so: 8 days in Oct 2026, and again on 2 Nov.
 */
import { ConsolidatedTopics } from '../topics';

interface FakeConsumer {
  connect: jest.Mock;
  subscribe: jest.Mock;
  run: jest.Mock;
  disconnect: jest.Mock;
  listeners: Record<string, (event: unknown) => void>;
}

jest.mock('../../config/kafka', () => {
  const fake = () => {
    const listeners: Record<string, unknown> = {};
    return {
      events: { CRASH: 'consumer.crash', GROUP_JOIN: 'consumer.group_join' },
      listeners,
      on: (event: string, listener: unknown) => {
        listeners[event] = listener;
      },
      connect: jest.fn(),
      subscribe: jest.fn(),
      run: jest.fn(),
      disconnect: jest.fn(),
    };
  };
  const dlqConsumer = fake();
  return {
    producer: null,
    consumer: fake(),
    dlqConsumer,
    kafka: { consumer: () => dlqConsumer },
  };
});
jest.mock('../../config/env', () => ({
  env: { NODE_ENV: 'production', KAFKA_BROKERS: 'kafka-0:9092' },
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../config/feature-flags', () => ({ isFeatureEnabled: jest.fn(async () => true) }));
jest.mock('../../config/prisma', () => ({ prisma: {} }));
jest.mock('../../config/redis', () => ({ redis: {} }));
jest.mock('../../utils/idempotency', () => ({ isProcessed: jest.fn(), markProcessed: jest.fn() }));
jest.mock('../../utils/trace-propagation', () => ({
  withExtractedContext: jest.fn(),
  SpanKind: {},
}));

import { env } from '../../config/env';
import { isFeatureEnabled } from '../../config/feature-flags';
import * as kafkaConfig from '../../config/kafka';
import { getAllServices, updateService } from '../../config/service-status';
import { startKafkaConsumer, stopKafkaConsumer } from '../consumer';
import { startDlqConsumer, stopDlqConsumer } from '../dlq-consumer';

const RETRY_MS = 30_000;
const unknownTopic = new Error('This server does not host this topic-partition');
const { consumer: mainConsumer, dlqConsumer } = kafkaConfig as unknown as {
  consumer: FakeConsumer;
  dlqConsumer: FakeConsumer;
};

const setNodeEnv = (value: string): void => {
  (env as unknown as { NODE_ENV: string }).NODE_ENV = value;
};
const crash = (fake: FakeConsumer, restart: boolean, message = 'a broker error'): void =>
  fake.listeners['consumer.crash']({ payload: { error: new Error(message), restart } });
const joinGroup = (fake: FakeConsumer): void => fake.listeners['consumer.group_join']({});

const consumers = [
  { name: 'main', fake: mainConsumer, start: startKafkaConsumer, stop: stopKafkaConsumer },
  { name: 'dead-letter', fake: dlqConsumer, start: startDlqConsumer, stop: stopDlqConsumer },
];

describe.each(consumers)('starting the $name consumer', ({ fake, start, stop }) => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    setNodeEnv('production');
  });

  afterEach(async () => {
    await stop();
    jest.useRealTimers();
  });

  it('tries again until a failed start works, and then stops trying', async () => {
    fake.subscribe.mockRejectedValueOnce(unknownTopic).mockRejectedValueOnce(unknownTopic);

    await start();
    expect(fake.run).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(RETRY_MS);
    expect(fake.subscribe).toHaveBeenCalledTimes(2);
    expect(fake.run).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(RETRY_MS);
    expect(fake.subscribe).toHaveBeenCalledTimes(3);
    expect(fake.run).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(RETRY_MS * 3);
    expect(fake.run).toHaveBeenCalledTimes(1);
  });

  it('tries again when the brokers are not up yet', async () => {
    fake.connect.mockRejectedValueOnce(new Error('connect ECONNREFUSED'));

    await start();
    expect(fake.subscribe).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(RETRY_MS);
    expect(fake.run).toHaveBeenCalledTimes(1);
  });

  it('tries once outside production, so a machine without Kafka runs without it', async () => {
    setNodeEnv('development');
    fake.connect.mockRejectedValueOnce(new Error('connect ECONNREFUSED'));

    await start();
    await jest.advanceTimersByTimeAsync(RETRY_MS * 3);

    expect(fake.connect).toHaveBeenCalledTimes(1);
  });

  it('cancels a waiting retry when stopped', async () => {
    fake.subscribe.mockRejectedValueOnce(unknownTopic);

    await start();
    await stop();
    await jest.advanceTimersByTimeAsync(RETRY_MS * 3);

    expect(fake.subscribe).toHaveBeenCalledTimes(1);
    expect(fake.run).not.toHaveBeenCalled();
  });

  it('does not begin consuming if stopped while a start is under way', async () => {
    let finishSubscribing = (): void => {};
    fake.subscribe.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishSubscribing = resolve;
        })
    );

    const starting = start();
    await jest.advanceTimersByTimeAsync(0);
    await stop();
    finishSubscribing();
    await starting;

    expect(fake.run).not.toHaveBeenCalled();
  });

  it("tries again after a crash kafkajs won't restart from", async () => {
    await start();
    expect(fake.run).toHaveBeenCalledTimes(1);

    crash(fake, false);
    await jest.advanceTimersByTimeAsync(RETRY_MS);

    expect(fake.run).toHaveBeenCalledTimes(2);
  });

  it('leaves a crash kafkajs restarts by itself to kafkajs', async () => {
    await start();

    crash(fake, true);
    await jest.advanceTimersByTimeAsync(RETRY_MS * 3);

    expect(fake.run).toHaveBeenCalledTimes(1);
  });
});

describe('subscribing the main consumer', () => {
  afterEach(() => stopKafkaConsumer());

  it('asks for every topic in one call, so a wipe takes one retry and not one per topic', async () => {
    jest.clearAllMocks();

    await startKafkaConsumer();

    expect(mainConsumer.subscribe).toHaveBeenCalledTimes(1);
    expect(mainConsumer.subscribe).toHaveBeenCalledWith({
      topics: Object.values(ConsolidatedTopics),
      fromBeginning: false,
    });
  });
});

describe('the Kafka Consumer status row', () => {
  const row = () => getAllServices().find((service) => service.name === 'Kafka Consumer');

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    setNodeEnv('production');
  });

  afterEach(async () => {
    await stopKafkaConsumer();
    await stopDlqConsumer();
    jest.useRealTimers();
  });

  it('says consuming only once both consumers have joined their groups', async () => {
    await startKafkaConsumer();
    await startDlqConsumer();

    joinGroup(mainConsumer);
    expect(row()).toMatchObject({ status: 'ready', message: 'Leader — starting' });

    joinGroup(dlqConsumer);
    expect(row()).toMatchObject({ status: 'ready', message: 'Leader — consuming' });
  });

  it('says why while the main consumer is retrying, and clears once it joins', async () => {
    mainConsumer.subscribe.mockRejectedValueOnce(unknownTopic);

    await startKafkaConsumer();
    expect(row()).toMatchObject({
      status: 'error',
      message: `Leader — not consuming: ${unknownTopic.message}, trying again`,
    });

    await jest.advanceTimersByTimeAsync(RETRY_MS);
    await startDlqConsumer();
    joinGroup(mainConsumer);
    joinGroup(dlqConsumer);
    expect(row()).toMatchObject({ status: 'ready', message: 'Leader — consuming' });
  });

  it('does not promise a retry that will not come', async () => {
    setNodeEnv('development');
    mainConsumer.connect.mockRejectedValueOnce(new Error('connect ECONNREFUSED'));

    await startKafkaConsumer();

    expect(row()).toMatchObject({
      status: 'error',
      message: 'Leader — not consuming: connect ECONNREFUSED',
    });
  });

  it('says so when only the dead-letter consumer is down', async () => {
    dlqConsumer.subscribe.mockRejectedValueOnce(unknownTopic);

    await startKafkaConsumer();
    joinGroup(mainConsumer);
    await startDlqConsumer();

    expect(row()).toMatchObject({
      status: 'error',
      message: `Leader — dead-letter consumer down: ${unknownTopic.message}, trying again`,
    });
  });

  it('stops saying consuming after a crash', async () => {
    await startKafkaConsumer();
    await startDlqConsumer();
    joinGroup(mainConsumer);
    joinGroup(dlqConsumer);

    crash(mainConsumer, true, 'lost the group');

    expect(row()).toMatchObject({
      status: 'error',
      message: 'Leader — not consuming: lost the group, trying again',
    });
  });

  it('says Kafka is off when the flag turns it off', async () => {
    (isFeatureEnabled as jest.Mock).mockResolvedValueOnce(false);

    await startKafkaConsumer();
    await startDlqConsumer();
    joinGroup(dlqConsumer);

    expect(row()).toMatchObject({
      status: 'disabled',
      message: 'Turned off by the enableKafka flag',
    });
  });

  it('leaves the row to the leader once stopped', async () => {
    await startKafkaConsumer();
    await startDlqConsumer();
    await stopKafkaConsumer();
    await stopDlqConsumer();
    updateService('Kafka Consumer', 'ready', 'Standby — monitoring');

    crash(mainConsumer, true);
    joinGroup(dlqConsumer);

    expect(row()).toMatchObject({ status: 'ready', message: 'Standby — monitoring' });
  });
});
