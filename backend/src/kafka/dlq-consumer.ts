import { createHash } from 'crypto';
import type { Kafka } from 'kafkajs';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { redis } from '../config/redis';

const DLQ_TOPIC = 'hire-adda.dlq';
const DLQ_GROUP_ID = 'hire-adda-dlq-group';
/** The same failure alerts once in this long; each message is still recorded. */
const ALERT_WINDOW_MS = 60 * 60_000;
/** Errors with an id in the text all look different: however many kinds, no more than this. */
const MAX_ALERTS_PER_WINDOW = 10;

let dlqConsumer: ReturnType<Kafka['consumer']> | null = null;

let alertWindowEnds = 0;
const alertedThisWindow = new Set<string>();

/**
 * Whether this failure gets an alert. Every dead letter used to alert every
 * super-admin, and every alert put more on Kafka: 1.27 million notifications in
 * four hours on 2 Nov 2026. The check in memory comes first, so a burst never
 * reaches Redis and it still works when Redis is full. Redis keeps a restarting
 * process or a second pod from alerting again.
 */
export async function shouldAlert(topic: string, error: string): Promise<boolean> {
  const now = Date.now();
  if (now >= alertWindowEnds) {
    alertWindowEnds = now + ALERT_WINDOW_MS;
    alertedThisWindow.clear();
  }
  const kind = createHash('sha1').update(`${topic}\n${error}`).digest('hex').slice(0, 16);
  if (alertedThisWindow.has(kind) || alertedThisWindow.size >= MAX_ALERTS_PER_WINDOW) {
    return false;
  }
  alertedThisWindow.add(kind);
  try {
    const first = await redis.set(`kafka:dlq-alert:${kind}`, '1', 'PX', ALERT_WINDOW_MS, 'NX');
    return first === 'OK';
  } catch {
    // Redis can't say: the limit in memory already holds, so this one may go.
    return true;
  }
}

/**
 * Start the DLQ consumer that persists failed messages and alerts admins.
 */
export async function startDlqConsumer(): Promise<void> {
  if (!env.KAFKA_BROKERS) {
    logger.debug('Kafka not configured — skipping DLQ consumer');
    return;
  }

  try {
    const { kafka } = await import('../config/kafka');
    if (!kafka) {
      logger.debug('Kafka instance not available — skipping DLQ consumer');
      return;
    }

    dlqConsumer = kafka.consumer({ groupId: DLQ_GROUP_ID });
    await dlqConsumer.connect();
    await dlqConsumer.subscribe({ topic: DLQ_TOPIC, fromBeginning: false });

    await dlqConsumer.run({
      eachMessage: async ({ message }) => {
        const rawValue = message.value?.toString();
        if (!rawValue) return;

        try {
          const data = JSON.parse(rawValue);

          // Persist to database
          await prisma.kafkaDlqMessage.create({
            data: {
              originalTopic: data.originalTopic || 'unknown',
              partition: data.partition ?? 0,
              offset: data.offset || '0',
              originalValue: data.originalValue || null,
              error: data.error || null,
              stack: data.stack || null,
              timestamp: data.timestamp ? new Date(data.timestamp) : new Date(),
            },
          });

          // Alert SUPER_ADMIN users via notification (fire-and-forget)
          void (async () => {
            try {
              const failure = data.error || 'Unknown error';
              if (!(await shouldAlert(data.originalTopic || 'unknown', failure))) return;
              const superAdmins = await prisma.user.findMany({
                where: { role: 'SUPER_ADMIN' },
                select: { id: true },
              });
              const { notificationService } = await import('../services/notification.service');
              for (const admin of superAdmins) {
                await notificationService
                  .send({
                    userId: admin.id,
                    title: 'Kafka DLQ Alert',
                    message: `Failed message from ${data.originalTopic}: ${failure.slice(0, 200)}. More like this are recorded without another alert for an hour.`,
                    type: 'WARNING' as any,
                    category: 'system',
                    channels: ['in_app'],
                    // An alert about Kafka must never put another message on Kafka.
                    skipKafkaEvent: true,
                  })
                  .catch(() => {});
              }
            } catch {
              /* non-critical */
            }
          })();

          logger.warn(`DLQ message persisted from topic: ${data.originalTopic}`);
        } catch (error) {
          logger.error('Failed to process DLQ message:', error);
        }
      },
    });

    logger.info('Kafka DLQ consumer started');
  } catch (error) {
    logger.error('Failed to start Kafka DLQ consumer:', error);
  }
}

/**
 * Stop the DLQ consumer gracefully.
 */
export async function stopDlqConsumer(): Promise<void> {
  if (!dlqConsumer) return;
  try {
    await dlqConsumer.disconnect();
    logger.info('Kafka DLQ consumer disconnected');
  } catch (error) {
    logger.error('Error disconnecting Kafka DLQ consumer:', error);
  }
}
