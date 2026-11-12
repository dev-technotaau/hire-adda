import { Queue } from 'bullmq';
import { redis } from '../config/redis';
import logger from '../config/logger';
import { safeJobId } from './job-id';

/**
 * Webhook deliveries (v2, 11 Nov 2026: services/webhooks/deliver.ts).
 *
 * A job carries only the delivery's id: the URL, the secret and the message
 * are read from the database when it runs, so no secret sits in Redis. The
 * database row is the delivery's state; the queue only makes it go out at
 * once. A delivery whose job is lost (Redis restarted, the process stopped)
 * is picked up by the minute sweep, and retries are scheduled on the row.
 */
export const WEBHOOK_QUEUE_NAME = 'webhook-deliveries';

/** v1's queue: its jobs held endpoint secrets in plain text. Emptied once by the leader. */
export const LEGACY_WEBHOOK_QUEUE_NAME = 'webhook-delivery';

export interface WebhookJobData {
  deliveryId: string;
}

export const webhookQueue = new Queue<WebhookJobData>(WEBHOOK_QUEUE_NAME, {
  connection: redis,
  defaultJobOptions: {
    // Retries are scheduled on the delivery row (about a day), not here
    attempts: 1,
    removeOnComplete: true,
    removeOnFail: { age: 3 * 24 * 3600, count: 1000 },
  },
});

webhookQueue.on('error', (err) => {
  logger.error('Webhook Queue Error:', err);
});

/**
 * Queue a delivery's attempt. The id makes a second enqueue of the same
 * attempt (the sweep and the worker both) a no-op; `bucket` separates the
 * sweep's tries so a job that failed once doesn't block the next.
 */
export async function enqueueDelivery(
  deliveryId: string,
  attempt: number,
  opts: { delayMs?: number; bucket?: string | number } = {}
): Promise<void> {
  await webhookQueue.add(
    'deliver',
    { deliveryId },
    {
      jobId: safeJobId(
        'wh',
        deliveryId,
        attempt,
        ...(opts.bucket !== undefined ? [opts.bucket] : [])
      ),
      ...(opts.delayMs && opts.delayMs > 0 ? { delay: opts.delayMs } : {}),
    }
  );
}

logger.info(`Webhook Queue initialized: ${WEBHOOK_QUEUE_NAME}`);
