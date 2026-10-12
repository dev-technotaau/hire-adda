import { scheduleRecurring } from './scheduler.queue';

/**
 * WhatsApp periodic jobs (registered on the shared scheduler-queue):
 *  - `wa-sync-templates`          every 6h     — refresh template status/quality from Meta.
 *  - `wa-run-scheduled-campaigns` every minute — launch campaigns whose scheduledAt arrived.
 *  - `wa-sync-channel-health`     every 15m    — pull live quality rating + tier from Meta.
 *  - `wa-prune-retention`         daily 03:30  — delete messages/events past the retention window.
 *  - `wa-event-recovery`          every 5m     — re-enqueue stuck inbound webhook events.
 *  - `wa-campaign-recovery`       every 10m    — heal RUNNING campaigns (complete / re-batch).
 *  - `wa-drip-tick`               every 5m     — advance due SEQUENCE (drip) recipients.
 *  - `wa-scheduled-tick`          every minute — dispatch due send-later scheduled messages.
 *  - `wa-recurring-tick`          hourly       — re-run recurring campaigns whose nextRunAt arrived.
 * All are dispatched from `scheduler.worker.ts`.
 */
scheduleRecurring('wa-sync-templates', '0 */6 * * *');

scheduleRecurring('wa-run-scheduled-campaigns', '* * * * *');

scheduleRecurring('wa-sync-channel-health', '*/15 * * * *');

scheduleRecurring('wa-prune-retention', '30 3 * * *');

scheduleRecurring('wa-event-recovery', '*/5 * * * *');

scheduleRecurring('wa-campaign-recovery', '*/10 * * * *');

scheduleRecurring('wa-drip-tick', '*/5 * * * *');

scheduleRecurring('wa-scheduled-tick', '* * * * *');

scheduleRecurring('wa-recurring-tick', '0 * * * *');
