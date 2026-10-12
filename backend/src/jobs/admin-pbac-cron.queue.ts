import { scheduleRecurring } from './scheduler.queue';

/**
 * Housekeeping crons for the admin PBAC system.
 *
 * Both jobs are HYGIENE ONLY — nothing here is load-bearing for correctness:
 *
 *   • Expired grants and role assignments already authorise nothing:
 *     `permission.service.ts#liveWindow` filters on `expiresAt` at read
 *     time, so a time-boxed grant lapses the moment its clock runs out
 *     whether or not this sweep has run. Deleting the dead rows just keeps
 *     the control-centre counts honest.
 *
 *   • Expired resource locks are likewise invisible to
 *     `resource-lock.service.ts`, which filters on `expiresAt > now`.
 *
 * That ordering matters: if the sweep were the thing that enforced expiry,
 * a stalled worker would silently extend everyone's access.
 *
 * Dispatched from `scheduler.worker.ts`.
 */

// Locks live ~45s, so a 10-minute sweep is plenty to stop the table growing
// while staying far below anything that would matter operationally.
scheduleRecurring('pbac-sweep-locks', '*/10 * * * *');

// Grant expiry + activity-log retention, hourly at xx:25 (offset from the
// other hourly sweeps at :00/:15/:30 so they don't pile onto one minute).
scheduleRecurring('pbac-sweep-grants', '25 * * * *');
