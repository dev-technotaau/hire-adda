import logger from '../config/logger';
import { scheduleRecurring, schedulerQueue } from './scheduler.queue';

export const JOB_ENGAGEMENT_NUDGE_QUEUE_NAME = 'send-engagement-nudges';

// Re-export the shared scheduler queue, matching the sibling cron modules.
export const jobEngagementNudgeQueue = schedulerQueue;

// Once a day at 09:30. Daily (not hourly) because the worker's own cooldown is
// measured in days — running more often would just no-op against the lock.
scheduleRecurring('send-engagement-nudges', '30 9 * * *', {
  attempts: 3,
  backoff: { type: 'exponential', delay: 5000 },
});

logger.info(`Job Engagement Nudge scheduled on: scheduler-queue`);
