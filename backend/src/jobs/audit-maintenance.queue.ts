import logger from '../config/logger';
import { scheduleRecurring } from './scheduler.queue';

/**
 * The audit trail's upkeep (backend/src/audit, 6 Nov 2026). Times are UTC.
 * The seal jobs (seal what isn't, and the daily integrity check) are in
 * audit-seal.queue.ts.
 */
export const AUDIT_JOBS = {
  alerts: 'audit-alerts',
  stream: 'audit-stream',
  chain: 'audit-chain',
  mirror: 'audit-mirror',
  systemSummary: 'audit-system-summary',
  anchor: 'audit-anchor',
  retention: 'audit-retention',
  weeklySummary: 'audit-weekly-summary',
  /** One-off: an export too large to write while the person waits */
  exportRun: 'audit-export-run',
  /** One-off: an integrity check started from the audit page */
  integrityRun: 'audit-integrity-run',
} as const;

const quick = { attempts: 1 } as const;
const daily = { attempts: 2, backoff: { type: 'exponential' as const, delay: 60_000 } };

// Every minute: the alert rules over new entries; streaming, when it's on
scheduleRecurring(AUDIT_JOBS.alerts, '* * * * *', quick);
scheduleRecurring(AUDIT_JOBS.stream, '* * * * *', quick);
// Every 5 minutes: chain the entries sealed since
scheduleRecurring(AUDIT_JOBS.chain, '*/5 * * * *', quick);
// Every 10 minutes: copy the modules' new history rows into the trail
scheduleRecurring(AUDIT_JOBS.mirror, '3-59/10 * * * *', quick);
// Hourly at :05: sum up the hour before's jobs, webhooks and consumers
scheduleRecurring(AUDIT_JOBS.systemSummary, '5 * * * *', daily);
// 18:40 UTC (00:10 IST): keep yesterday's chain head off-site
scheduleRecurring(AUDIT_JOBS.anchor, '40 18 * * *', daily);
// 21:30 UTC (03:00 IST): archive closed months, take out what's past its
// time, delete expired archives and exports, pseudonymise deleted accounts
scheduleRecurring(AUDIT_JOBS.retention, '30 21 * * *', daily);
// Mondays 03:30 UTC (09:00 IST): last week's summary to the super admins
scheduleRecurring(AUDIT_JOBS.weeklySummary, '30 3 * * 1', daily);

logger.info('Audit maintenance jobs scheduled on: scheduler-queue');
