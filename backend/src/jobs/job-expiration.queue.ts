import logger from '../config/logger';
import { scheduleRecurring, schedulerQueue } from './scheduler.queue';

export const JOB_EXPIRATION_QUEUE_NAME = 'check-expired-jobs';

// Re-export scheduler queue for backward compatibility
export const jobExpirationQueue = schedulerQueue;

// Add repeatable job to check for expired jobs every 6 hours
scheduleRecurring('check-expired-jobs', '0 */6 * * *', {
  attempts: 3,
  backoff: { type: 'exponential', delay: 5000 },
});

logger.info(`Job Expiration scheduled on: scheduler-queue`);
