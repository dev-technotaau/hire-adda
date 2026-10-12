import logger from '../config/logger';
import { scheduleRecurring, schedulerQueue } from './scheduler.queue';

export const JOB_ALERT_QUEUE_NAME = 'process-alerts';

// Re-export scheduler queue for backward compatibility
export const jobAlertQueue = schedulerQueue;

// Process job alerts every hour
scheduleRecurring('process-alerts', '0 * * * *', {
  attempts: 3,
  backoff: { type: 'exponential', delay: 5000 },
});

logger.info(`Job Alert scheduled on: scheduler-queue`);
