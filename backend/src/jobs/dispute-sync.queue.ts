import { scheduleRecurring } from './scheduler.queue';

/**
 * Daily dispute sync cron — fetches the latest disputes from Razorpay
 * and reconciles open/won/lost states. Runs at 03:00 IST = 21:30 UTC.
 *
 * Dispatched from `scheduler.worker.ts` → `handleDisputeSync`.
 */
scheduleRecurring('sync-disputes', '30 21 * * *');
