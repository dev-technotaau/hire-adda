import logger from '../config/logger';
import { scheduleRecurring, schedulerQueue } from './scheduler.queue';

export const DB_BACKUP_JOB_NAME = 'db-backup';
export const BACKUP_CLEANUP_JOB_NAME = 'backup-cleanup';

// Re-export scheduler queue for backward compatibility
export const backupQueue = schedulerQueue;

// Database backup → R2 — daily at 2:00 AM UTC
scheduleRecurring(DB_BACKUP_JOB_NAME, '0 2 * * *', {
  attempts: 2,
  backoff: { type: 'exponential', delay: 10000 },
});

// Backup cleanup (delete old R2 backups) — weekly on Sunday at 4:00 AM UTC
scheduleRecurring(BACKUP_CLEANUP_JOB_NAME, '0 4 * * 0', {
  attempts: 2,
  backoff: { type: 'exponential', delay: 5000 },
});

logger.info(
  'Backup jobs scheduled on: scheduler-queue (db-backup@2AM-UTC, backup-cleanup@Sun4AM-UTC)'
);
