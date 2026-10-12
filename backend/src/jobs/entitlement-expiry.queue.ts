import { scheduleRecurring } from './scheduler.queue';

/**
 * Hourly entitlement expiry sweep cron (xx:15).
 *
 * Marks `Entitlement.status` from ACTIVE → EXPIRED for any rows whose
 * `validUntil` is in the past, and matures scheduled downgrades.
 * Hourly (was daily) so a plan expiring mid-day doesn't leave the user
 * planless for up to 24h before their scheduled downgrade matures.
 * Dispatched from `scheduler.worker.ts`. (The old daily schedule needs no
 * removal step: the job name is its scheduler id, so this replaces it.)
 */
scheduleRecurring('sweep-expired-entitlements', '15 * * * *');
