import { scheduleRecurring } from './scheduler.queue';

// Register daily expiration warning cron (9 AM UTC)
scheduleRecurring('send-expiration-warnings', '0 9 * * *');
