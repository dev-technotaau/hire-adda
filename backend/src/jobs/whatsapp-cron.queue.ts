import { scheduleRecurring } from './scheduler.queue';

/**
 * WhatsApp periodic jobs (registered on the shared scheduler-queue):
 *  - `wa-sync-templates`          every 6h     — refresh template status/quality from Meta.
 *  - `wa-run-scheduled-campaigns` every minute — launch campaigns whose scheduledAt arrived.
 *  - `wa-sync-channel-health`     every 15m    — pull live quality rating + tier from Meta.
 *  - `wa-prune-retention`         hourly :30   — delete messages/events past the retention window.
 *  - `wa-event-recovery`          every 5m     — re-enqueue stuck inbound webhook events.
 *  - `wa-campaign-recovery`       every 10m    — heal RUNNING campaigns (complete / re-batch).
 *  - `wa-drip-tick`               every 5m     — advance due SEQUENCE (drip) recipients.
 *  - `wa-scheduled-tick`          every minute — dispatch due send-later scheduled messages.
 *  - `wa-recurring-tick`          hourly       — re-run recurring campaigns whose nextRunAt arrived.
 *  - `wa-media-reconcile`         daily 04:10  — delete archived R2 media no message references.
 *  - `wa-webhook-heartbeat`       every 15m    — alert when Meta stops delivering webhooks.
 *  - `wa-click-rollup`            daily 03:00  — aggregate raw link clicks before the prune deletes them.
 *  - `wa-message-rollup`          hourly :05   — aggregate message volume/cost so history survives the prune.
 *  - `wa-meta-cost-sync`          daily 04:30  — persist Meta's own billed volume/cost per day.
 *  - `wa-weekly-report`           Mon 06:00    — fan the weekly performance digest out to webhooks.
 *  - `wa-capi-dispatch`           every 5m     — send queued conversions to Meta's Conversions API.
 *  - `wa-account-checks`          daily 05:15  — Flows keys, display names, blue tick, marketing status.
 *  - `wa-routing-tick`            every minute — route waiting chats, check SLAs.
 *  - `wa-score-housekeeping`      daily 03:20  — lead-score window and history, old automation runs.
 *  - `wa-automation-tick`         every minute — automation waits that are over, time triggers.
 * All are dispatched from `scheduler.worker.ts`.
 */
scheduleRecurring('wa-sync-templates', '0 */6 * * *');

scheduleRecurring('wa-run-scheduled-campaigns', '* * * * *');

scheduleRecurring('wa-sync-channel-health', '*/15 * * * *');

// Hourly: the prune works to a wall-clock budget (WA_PRUNE_BUDGET_MS), so the
// drain rate comes from the number of passes, and a short pass keeps the shared
// scheduler queue moving. The scheduler (id = name) takes the new pattern in place.
scheduleRecurring('wa-prune-retention', '30 * * * *');

scheduleRecurring('wa-event-recovery', '*/5 * * * *');

scheduleRecurring('wa-campaign-recovery', '*/10 * * * *');

scheduleRecurring('wa-drip-tick', '*/5 * * * *');

scheduleRecurring('wa-scheduled-tick', '* * * * *');

scheduleRecurring('wa-recurring-tick', '0 * * * *');

scheduleRecurring('wa-media-reconcile', '10 4 * * *');

scheduleRecurring('wa-webhook-heartbeat', '*/15 * * * *');

scheduleRecurring('wa-click-rollup', '0 3 * * *');

scheduleRecurring('wa-message-rollup', '5 * * * *');

scheduleRecurring('wa-meta-cost-sync', '30 4 * * *');

scheduleRecurring('wa-weekly-report', '0 6 * * 1');

scheduleRecurring('wa-capi-dispatch', '*/5 * * * *');

scheduleRecurring('wa-account-checks', '15 5 * * *');

scheduleRecurring('wa-routing-tick', '* * * * *');

scheduleRecurring('wa-score-housekeeping', '20 3 * * *');

scheduleRecurring('wa-automation-tick', '* * * * *');
