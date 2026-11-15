/**
 * visitor-analytics.queue — the visitor analytics' hourly check of what
 * needs attention (src/tracking/visits/attention.ts), on the shared
 * scheduler queue. Cron: 12 minutes past every hour.
 *
 * The handler is wired into the unified scheduler worker (`scheduler.worker.ts`).
 */

import { scheduleRecurring } from './scheduler.queue';

export const ANALYTICS_ATTENTION_JOB = 'analytics-attention-check';

scheduleRecurring(ANALYTICS_ATTENTION_JOB, '12 * * * *');
