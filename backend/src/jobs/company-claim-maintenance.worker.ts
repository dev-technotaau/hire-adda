import type { Job } from 'bullmq';
import logger from '../config/logger';

/** The daily company claim upkeep (see company-claim-maintenance.queue.ts). */
export async function handleCompanyClaimMaintenance(job: Job) {
  logger.info(`Company claim upkeep, job ${job.id}`);
  const { runClaimMaintenance } = await import('../services/company-claim-admin.service');
  return runClaimMaintenance();
}
