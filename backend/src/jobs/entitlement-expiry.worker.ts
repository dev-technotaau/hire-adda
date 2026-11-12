import type { Job } from 'bullmq';
import { expireOverdueEntitlements } from '../services/entitlement.service';
import logger from '../config/logger';

export async function handleEntitlementExpiry(job: Job): Promise<{ expired: number }> {
  logger.info(`Entitlement expiry sweep ${job.id} starting`);
  const result = await expireOverdueEntitlements();
  logger.info(`Entitlement expiry sweep complete — ${result.expired} entitlements expired`);
  // Plans with team seats ending within a week: the owner hears who would lose access
  const { warnBeforeSeatsEnd } = await import('../services/team-seat-notices');
  const warned = await warnBeforeSeatsEnd();
  if (warned > 0) logger.info(`Team seats ending: ${warned} companies warned`);
  return result;
}
