import logger from '../config/logger';
import { scheduleRecurring, schedulerQueue } from './scheduler.queue';

export const SCHEDULED_PUBLISH_QUEUE_NAME = 'check-scheduled-jobs';

// Re-export scheduler queue for backward compatibility
export const scheduledPublishQueue = schedulerQueue;

// Check for scheduled jobs every 5 minutes
scheduleRecurring('check-scheduled-jobs', '*/5 * * * *', {
  attempts: 3,
  backoff: { type: 'exponential', delay: 5000 },
});

logger.info(`Scheduled Publish scheduled on: scheduler-queue`);
