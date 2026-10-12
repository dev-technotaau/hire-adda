import { scheduleRecurring } from './scheduler.queue';

/**
 * Daily settlement sync cron — fetches yesterday's settlements from
 * Razorpay and persists them. Runs at 02:00 IST = 20:30 UTC.
 *
 * Dispatched from `scheduler.worker.ts` → `handleSettlementSync`.
 */
scheduleRecurring('sync-settlements', '30 20 * * *');
