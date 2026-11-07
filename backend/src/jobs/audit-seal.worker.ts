import type { Job } from 'bullmq';
import logger from '../config/logger';

/** Seal the audit entries not yet sealed with the key (see audit-seal.queue.ts). */
export async function handleAuditSealPending(job: Job) {
  logger.debug(`Audit seal pending entries, job ${job.id}`);
  const { sealPendingEntries } = await import('../services/audit-seal');
  return sealPendingEntries();
}

/**
 * The daily integrity check (see audit-seal.queue.ts): the seals, as before,
 * and now the chain, its anchors and the gaps too (audit/integrity.ts).
 */
export async function handleAuditSealCheck(job: Job) {
  logger.info(`Audit integrity check, job ${job.id}`);
  const { runIntegrityCheck } = await import('../audit/integrity');
  return runIntegrityCheck('daily');
}
