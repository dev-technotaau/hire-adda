/**
 * Tests for the BullMQ worker leader election (src/jobs/worker-leader.ts).
 *
 * Every job the platform runs — notifications, WhatsApp inbound, media,
 * auto-replies, campaign batches and imports, email, matching, billing, the
 * scheduler — runs inside a Worker only the leader creates, and the Kafka
 * consumers run there too. So the transitions are the whole product: fail to
 * promote and nothing is processed; step down without closing the workers and
 * two pods send the same campaign batch twice; step down on a single Redis
 * hiccup and every worker and both consumers restart for nothing.
 *
 * The lock is a fake and timers are fake, so promotion, renewal-failure
 * tolerance, stepping down and the step-down -> promote flap are driven
 * deterministically. (From the WhatsApp Cloud Module's test, for Hire Adda's
 * leader: Kafka, pollers and the platform's own workers included.)
 *
 * Generated mocks: one per worker, poller, consumer and queue the leader
 * imports — a worker added to the leader without a mock here fails loudly.
 */

const acquireLockMock = jest.fn<Promise<string | null>, [string, number]>();
const releaseLockMock = jest.fn<Promise<boolean>, [string, string]>();
const renewLockMock = jest.fn<Promise<boolean>, [string, string, number]>();
jest.mock('../../utils/distributed-lock', () => ({
  acquireLock: acquireLockMock,
  releaseLock: releaseLockMock,
  renewLock: renewLockMock,
}));

const updateServiceMock = jest.fn();
jest.mock('../../config/service-status', () => ({ updateService: updateServiceMock }));

const loggerMock = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
jest.mock('../../config/logger', () => ({ __esModule: true, default: loggerMock }));

const gauge = () => ({ set: jest.fn() });
const gauges = {
  bullmqQueueWaiting: gauge(),
  bullmqQueueActive: gauge(),
  bullmqQueueCompleted: gauge(),
  bullmqQueueFailed: gauge(),
  bullmqQueueDelayed: gauge(),
};
jest.mock('../../routes/metrics.routes', () => gauges);
jest.mock('../../utils/queue-metrics', () => ({ instrumentWorkers: jest.fn() }));

const waWorkerLeaderGauge = gauge();
const waWorkerLeaderRenewFailures = { inc: jest.fn() };
jest.mock('../../utils/whatsapp-metrics', () => ({
  waWorkerLeader: waWorkerLeaderGauge,
  waWorkerLeaderRenewFailuresTotal: waWorkerLeaderRenewFailures,
}));

/** Every Worker the manager has ever created, in creation order. */
const createdWorkers: Array<{ close: jest.Mock }> = [];
const spawn = () => {
  const worker = { close: jest.fn().mockResolvedValue(undefined) };
  createdWorkers.push(worker);
  return worker;
};
const factories: Record<string, jest.Mock> = {
  createEmailWorker: jest.fn(spawn),
  createSmsWorker: jest.fn(spawn),
  createFcmWorker: jest.fn(spawn),
  createWebPushWorker: jest.fn(spawn),
  createInAppWorker: jest.fn(spawn),
  createWhatsappWorker: jest.fn(spawn),
  createWhatsappInboundWorker: jest.fn(spawn),
  createWhatsappMediaWorker: jest.fn(spawn),
  createWhatsappCampaignWorker: jest.fn(spawn),
  createWhatsappAutoReplyWorker: jest.fn(spawn),
  createWhatsappImportWorker: jest.fn(spawn),
  createEmailCampaignWorker: jest.fn(spawn),
  createEmailBulkWorker: jest.fn(spawn),
  createWebhookWorker: jest.fn(spawn),
  createMatchingWorker: jest.fn(spawn),
  createGeocodingWorker: jest.fn(spawn),
  createResumeParseWorker: jest.fn(spawn),
  createOnboardingDripWorker: jest.fn(spawn),
  createImageProcessingWorker: jest.fn(spawn),
  createSchedulerWorker: jest.fn(spawn),
  createRazorpayWebhookWorker: jest.fn(spawn),
  createInvoiceGenerationWorker: jest.fn(spawn),
  createFraudScanWorker: jest.fn(spawn),
  createBigQueryBillingWorker: jest.fn(spawn),
  createPaymentStatusPollWorker: jest.fn(spawn),
  createFollowerNotifyWorker: jest.fn(spawn),
  createReviewAggregateWorker: jest.fn(spawn),
  createCommunityWorker: jest.fn(spawn),
};
jest.mock('../email.worker', () => ({ createEmailWorker: factories.createEmailWorker }));
jest.mock('../sms.worker', () => ({ createSmsWorker: factories.createSmsWorker }));
jest.mock('../fcm.worker', () => ({ createFcmWorker: factories.createFcmWorker }));
jest.mock('../web-push.worker', () => ({ createWebPushWorker: factories.createWebPushWorker }));
jest.mock('../in-app.worker', () => ({ createInAppWorker: factories.createInAppWorker }));
jest.mock('../whatsapp.worker', () => ({ createWhatsappWorker: factories.createWhatsappWorker }));
jest.mock('../whatsapp-inbound.worker', () => ({
  createWhatsappInboundWorker: factories.createWhatsappInboundWorker,
}));
jest.mock('../whatsapp-media.worker', () => ({
  createWhatsappMediaWorker: factories.createWhatsappMediaWorker,
}));
jest.mock('../whatsapp-campaign.worker', () => ({
  createWhatsappCampaignWorker: factories.createWhatsappCampaignWorker,
}));
jest.mock('../whatsapp-autoreply.worker', () => ({
  createWhatsappAutoReplyWorker: factories.createWhatsappAutoReplyWorker,
}));
jest.mock('../whatsapp-import.worker', () => ({
  createWhatsappImportWorker: factories.createWhatsappImportWorker,
}));
jest.mock('../email-campaign.worker', () => ({
  createEmailCampaignWorker: factories.createEmailCampaignWorker,
}));
jest.mock('../email-bulk.worker', () => ({
  createEmailBulkWorker: factories.createEmailBulkWorker,
}));
jest.mock('../webhook.worker', () => ({ createWebhookWorker: factories.createWebhookWorker }));
jest.mock('../matching.worker', () => ({ createMatchingWorker: factories.createMatchingWorker }));
jest.mock('../geocoding.worker', () => ({
  createGeocodingWorker: factories.createGeocodingWorker,
}));
jest.mock('../resume-parse.worker', () => ({
  createResumeParseWorker: factories.createResumeParseWorker,
}));
jest.mock('../onboarding-drip.worker', () => ({
  createOnboardingDripWorker: factories.createOnboardingDripWorker,
}));
jest.mock('../image-processing.worker', () => ({
  createImageProcessingWorker: factories.createImageProcessingWorker,
}));
jest.mock('../scheduler.worker', () => ({
  createSchedulerWorker: factories.createSchedulerWorker,
}));
jest.mock('../razorpay-webhook.worker', () => ({
  createRazorpayWebhookWorker: factories.createRazorpayWebhookWorker,
}));
jest.mock('../invoice-generation.worker', () => ({
  createInvoiceGenerationWorker: factories.createInvoiceGenerationWorker,
}));
jest.mock('../fraud-scan.worker', () => ({
  createFraudScanWorker: factories.createFraudScanWorker,
}));
jest.mock('../bigquery-billing-sync.worker', () => ({
  createBigQueryBillingWorker: factories.createBigQueryBillingWorker,
}));
jest.mock('../payment-status-poll.worker', () => ({
  createPaymentStatusPollWorker: factories.createPaymentStatusPollWorker,
}));
jest.mock('../follower-notify.worker', () => ({
  createFollowerNotifyWorker: factories.createFollowerNotifyWorker,
}));
jest.mock('../review-aggregate.worker', () => ({
  createReviewAggregateWorker: factories.createReviewAggregateWorker,
}));
jest.mock('../community.worker', () => ({
  createCommunityWorker: factories.createCommunityWorker,
}));

const pollers = {
  startEmailImapPoller: jest.fn(),
  stopEmailImapPoller: jest.fn().mockResolvedValue(undefined),
  startSearchSyncPoller: jest.fn(),
  stopSearchSyncPoller: jest.fn().mockResolvedValue(undefined),
};
jest.mock('../email-imap.poller', () => ({
  startEmailImapPoller: pollers.startEmailImapPoller,
  stopEmailImapPoller: pollers.stopEmailImapPoller,
}));
jest.mock('../search-sync.poller', () => ({
  startSearchSyncPoller: pollers.startSearchSyncPoller,
  stopSearchSyncPoller: pollers.stopSearchSyncPoller,
}));

const kafka = {
  startKafkaConsumer: jest.fn(),
  stopKafkaConsumer: jest.fn(),
  startDlqConsumer: jest.fn(),
  stopDlqConsumer: jest.fn(),
};
jest.mock('../../kafka/consumer', () => ({
  startKafkaConsumer: kafka.startKafkaConsumer,
  stopKafkaConsumer: kafka.stopKafkaConsumer,
}));
jest.mock('../../kafka/dlq-consumer', () => ({
  startDlqConsumer: kafka.startDlqConsumer,
  stopDlqConsumer: kafka.stopDlqConsumer,
}));
jest.mock('../../services/webhooks/deliver', () => ({
  clearLegacyQueueOnce: jest.fn().mockResolvedValue(undefined),
}));

const fakeQueue = (name: string) => ({
  name,
  getJobCounts: jest
    .fn()
    .mockResolvedValue({ waiting: 1, active: 2, completed: 3, failed: 4, delayed: 5 }),
});
const queues: Record<string, ReturnType<typeof fakeQueue>> = {
  emailQueue: fakeQueue('email-queue'),
  smsQueue: fakeQueue('sms-queue'),
  fcmQueue: fakeQueue('fcm-queue'),
  webPushQueue: fakeQueue('web-push-queue'),
  inAppQueue: fakeQueue('in-app-queue'),
  whatsappQueue: fakeQueue('whatsapp-queue'),
  whatsappInboundQueue: fakeQueue('whatsapp-inbound-queue'),
  whatsappMediaQueue: fakeQueue('whatsapp-media-queue'),
  whatsappCampaignQueue: fakeQueue('whatsapp-campaign-queue'),
  whatsappAutoReplyQueue: fakeQueue('whatsapp-autoreply-queue'),
  whatsappImportQueue: fakeQueue('whatsapp-import-queue'),
  emailCampaignQueue: fakeQueue('email-campaign-queue'),
  webhookQueue: fakeQueue('webhook-deliveries'),
  matchingQueue: fakeQueue('matching-queue'),
  geocodingQueue: fakeQueue('geocoding-queue'),
  resumeParseQueue: fakeQueue('resume-parse'),
  onboardingDripQueue: fakeQueue('onboarding-drip-queue'),
  imageProcessingQueue: fakeQueue('image-processing-queue'),
  schedulerQueue: fakeQueue('scheduler-queue'),
  razorpayWebhookQueue: fakeQueue('razorpay-webhook'),
  invoiceGenerationQueue: fakeQueue('invoice-generation'),
  fraudScanQueue: fakeQueue('fraud-scan'),
  bigqueryBillingQueue: fakeQueue('bigquery-billing-sync'),
  paymentStatusPollQueue: fakeQueue('payment-status-poll'),
  reviewAggregateQueue: fakeQueue('review-aggregate.queue'),
  communityQueue: fakeQueue('community-queue'),
};
jest.mock('../email.queue', () => ({ emailQueue: queues.emailQueue }));
jest.mock('../sms.queue', () => ({ smsQueue: queues.smsQueue }));
jest.mock('../fcm.queue', () => ({ fcmQueue: queues.fcmQueue }));
jest.mock('../web-push.queue', () => ({ webPushQueue: queues.webPushQueue }));
jest.mock('../in-app.queue', () => ({ inAppQueue: queues.inAppQueue }));
jest.mock('../whatsapp.queue', () => ({ whatsappQueue: queues.whatsappQueue }));
jest.mock('../whatsapp-inbound.queue', () => ({
  whatsappInboundQueue: queues.whatsappInboundQueue,
}));
jest.mock('../whatsapp-media.queue', () => ({ whatsappMediaQueue: queues.whatsappMediaQueue }));
jest.mock('../whatsapp-campaign.queue', () => ({
  whatsappCampaignQueue: queues.whatsappCampaignQueue,
}));
jest.mock('../whatsapp-autoreply.queue', () => ({
  whatsappAutoReplyQueue: queues.whatsappAutoReplyQueue,
}));
jest.mock('../whatsapp-import.queue', () => ({ whatsappImportQueue: queues.whatsappImportQueue }));
jest.mock('../email-campaign.queue', () => ({ emailCampaignQueue: queues.emailCampaignQueue }));
jest.mock('../webhook.queue', () => ({ webhookQueue: queues.webhookQueue }));
jest.mock('../matching.queue', () => ({ matchingQueue: queues.matchingQueue }));
jest.mock('../geocoding.queue', () => ({ geocodingQueue: queues.geocodingQueue }));
jest.mock('../resume-parse.queue', () => ({ resumeParseQueue: queues.resumeParseQueue }));
jest.mock('../onboarding-drip.queue', () => ({ onboardingDripQueue: queues.onboardingDripQueue }));
jest.mock('../image-processing.queue', () => ({
  imageProcessingQueue: queues.imageProcessingQueue,
}));
jest.mock('../scheduler.queue', () => ({ schedulerQueue: queues.schedulerQueue }));
jest.mock('../razorpay-webhook.queue', () => ({
  razorpayWebhookQueue: queues.razorpayWebhookQueue,
}));
jest.mock('../invoice-generation.queue', () => ({
  invoiceGenerationQueue: queues.invoiceGenerationQueue,
}));
jest.mock('../fraud-scan.queue', () => ({ fraudScanQueue: queues.fraudScanQueue }));
jest.mock('../bigquery-billing-sync.queue', () => ({
  bigqueryBillingQueue: queues.bigqueryBillingQueue,
}));
jest.mock('../payment-status-poll.queue', () => ({
  paymentStatusPollQueue: queues.paymentStatusPollQueue,
}));
jest.mock('../review-aggregate.queue', () => ({
  reviewAggregateQueue: queues.reviewAggregateQueue,
}));
jest.mock('../community.queue', () => ({ communityQueue: queues.communityQueue }));
jest.mock('../../ingest/queues', () => ({ ALL_INGEST_QUEUES: [] }));

const LOCK_KEY = 'ha:worker-leader';
const LOCK_TTL = 30;
const RENEW_INTERVAL = 10_000;
const MONITOR_INTERVAL = 5_000;
const WORKER_COUNT = 28;

import type { workerLeader as WorkerLeader } from '../worker-leader';

type Leader = typeof WorkerLeader;

/**
 * The manager is a module singleton, so every test needs its own registry entry
 * — otherwise leadership state leaks from one case into the next.
 */
async function freshLeader(): Promise<Leader> {
  jest.resetModules();
  const mod = await import('../worker-leader');
  return mod.workerLeader;
}

let leader: Leader;

beforeEach(() => {
  jest.clearAllMocks();
  createdWorkers.length = 0;
  acquireLockMock.mockResolvedValue(null);
  renewLockMock.mockResolvedValue(true);
  releaseLockMock.mockResolvedValue(true);
  kafka.startKafkaConsumer.mockResolvedValue(undefined);
  kafka.stopKafkaConsumer.mockResolvedValue(undefined);
  kafka.startDlqConsumer.mockResolvedValue(undefined);
  kafka.stopDlqConsumer.mockResolvedValue(undefined);
  pollers.stopEmailImapPoller.mockResolvedValue(undefined);
  pollers.stopSearchSyncPoller.mockResolvedValue(undefined);
  jest.useFakeTimers();
});

afterEach(() => {
  // Discards whatever intervals the manager left armed, so one test's renewal
  // timer cannot fire inside the next one.
  jest.useRealTimers();
});

describe('promotion', () => {
  it('starts every worker exactly once, and the consumers, when it wins the lock', async () => {
    acquireLockMock.mockResolvedValue('lock-1');
    leader = await freshLeader();

    await expect(leader.tryBecomeLeader()).resolves.toBe(true);

    expect(leader.isLeader).toBe(true);
    expect(acquireLockMock).toHaveBeenCalledWith(LOCK_KEY, LOCK_TTL);
    expect(createdWorkers).toHaveLength(WORKER_COUNT);
    for (const factory of Object.values(factories)) {
      expect(factory).toHaveBeenCalledTimes(1);
    }
    expect(kafka.startKafkaConsumer).toHaveBeenCalledTimes(1);
    expect(kafka.startDlqConsumer).toHaveBeenCalledTimes(1);
    expect(pollers.startEmailImapPoller).toHaveBeenCalledTimes(1);
    expect(pollers.startSearchSyncPoller).toHaveBeenCalledTimes(1);
    expect(updateServiceMock).toHaveBeenCalledWith(
      'BullMQ Workers',
      'ready',
      `Leader — ${WORKER_COUNT} workers`
    );
  });

  it('starts the WhatsApp auto-reply and import workers with the rest', async () => {
    acquireLockMock.mockResolvedValue('lock-1');
    leader = await freshLeader();

    await leader.tryBecomeLeader();

    // Without them a keyword rule never answers and a contact import sits at
    // QUEUED forever.
    expect(factories.createWhatsappAutoReplyWorker).toHaveBeenCalledTimes(1);
    expect(factories.createWhatsappImportWorker).toHaveBeenCalledTimes(1);
  });

  it('renews the lock on a cadence that leaves headroom before the TTL', async () => {
    acquireLockMock.mockResolvedValue('lock-1');
    leader = await freshLeader();
    await leader.tryBecomeLeader();

    await jest.advanceTimersByTimeAsync(RENEW_INTERVAL * 3);

    // Three renewals inside one 30s TTL — the margin the tolerance below spends.
    expect(renewLockMock).toHaveBeenCalledTimes(3);
    expect(renewLockMock).toHaveBeenLastCalledWith(LOCK_KEY, 'lock-1', LOCK_TTL);
    expect(leader.isLeader).toBe(true);
  });

  it('publishes queue depth gauges while it is leader', async () => {
    acquireLockMock.mockResolvedValue('lock-1');
    leader = await freshLeader();
    await leader.tryBecomeLeader();

    await jest.advanceTimersByTimeAsync(30_000);

    expect(gauges.bullmqQueueWaiting.set).toHaveBeenCalledWith(
      { queue: queues.whatsappInboundQueue.name },
      1
    );
    expect(gauges.bullmqQueueDelayed.set).toHaveBeenCalledWith(
      { queue: queues.whatsappImportQueue.name },
      5
    );
  });

  it('keeps collecting metrics for the other queues when one cannot be read', async () => {
    queues.whatsappCampaignQueue.getJobCounts.mockRejectedValueOnce(new Error('redis timeout'));
    acquireLockMock.mockResolvedValue('lock-1');
    leader = await freshLeader();
    await leader.tryBecomeLeader();

    await jest.advanceTimersByTimeAsync(30_000);

    expect(gauges.bullmqQueueFailed.set).toHaveBeenCalledWith(
      { queue: queues.whatsappAutoReplyQueue.name },
      4
    );
  });

  it('reports itself as the leader', async () => {
    acquireLockMock.mockResolvedValue('lock-1');
    leader = await freshLeader();

    await leader.tryBecomeLeader();

    expect(waWorkerLeaderGauge.set).toHaveBeenCalledWith(1);
  });

  it('keeps leading with the workers when Kafka cannot start', async () => {
    kafka.startKafkaConsumer.mockRejectedValue(new Error('no brokers'));
    acquireLockMock.mockResolvedValue('lock-1');
    leader = await freshLeader();

    await leader.tryBecomeLeader();

    expect(leader.isLeader).toBe(true);
    expect(createdWorkers).toHaveLength(WORKER_COUNT);
    expect(updateServiceMock).toHaveBeenCalledWith(
      'Kafka Consumer',
      'disabled',
      'Kafka not available'
    );
  });
});

describe('standby', () => {
  it('creates no workers when another instance holds the lock', async () => {
    leader = await freshLeader();

    await expect(leader.tryBecomeLeader()).resolves.toBe(false);

    expect(leader.isLeader).toBe(false);
    expect(createdWorkers).toHaveLength(0);
    expect(kafka.startKafkaConsumer).not.toHaveBeenCalled();
    expect(updateServiceMock).toHaveBeenCalledWith(
      'BullMQ Workers',
      'ready',
      'Standby — monitoring'
    );
  });

  it('promotes itself once the leader lock becomes free', async () => {
    leader = await freshLeader();
    await leader.tryBecomeLeader();

    acquireLockMock.mockResolvedValue('lock-2');
    await jest.advanceTimersByTimeAsync(MONITOR_INTERVAL);

    expect(leader.isLeader).toBe(true);
    expect(createdWorkers).toHaveLength(WORKER_COUNT);
  });

  it('stops polling for the lock once promoted, and renews instead', async () => {
    leader = await freshLeader();
    await leader.tryBecomeLeader();
    acquireLockMock.mockResolvedValue('lock-2');
    await jest.advanceTimersByTimeAsync(MONITOR_INTERVAL);
    const polls = acquireLockMock.mock.calls.length;

    await jest.advanceTimersByTimeAsync(RENEW_INTERVAL);

    expect(acquireLockMock.mock.calls.length).toBe(polls);
    expect(renewLockMock).toHaveBeenCalledWith(LOCK_KEY, 'lock-2', LOCK_TTL);
  });
});

describe('renewal failure', () => {
  it('tolerates a single failed renewal without dropping the workers', async () => {
    acquireLockMock.mockResolvedValue('lock-1');
    leader = await freshLeader();
    await leader.tryBecomeLeader();

    renewLockMock.mockResolvedValueOnce(false);
    await jest.advanceTimersByTimeAsync(RENEW_INTERVAL);

    // One Redis hiccup must not drain every worker and both consumers.
    expect(leader.isLeader).toBe(true);
    expect(createdWorkers.every((w) => w.close.mock.calls.length === 0)).toBe(true);
    expect(kafka.stopKafkaConsumer).not.toHaveBeenCalled();
    expect(loggerMock.warn).toHaveBeenCalledWith('Leader lock renewal failed (1/2) — retrying');
  });

  it('counts every failed renewal, including the tolerated ones', async () => {
    acquireLockMock.mockResolvedValue('lock-1');
    leader = await freshLeader();
    await leader.tryBecomeLeader();

    renewLockMock.mockResolvedValueOnce(false);
    await jest.advanceTimersByTimeAsync(RENEW_INTERVAL);

    expect(waWorkerLeaderRenewFailures.inc).toHaveBeenCalledTimes(1);
    expect(leader.isLeader).toBe(true);
  });

  it('resets the failure count after a renewal succeeds again', async () => {
    acquireLockMock.mockResolvedValue('lock-1');
    leader = await freshLeader();
    await leader.tryBecomeLeader();

    renewLockMock.mockResolvedValueOnce(false);
    await jest.advanceTimersByTimeAsync(RENEW_INTERVAL); // failure 1
    await jest.advanceTimersByTimeAsync(RENEW_INTERVAL); // success — counter resets
    renewLockMock.mockResolvedValueOnce(false);
    await jest.advanceTimersByTimeAsync(RENEW_INTERVAL); // failure 1 again, not 2

    // Only CONSECUTIVE failures count; otherwise a pod on a flaky link steps
    // down after a handful of unrelated blips spread over an hour.
    expect(leader.isLeader).toBe(true);
    expect(createdWorkers.every((w) => w.close.mock.calls.length === 0)).toBe(true);
  });

  it('steps down after two consecutive failures, closing every worker and both consumers once', async () => {
    acquireLockMock.mockResolvedValue('lock-1');
    leader = await freshLeader();
    await leader.tryBecomeLeader();
    const firstSet = [...createdWorkers];

    acquireLockMock.mockResolvedValue(null); // the lock belongs to someone else now
    renewLockMock.mockResolvedValue(false);
    await jest.advanceTimersByTimeAsync(RENEW_INTERVAL * 2);

    expect(leader.isLeader).toBe(false);
    for (const worker of firstSet) {
      expect(worker.close).toHaveBeenCalledTimes(1);
    }
    expect(kafka.stopKafkaConsumer).toHaveBeenCalledTimes(1);
    expect(kafka.stopDlqConsumer).toHaveBeenCalledTimes(1);
    expect(pollers.stopEmailImapPoller).toHaveBeenCalledTimes(1);
    expect(pollers.stopSearchSyncPoller).toHaveBeenCalledTimes(1);
    expect(updateServiceMock).toHaveBeenCalledWith(
      'BullMQ Workers',
      'ready',
      'Standby — monitoring'
    );
    expect(waWorkerLeaderGauge.set).toHaveBeenLastCalledWith(0);
  });

  it('stops renewing the moment it steps down, and monitors instead', async () => {
    acquireLockMock.mockResolvedValue('lock-1');
    leader = await freshLeader();
    await leader.tryBecomeLeader();
    acquireLockMock.mockResolvedValue(null);
    renewLockMock.mockResolvedValue(false);
    await jest.advanceTimersByTimeAsync(RENEW_INTERVAL * 2);
    const renewals = renewLockMock.mock.calls.length;
    const polls = acquireLockMock.mock.calls.length;

    await jest.advanceTimersByTimeAsync(RENEW_INTERVAL * 2);

    expect(renewLockMock.mock.calls.length).toBe(renewals);
    expect(acquireLockMock.mock.calls.length).toBeGreaterThan(polls);
  });

  it('promotes again cleanly after stepping down, with a fresh set of workers', async () => {
    acquireLockMock.mockResolvedValue('lock-1');
    leader = await freshLeader();
    await leader.tryBecomeLeader();
    const firstSet = [...createdWorkers];
    acquireLockMock.mockResolvedValue(null);
    renewLockMock.mockResolvedValue(false);
    await jest.advanceTimersByTimeAsync(RENEW_INTERVAL * 2);
    expect(leader.isLeader).toBe(false);

    renewLockMock.mockResolvedValue(true);
    acquireLockMock.mockResolvedValue('lock-2');
    await jest.advanceTimersByTimeAsync(MONITOR_INTERVAL);

    expect(leader.isLeader).toBe(true);
    expect(createdWorkers).toHaveLength(WORKER_COUNT * 2);
    const secondSet = createdWorkers.slice(WORKER_COUNT);
    expect(secondSet.every((w) => !firstSet.includes(w))).toBe(true);
    expect(kafka.startKafkaConsumer).toHaveBeenCalledTimes(2);
  });
});

describe('shutdown', () => {
  it('closes the workers and consumers, releases the lock and reports no leader', async () => {
    acquireLockMock.mockResolvedValue('lock-1');
    leader = await freshLeader();
    await leader.tryBecomeLeader();

    await leader.shutdown();

    for (const worker of createdWorkers) {
      expect(worker.close).toHaveBeenCalledTimes(1);
    }
    expect(kafka.stopKafkaConsumer).toHaveBeenCalledTimes(1);
    expect(releaseLockMock).toHaveBeenCalledWith(LOCK_KEY, 'lock-1');
    expect(leader.isLeader).toBe(false);
    expect(waWorkerLeaderGauge.set).toHaveBeenLastCalledWith(0);

    // No timer survives a shutdown
    await jest.advanceTimersByTimeAsync(RENEW_INTERVAL * 3);
    expect(renewLockMock).not.toHaveBeenCalled();
  });
});
