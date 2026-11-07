import logger from '../config/logger';
import { scheduleRecurring } from './scheduler.queue';

export const AUDIT_SEAL_PENDING_JOB = 'audit-seal-pending';
export const AUDIT_SEAL_CHECK_JOB = 'audit-seal-check';

// Every 10 minutes: seal with the key the audit entries not yet sealed with
// it (from before seals, or written without the key). Does nothing until
// AUDIT_SEAL_KEY is set, and next to nothing once all are (services/audit-seal.ts).
scheduleRecurring(AUDIT_SEAL_PENDING_JOB, '*/10 * * * *', {
  attempts: 2,
  backoff: { type: 'exponential', delay: 30_000 },
});

// Daily at 22:15 UTC (03:45 IST): check the last two days' entries and the
// next 5,000 older ones against their seals; a changed entry alerts the super admins.
scheduleRecurring(AUDIT_SEAL_CHECK_JOB, '15 22 * * *', {
  attempts: 2,
  backoff: { type: 'exponential', delay: 60_000 },
});

logger.info('Audit seal jobs scheduled on: scheduler-queue');
