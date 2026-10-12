import logger from '../config/logger';
import { scheduleRecurring, schedulerQueue } from './scheduler.queue';

export const WEEKLY_DIGEST_QUEUE_NAME = 'send-weekly-digest';

// Re-export scheduler queue for backward compatibility
export const weeklyDigestQueue = schedulerQueue;

// Run weekly digest every Monday at 9:00 AM
scheduleRecurring('send-weekly-digest', '0 9 * * 1', {
  attempts: 3,
  backoff: { type: 'exponential', delay: 10000 },
});

logger.info(`Weekly Digest scheduled on: scheduler-queue`);
