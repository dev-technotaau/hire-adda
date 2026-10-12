import logger from '../config/logger';
import { scheduleRecurring, schedulerQueue } from './scheduler.queue';

export const PROFILE_REMINDER_QUEUE_NAME = 'send-profile-reminders';

// Re-export scheduler queue for backward compatibility
export const profileReminderQueue = schedulerQueue;

// Run profile completion reminders weekly on Mondays at 10 AM
scheduleRecurring('send-profile-reminders', '0 10 * * 1', {
  attempts: 3,
  backoff: { type: 'exponential', delay: 5000 },
});

logger.info(`Profile Reminder scheduled on: scheduler-queue`);
