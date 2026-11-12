import type { Job } from 'bullmq';
import logger from '../config/logger';

/** The daily verification upkeep (see verification-maintenance.queue.ts). */
export async function handleVerificationMaintenance(job: Job) {
  logger.info(`Verification maintenance, job ${job.id}`);
  const { runVerificationMaintenance } = await import('../services/verification-maintenance');
  return runVerificationMaintenance();
}
