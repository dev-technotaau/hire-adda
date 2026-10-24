import logger from '../config/logger';
import { scheduleRecurring } from './scheduler.queue';

export const COMPANY_CLAIM_MAINTENANCE_JOB = 'company-claim-maintenance';

// Daily at 04:20 UTC (09:50 IST): expire stale claim links, drop account
// details held for a code nobody entered, and delete the documents of claims
// closed for 90 days (services/company-claim-admin.service.ts).
scheduleRecurring(COMPANY_CLAIM_MAINTENANCE_JOB, '20 4 * * *', {
  attempts: 3,
  backoff: { type: 'exponential', delay: 10_000 },
});

logger.info('Company claim upkeep scheduled on: scheduler-queue');
