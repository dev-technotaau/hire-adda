import logger from '../config/logger';
import { scheduleRecurring, schedulerQueue } from './scheduler.queue';

export const JOB_EXPIRATION_QUEUE_NAME = 'check-expired-jobs';

// Re-export scheduler queue for backward compatibility
export const jobExpirationQueue = schedulerQueue;

// Expire jobs past their deadline every 15 minutes (task 0.4; was 6-hourly).
// Search hides them the moment the deadline passes; this closes them.
scheduleRecurring('check-expired-jobs', '*/15 * * * *', {
  attempts: 3,
  backoff: { type: 'exponential', delay: 5000 },
});

logger.info(`Job Expiration scheduled on: scheduler-queue`);
