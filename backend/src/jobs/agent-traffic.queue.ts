/**
 * agent-traffic.queue — the AI agent events' nightly upkeep (11 Dec 2026):
 * events older than 90 days are removed (src/agent-traffic/retention.ts), on
 * the shared scheduler queue. Cron: 03:40 every night.
 *
 * The handler is wired into the unified scheduler worker (`scheduler.worker.ts`).
 */

import { scheduleRecurring } from './scheduler.queue';

export const AGENT_EVENTS_PRUNE_JOB = 'agent-events-prune';

scheduleRecurring(AGENT_EVENTS_PRUNE_JOB, '40 3 * * *');
