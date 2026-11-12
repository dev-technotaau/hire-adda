import type { Job } from 'bullmq';
import { Worker } from './audited-worker';
import { redis } from '../config/redis';
import { env } from '../config/env';
import logger from '../config/logger';
import { WEBHOOK_QUEUE_NAME, type WebhookJobData } from './webhook.queue';
import { withExtractedContext, SpanKind } from '../utils/trace-propagation';

/**
 * Webhook deliveries (v2, 11 Nov 2026). A job names a delivery row; sending
 * it, recording the outcome and scheduling a retry are
 * services/webhooks/deliver.ts. The limiter caps what goes out across the
 * cluster; the per-URL, per-company and overall limits a minute are the
 * delivery's own (webhooks settings).
 */
export function createWebhookWorker(): Worker<WebhookJobData> {
  const worker = new Worker<WebhookJobData>(
    WEBHOOK_QUEUE_NAME,
    async (job: Job<WebhookJobData>) => {
      const traceCtx = (job.data as unknown as Record<string, unknown>)?._traceContext || {};
      return withExtractedContext(
        traceCtx as Record<string, string>,
        `bullmq.process ${job.name}`,
        SpanKind.CONSUMER,
        async () => {
          const deliveryId = job.data?.deliveryId;
          if (!deliveryId) {
            logger.warn(`Webhook job ${job.id} names no delivery: dropped`);
            return { skipped: true };
          }
          const { processDelivery } = await import('../services/webhooks/deliver');
          await processDelivery(deliveryId);
          return { deliveryId };
        }
      );
    },
    {
      connection: redis,
      concurrency: parseInt(env.BULLMQ_WEBHOOK_CONCURRENCY, 10),
      lockDuration: 60000,
      limiter: {
        max: 20,
        duration: 1000,
      },
    }
  );

  worker.on('failed', (job, err) => {
    logger.error(`Webhook delivery job ${job?.id} failed: ${err.message}`);
  });

  return worker;
}
