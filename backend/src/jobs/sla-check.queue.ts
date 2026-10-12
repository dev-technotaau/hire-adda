import logger from '../config/logger';
import { scheduleRecurring, schedulerQueue } from './scheduler.queue';

export const SLA_CHECK_QUEUE_NAME = 'check-sla-breaches';

// Re-export scheduler queue for backward compatibility
export const slaCheckQueue = schedulerQueue;

// Check SLA breaches every 15 minutes
scheduleRecurring('check-sla-breaches', '*/15 * * * *', {
  attempts: 3,
  backoff: { type: 'exponential', delay: 5000 },
});

logger.info(`SLA Check scheduled on: scheduler-queue`);
