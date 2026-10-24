import logger from '../config/logger';
import { scheduleRecurring } from './scheduler.queue';

export const JOB_MATCH_RETENTION_JOB = 'prune-job-matches';

// Daily at 03:50 UTC (09:20 IST), after the Kafka event prune.
scheduleRecurring(JOB_MATCH_RETENTION_JOB, '50 3 * * *', {
  attempts: 3,
  backoff: { type: 'exponential', delay: 10_000 },
});

logger.info('Job match retention scheduled on: scheduler-queue');
