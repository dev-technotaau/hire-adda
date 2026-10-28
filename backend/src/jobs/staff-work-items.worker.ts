import type { Job } from 'bullmq';
import logger from '../config/logger';

/** Settle staff notifications about handled work (see staff-work-items.queue.ts). */
export async function handleSettleStaffNotifications(job: Job) {
  logger.debug(`Settling staff notifications, job ${job.id}`);
  const { settleWorkItems } = await import('../services/staff-work-items');
  return { settled: await settleWorkItems() };
}
