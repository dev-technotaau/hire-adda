import { scheduleRecurring } from './scheduler.queue';

/**
 * Webhooks v2 upkeep (11 Nov 2026, services/webhooks/deliver.ts), dispatched
 * from scheduler.worker.ts:
 *   - every minute, the deliveries that are due and not held are queued (a
 *     job lost with Redis, or a retry whose delayed job is gone, still goes);
 *   - every night (03:20 IST), delivery records past the retention period
 *     are deleted, with what they sent, and rotated-out secrets that expired.
 * (The older `webhook-retry-sweep` is Razorpay's inbound events.)
 */
scheduleRecurring('webhook-delivery-sweep', '* * * * *');
scheduleRecurring('webhook-delivery-cleanup', '50 21 * * *');
