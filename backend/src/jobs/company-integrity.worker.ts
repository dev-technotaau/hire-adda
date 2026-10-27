import type { Job } from 'bullmq';
import logger from '../config/logger';

/** The nightly company integrity sweep (see company-integrity.queue.ts). */
export async function handleCompanyIntegritySweep(job: Job) {
  logger.info(`Company integrity sweep, job ${job.id}`);
  const { runIntegritySweep } = await import('../services/company-integrity-sweep');
  return runIntegritySweep();
}
