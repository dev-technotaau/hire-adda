import { scheduleRecurring } from './scheduler.queue';

/**
 * Vendor lead expiry cron — runs hourly to flip PENDING leads past
 * their `expiresAt` to status EXPIRED.
 *
 * Vendors get 14 days by default to respond to a lead before it's
 * removed from their inbox; the employer-side UI shows responded /
 * expired status so they know whether to follow up elsewhere.
 *
 * Dispatched from `scheduler.worker.ts` → `handleVendorLeadExpiry`.
 */
scheduleRecurring('vendor-lead-expiry-sweep', '0 * * * *');
