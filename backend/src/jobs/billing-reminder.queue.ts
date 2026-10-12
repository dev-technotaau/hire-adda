import { scheduleRecurring } from './scheduler.queue';

/**
 * Daily billing reminder cron — sends 7d / 3d / 1d renewal reminders for:
 *   - Active subscriptions
 *   - Active one-time entitlements with `autoRenew=true`
 *
 * Dispatched from `scheduler.worker.ts` → `handleBillingReminder`.
 *
 * Schedule: 09:00 IST every day = 03:30 UTC.
 */
scheduleRecurring('send-billing-reminders', '30 3 * * *');
