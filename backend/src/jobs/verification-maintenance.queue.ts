import logger from '../config/logger';
import { scheduleRecurring } from './scheduler.queue';

export const VERIFICATION_MAINTENANCE_JOB = 'verification-maintenance';

// Daily at 04:20 UTC (09:50 IST): delete the verification files the retention
// rule no longer keeps, remind and expire two-year badges, and alert super
// admins about GSTIN re-checks due, without any paid registry lookup
// (services/verification-maintenance.ts).
scheduleRecurring(VERIFICATION_MAINTENANCE_JOB, '20 4 * * *', {
  attempts: 3,
  backoff: { type: 'exponential', delay: 10_000 },
});

logger.info('Verification maintenance scheduled on: scheduler-queue');
