import { scheduleRecurring } from './scheduler.queue';

/**
 * Payment retry processor + auto-expire + auto-renew sweep.
 *
 * Runs every 10 minutes via the scheduler queue (per plan §3.7 line 268).
 * Dispatched in `scheduler.worker.ts` → `handlePaymentRetry`.
 */
scheduleRecurring('process-payment-retries', '*/10 * * * *');

/**
 * Hourly auto-expire pending orders that exceed their TTL.
 */
scheduleRecurring('expire-pending-orders', '15 * * * *');

/**
 * Hourly close of subscription checkouts nobody paid within their window
 * (`subscription.service` → `expireAbandonedCheckouts`).
 */
scheduleRecurring('expire-subscription-checkouts', '45 * * * *');

/**
 * Daily auto-renew sweep for one-time plans with autoRenew=true.
 * Runs at 06:00 IST = 00:30 UTC.
 */
scheduleRecurring('auto-renew-one-time-plans', '30 0 * * *');
