import type { Job } from 'bullmq';
import logger from '../config/logger';

/** The Assisted Hiring sweep (see assisted-hiring.queue.ts). */
export async function handleAssistedHiringSweep(job: Job) {
  logger.debug(`Assisted hiring sweep, job ${job.id}`);
  const { runAssistedHiringSweep } = await import('../services/assisted-hiring-sla');
  return runAssistedHiringSweep();
}
