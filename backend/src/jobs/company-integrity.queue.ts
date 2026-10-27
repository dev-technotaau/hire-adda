import logger from '../config/logger';
import { scheduleRecurring } from './scheduler.queue';

export const COMPANY_INTEGRITY_SWEEP_JOB = 'company-integrity-sweep';

// Daily at 03:40 UTC (09:10 IST): look for duplicate and impersonating
// companies the live checks missed, and lapse old requests to join a team
// (services/company-integrity-sweep.ts).
scheduleRecurring(COMPANY_INTEGRITY_SWEEP_JOB, '40 3 * * *', {
  attempts: 3,
  backoff: { type: 'exponential', delay: 10_000 },
});

logger.info('Company integrity sweep scheduled on: scheduler-queue');
