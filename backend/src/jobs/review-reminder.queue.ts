import { scheduleRecurring } from './scheduler.queue';

// Register daily review reminder cron (10 AM UTC)
scheduleRecurring('send-review-reminders', '0 10 * * *');
