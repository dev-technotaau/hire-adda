import type { Queue, Worker } from 'bullmq';
import { acquireLock, releaseLock, renewLock } from '../utils/distributed-lock';
import { updateService } from '../config/service-status';
import logger from '../config/logger';
import {
  bullmqQueueWaiting,
  bullmqQueueActive,
  bullmqQueueCompleted,
  bullmqQueueFailed,
  bullmqQueueDelayed,
} from '../routes/metrics.routes';
import { instrumentWorkers } from '../utils/queue-metrics';
import { waWorkerLeader, waWorkerLeaderRenewFailuresTotal } from '../utils/whatsapp-metrics';

import { createEmailWorker } from './email.worker';
import { createSmsWorker } from './sms.worker';
import { createFcmWorker } from './fcm.worker';
import { createWebPushWorker } from './web-push.worker';
import { createInAppWorker } from './in-app.worker';
import { createWhatsappWorker } from './whatsapp.worker';
import { createWhatsappInboundWorker } from './whatsapp-inbound.worker';
import { createWhatsappMediaWorker } from './whatsapp-media.worker';
import { createWhatsappCampaignWorker } from './whatsapp-campaign.worker';
import { createWhatsappAutoReplyWorker } from './whatsapp-autoreply.worker';
import { createWhatsappImportWorker } from './whatsapp-import.worker';
import { createEmailCampaignWorker } from './email-campaign.worker';
import { createEmailBulkWorker } from './email-bulk.worker';
import { startEmailImapPoller, stopEmailImapPoller } from './email-imap.poller';
import { startSearchSyncPoller, stopSearchSyncPoller } from './search-sync.poller';
import { createWebhookWorker } from './webhook.worker';
import { createMatchingWorker } from './matching.worker';
import { createGeocodingWorker } from './geocoding.worker';
import { createResumeParseWorker } from './resume-parse.worker';
import { createOnboardingDripWorker } from './onboarding-drip.worker';
import { createImageProcessingWorker } from './image-processing.worker';
import { createSchedulerWorker } from './scheduler.worker';
import { createRazorpayWebhookWorker } from './razorpay-webhook.worker';
import { createInvoiceGenerationWorker } from './invoice-generation.worker';
import { createFraudScanWorker } from './fraud-scan.worker';
import { createBigQueryBillingWorker } from './bigquery-billing-sync.worker';
import { createPaymentStatusPollWorker } from './payment-status-poll.worker';
import { createFollowerNotifyWorker } from './follower-notify.worker';
import { createReviewAggregateWorker } from './review-aggregate.worker';
import { createCommunityWorker } from './community.worker';
import { startKafkaConsumer, stopKafkaConsumer } from '../kafka/consumer';
import { startDlqConsumer, stopDlqConsumer } from '../kafka/dlq-consumer';

// Queue instances for metrics collection
import { emailQueue } from './email.queue';
import { smsQueue } from './sms.queue';
import { fcmQueue } from './fcm.queue';
import { webPushQueue } from './web-push.queue';
import { inAppQueue } from './in-app.queue';
import { whatsappQueue } from './whatsapp.queue';
import { whatsappInboundQueue } from './whatsapp-inbound.queue';
import { whatsappMediaQueue } from './whatsapp-media.queue';
import { whatsappCampaignQueue } from './whatsapp-campaign.queue';
import { whatsappAutoReplyQueue } from './whatsapp-autoreply.queue';
import { whatsappImportQueue } from './whatsapp-import.queue';
import { emailCampaignQueue } from './email-campaign.queue';
import { webhookQueue } from './webhook.queue';
import { matchingQueue } from './matching.queue';
import { geocodingQueue } from './geocoding.queue';
import { resumeParseQueue } from './resume-parse.queue';
import { onboardingDripQueue } from './onboarding-drip.queue';
import { imageProcessingQueue } from './image-processing.queue';
import { schedulerQueue } from './scheduler.queue';
import { razorpayWebhookQueue } from './razorpay-webhook.queue';
import { invoiceGenerationQueue } from './invoice-generation.queue';
import { fraudScanQueue } from './fraud-scan.queue';
import { bigqueryBillingQueue } from './bigquery-billing-sync.queue';
import { paymentStatusPollQueue } from './payment-status-poll.queue';
import { reviewAggregateQueue } from './review-aggregate.queue';
import { communityQueue } from './community.queue';
import { ALL_INGEST_QUEUES } from '../ingest/queues';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ALL_QUEUES: Queue<any>[] = [
  emailQueue,
  smsQueue,
  fcmQueue,
  webPushQueue,
  inAppQueue,
  whatsappQueue,
  whatsappInboundQueue,
  whatsappMediaQueue,
  whatsappCampaignQueue,
  whatsappAutoReplyQueue,
  whatsappImportQueue,
  emailCampaignQueue,
  webhookQueue,
  matchingQueue,
  geocodingQueue,
  resumeParseQueue,
  onboardingDripQueue,
  imageProcessingQueue,
  schedulerQueue,
  razorpayWebhookQueue,
  invoiceGenerationQueue,
  fraudScanQueue,
  bigqueryBillingQueue,
  paymentStatusPollQueue,
  reviewAggregateQueue,
  communityQueue,
  // The external jobs engine's queues: the ingest worker runs them, the
  // leader reports their sizes.
  ...ALL_INGEST_QUEUES,
];

/**
 * The Redis key leadership is held on. Exported because it is also the only way
 * to answer "is ANY pod running the workers" from outside this process —
 * `workerLeader.isLeader` speaks for the replica that happens to be asked.
 */
export const WORKER_LEADER_LOCK_KEY = 'ha:worker-leader';
const LOCK_KEY = WORKER_LEADER_LOCK_KEY;
const LOCK_TTL = 30; // seconds — auto-expires if leader crashes
const RENEW_INTERVAL = 10_000; // ms — renew every 10s (3 chances before TTL)
const MONITOR_INTERVAL = 5_000; // ms — standby checks every 5s
/**
 * Consecutive renewal failures tolerated before stepping down. The 30 s TTL
 * against a 10 s renewal gives three attempts; stepping down on the first threw
 * that away and turned one Redis hiccup into stopping every worker and both
 * Kafka consumers. The second failure in a row still leaves a renewal's worth of
 * headroom before the lock can expire and another pod claim it. (From the
 * WhatsApp Cloud Module.)
 */
const MAX_RENEW_FAILURES = 2;
/** Each thing being stopped gets this long, so one stuck stop can't hold up the rest. */
const STOP_TIMEOUT_MS = 20_000;

/** Wait for something to stop, but not forever. */
async function stopWithin(what: string, stopping: Promise<unknown>): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(true), STOP_TIMEOUT_MS);
  });
  try {
    const tooLong = await Promise.race([stopping.then(() => false), late]);
    if (tooLong) logger.error(`${what} did not stop in ${STOP_TIMEOUT_MS / 1000} s; moving on`);
  } catch (error) {
    logger.error(`${what} failed to stop:`, error);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Manages BullMQ worker and Kafka consumer lifecycle via Redis-based leader election.
 *
 * In a blue-green deployment, only the leader instance creates Worker objects
 * (each creates a blocking Redis connection) and Kafka consumers (which cause
 * rebalancing storms if both instances run them). The standby instance runs in
 * API-only mode and auto-promotes if the leader dies or shuts down.
 */
class WorkerLeaderManager {
  private lockValue: string | null = null;
  private timer: NodeJS.Timeout | null = null;
  private metricsTimer: NodeJS.Timeout | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private workers: Worker<any>[] = [];
  private _isLeader = false;
  private kafkaRunning = false;
  private steppingDown = false;

  get isLeader(): boolean {
    return this._isLeader;
  }

  /**
   * Try to become the worker leader. If successful, starts all workers + Kafka consumers.
   * If not, enters standby mode and monitors for leader failure.
   */
  async tryBecomeLeader(): Promise<boolean> {
    this.lockValue = await acquireLock(LOCK_KEY, LOCK_TTL);
    if (this.lockValue) {
      await this.lead();
      return true;
    }
    // Standby mode — monitor for leader failure
    this.startMonitoring();
    updateService('BullMQ Workers', 'ready', 'Standby — monitoring');
    updateService('Kafka Consumer', 'ready', 'Standby — monitoring');
    return false;
  }

  /**
   * Won the lock. Renewal starts first: Kafka can take longer to start than the lock lasts,
   * and a lock that lapses meanwhile hands the other pod the job as well.
   */
  private async lead(): Promise<void> {
    this._isLeader = true;
    waWorkerLeader.set(1);
    this.startRenewal();
    this.startWorkers();
    await this.startKafka();
    if (!this._isLeader) return;
    this.startMetricsCollection();
    updateService('BullMQ Workers', 'ready', `Leader — ${this.workers.length} workers`);
    // The Kafka Consumer row comes from the consumers themselves (kafka/consumer-status.ts).
    if (!this.kafkaRunning) updateService('Kafka Consumer', 'disabled', 'Kafka not available');
  }

  private startWorkers(): void {
    this.workers = [
      createEmailWorker(),
      createSmsWorker(),
      createFcmWorker(),
      createWebPushWorker(),
      createInAppWorker(),
      createWhatsappWorker(),
      createWhatsappInboundWorker(),
      createWhatsappMediaWorker(),
      createWhatsappCampaignWorker(),
      // The inbound auto-reply engine (keyword rules, FAQ, welcome, away), off the
      // webhook path so a slow rule cannot hold up the next inbound message.
      createWhatsappAutoReplyWorker(),
      // Bulk contact imports. Without it a submitted import sits at QUEUED
      // forever and the operator's progress modal never moves.
      createWhatsappImportWorker(),
      createEmailCampaignWorker(),
      createEmailBulkWorker(),
      createWebhookWorker(),
      createMatchingWorker(),
      createGeocodingWorker(),
      createResumeParseWorker(),
      createOnboardingDripWorker(),
      createImageProcessingWorker(),
      createSchedulerWorker(),
      createRazorpayWebhookWorker(),
      createInvoiceGenerationWorker(),
      createFraudScanWorker(),
      createBigQueryBillingWorker(),
      createPaymentStatusPollWorker(),
      createFollowerNotifyWorker(),
      createReviewAggregateWorker(),
      // The community feed: upload checks, share pictures and Bulk Post
      createCommunityWorker(),
    ];
    instrumentWorkers(this.workers);
    // Webhooks v2 reads its own queue: v1's held secrets in its jobs (once)
    void import('../services/webhooks/deliver')
      .then(({ clearLegacyQueueOnce }) => clearLegacyQueueOnce())
      .catch(() => {});
    // Long-running IMAP IDLE poller (not a BullMQ Worker) — bounces + replies.
    // Best-effort and self-guarded (no-op until IMAP is configured).
    startEmailImapPoller();
    // Applies database changes to the search indices (services/search-sync.ts).
    startSearchSyncPoller();
    // The external jobs engine runs in its own Deployment (dist/ingest-worker.js);
    // a development machine without it can run the engine here instead.
    if (process.env.INGEST_WORKER_INLINE === 'true') void this.startInlineIngest();
    logger.info(`Worker leader elected — started ${this.workers.length} BullMQ workers`);
  }

  private async startInlineIngest(): Promise<void> {
    try {
      const [{ createIngestWorkers }, { registerHousekeeping }, { ensureEngineSeeds }] =
        await Promise.all([
          import('../ingest/workers'),
          import('../ingest/housekeeping'),
          import('../ingest/seeds'),
        ]);
      await ensureEngineSeeds();
      await registerHousekeeping();
      const ingestWorkers = createIngestWorkers();
      instrumentWorkers(ingestWorkers);
      this.workers.push(...ingestWorkers);
      logger.info('Ingest workers started inline (INGEST_WORKER_INLINE)');
    } catch (error) {
      logger.error('Failed to start the inline ingest workers:', error);
    }
  }

  private async startKafka(): Promise<void> {
    updateService('Kafka Consumer', 'ready', 'Leader — starting');
    try {
      await startKafkaConsumer();
      await startDlqConsumer();
      this.kafkaRunning = true;
    } catch (error) {
      logger.error('Failed to start Kafka consumers on leader:', error);
      this.kafkaRunning = false;
    }
    // The lock was lost while these were starting: they must not outlive it.
    if (!this._isLeader) await this.stopKafka();
  }

  private async stopKafka(): Promise<void> {
    if (!this.kafkaRunning) return;
    this.kafkaRunning = false;
    await Promise.all([
      stopWithin('The Kafka dead-letter consumer', stopDlqConsumer()),
      stopWithin('The Kafka consumer', stopKafkaConsumer()),
    ]);
    logger.info('Stopped Kafka consumers');
  }

  private startMetricsCollection(): void {
    this.metricsTimer = setInterval(async () => {
      for (const queue of ALL_QUEUES) {
        try {
          const counts = await queue.getJobCounts(
            'waiting',
            'active',
            'completed',
            'failed',
            'delayed'
          );
          bullmqQueueWaiting.set({ queue: queue.name }, counts.waiting);
          bullmqQueueActive.set({ queue: queue.name }, counts.active);
          bullmqQueueCompleted.set({ queue: queue.name }, counts.completed);
          bullmqQueueFailed.set({ queue: queue.name }, counts.failed);
          bullmqQueueDelayed.set({ queue: queue.name }, counts.delayed);
        } catch {
          // Skip — queue may be temporarily unavailable
        }
      }
    }, 30_000);
  }

  private stopMetricsCollection(): void {
    if (this.metricsTimer) {
      clearInterval(this.metricsTimer);
      this.metricsTimer = null;
    }
  }

  /**
   * Periodically renew the leader lock. If renewal fails (lock stolen or Redis down),
   * transition to standby mode.
   */
  private startRenewal(): void {
    this.clearTimer();
    const lock = this.lockValue;
    let renewing = false;
    let lastRenewed = Date.now();
    let failures = 0;
    this.timer = setInterval(async () => {
      if (renewing) {
        // Redis isn't answering. The lock can't outlast its TTL, so leading mustn't either.
        if (Date.now() - lastRenewed >= LOCK_TTL * 1000) await this.stepDown();
        return;
      }
      renewing = true;
      const renewed = await renewLock(LOCK_KEY, lock!, LOCK_TTL);
      renewing = false;
      // An answer about a lock from before this process last stepped down means nothing now.
      if (lock !== this.lockValue) return;
      if (renewed) {
        lastRenewed = Date.now();
        failures = 0;
        return;
      }
      failures += 1;
      waWorkerLeaderRenewFailuresTotal.inc();
      if (failures < MAX_RENEW_FAILURES) {
        logger.warn(`Leader lock renewal failed (${failures}/${MAX_RENEW_FAILURES}) — retrying`);
        return;
      }
      await this.stepDown();
    }, RENEW_INTERVAL);
  }

  /**
   * The lock is gone. The renewal timer stops first, because stepping down can take a
   * while. Kafka and the workers stop side by side, each with a limit: a job that won't
   * finish must not keep the consumers running. On 2 Nov 2026 that kept one consuming for
   * four hours without the lock, logging this warning every 10 seconds.
   */
  private async stepDown(): Promise<void> {
    if (!this._isLeader || this.steppingDown) return;
    this.steppingDown = true;
    this.clearTimer();
    logger.warn('Lost worker leadership (lock renewal failed)');
    this._isLeader = false;
    waWorkerLeader.set(0);
    this.lockValue = null;
    await this.stopEverything();
    updateService('BullMQ Workers', 'ready', 'Standby — monitoring');
    updateService('Kafka Consumer', 'ready', 'Standby — monitoring');
    this.steppingDown = false;
    this.startMonitoring();
  }

  private async stopEverything(): Promise<void> {
    await Promise.all([this.stopKafka(), this.stopWorkers()]);
  }

  private clearTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * Standby mode: poll periodically to check if the leader lock is available.
   * When detected, acquire it and start workers + Kafka consumers.
   */
  private startMonitoring(): void {
    this.clearTimer();
    let trying = false;
    this.timer = setInterval(async () => {
      // A slow Redis must not stack up attempts.
      if (trying) return;
      trying = true;
      try {
        const acquired = await acquireLock(LOCK_KEY, LOCK_TTL);
        if (acquired) {
          this.lockValue = acquired;
          await this.lead();
        }
      } catch (error) {
        logger.error('Failed to take over as worker leader:', error);
      } finally {
        trying = false;
      }
    }, MONITOR_INTERVAL);
  }

  private async stopWorkers(): Promise<void> {
    this.stopMetricsCollection();
    const closing = this.workers;
    this.workers = [];
    await Promise.all([
      stopWithin('The email IMAP poller', stopEmailImapPoller()),
      stopWithin('The search sync poller', stopSearchSyncPoller()),
      stopWithin('The BullMQ workers', Promise.allSettled(closing.map((w) => w.close()))),
    ]);
    logger.info('Stopped all BullMQ workers');
  }

  /**
   * Graceful shutdown: stop workers, Kafka consumers, and release the leader lock.
   */
  async shutdown(): Promise<void> {
    this.clearTimer();
    await this.stopEverything();
    if (this.lockValue) {
      await releaseLock(LOCK_KEY, this.lockValue);
      logger.info('Released worker leader lock');
    }
    this._isLeader = false;
    waWorkerLeader.set(0);
  }
}

export const workerLeader = new WorkerLeaderManager();

/** How long a status read waits on Redis before calling the queue unreachable. */
const SNAPSHOT_TIMEOUT_MS = 2000;

/**
 * Bound a Redis read. A Redis that is down is exactly when a status panel is
 * being read, and ioredis queues commands while it reconnects, so an unbounded
 * read hangs the request instead of reporting the outage. The late rejection
 * is swallowed so it cannot surface as an unhandled one.
 */
export function withRedisTimeout<T>(p: Promise<T>, ms = SNAPSHOT_TIMEOUT_MS): Promise<T> {
  p.catch(() => {});
  return Promise.race([
    p,
    new Promise<T>((_resolve, reject) => {
      setTimeout(() => reject(new Error('redis read timed out')), ms).unref();
    }),
  ]);
}

export interface QueueSnapshot {
  name: string;
  waiting: number;
  active: number;
  delayed: number;
  completed: number;
  failed: number;
  /** False when Redis did not answer in time: the counts are unknown, not zero. */
  reachable: boolean;
}

/** One of the queues, by its name (the System page reads its failures) */
export const queueNamed = (name: string) => ALL_QUEUES.find((queue) => queue.name === name);

/**
 * Job counts for the queues, read from Redis on demand (the same numbers the
 * metrics collection publishes, for a panel that cannot assume a Prometheus).
 * `names` limits it to some of them.
 */
export async function getQueueSnapshots(
  names?: (name: string) => boolean
): Promise<QueueSnapshot[]> {
  const queues = names ? ALL_QUEUES.filter((q) => names(q.name)) : ALL_QUEUES;
  return Promise.all(
    queues.map(async (queue): Promise<QueueSnapshot> => {
      try {
        const c = await withRedisTimeout(
          queue.getJobCounts('waiting', 'active', 'delayed', 'completed', 'failed')
        );
        return {
          name: queue.name,
          waiting: c.waiting ?? 0,
          active: c.active ?? 0,
          delayed: c.delayed ?? 0,
          completed: c.completed ?? 0,
          failed: c.failed ?? 0,
          reachable: true,
        };
      } catch {
        return {
          name: queue.name,
          waiting: 0,
          active: 0,
          delayed: 0,
          completed: 0,
          failed: 0,
          reachable: false,
        };
      }
    })
  );
}
