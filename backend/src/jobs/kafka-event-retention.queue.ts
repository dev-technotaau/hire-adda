import logger from '../config/logger';
import { scheduleRecurring } from './scheduler.queue';

export const KAFKA_EVENT_RETENTION_JOB = 'prune-kafka-events';

// Daily at 03:40 UTC (09:10 IST), between the backups and the morning digests.
scheduleRecurring(KAFKA_EVENT_RETENTION_JOB, '40 3 * * *', {
  attempts: 3,
  backoff: { type: 'exponential', delay: 10_000 },
});

logger.info('Kafka event retention scheduled on: scheduler-queue');
