import logger from '../config/logger';
import { workerLeader } from './worker-leader';

// Import the periodic queue files: each declares its recurring jobs with
// scheduleRecurring(), and initializeWorkers() registers them (idempotent, on
// every instance).
import './job-expiration.queue';
import './job-engagement-nudge.queue';
import './token-cleanup.queue';
import './session-expiry.queue';
import './sla-check.queue';
import './job-alert.queue';
import './job-recommendation-digest.queue';
import './recurring-digests.queue';
import './profile-reminder.queue';
import './scheduled-publish.queue';
import './weekly-digest.queue';
import './data-export.queue';
import './expiration-warning.queue';
import './review-reminder.queue';
import './stale-profile.queue';
import './untouched-profile.queue';
import './employer-onboarding-reminder.queue';
import './contact-verification-reminder.queue';
import './job-visits.queue';
import './kafka-event-retention.queue';
import './job-match-retention.queue';
import './company-claim-maintenance.queue';
import './company-integrity.queue';
import './verification-maintenance.queue';
import './audit-seal.queue';
import './audit-maintenance.queue';
import './assisted-hiring.queue';
import './staff-work-items.queue';
import './support-cron.queue';
import './billing-reminder.queue';
import './invoice-generation.queue';
import './entitlement-expiry.queue';
import './settlement-sync.queue';
import './dispute-sync.queue';
import './subscription-renewal.queue';
import './payment-status-poll.queue';
import './payment-retry.queue';
import './webhook-retry-sweep.queue';
import './webhook-deliveries.queue';
import './vendor-lead-expiry.queue';
import './search-history.queue';
import './follower-notify.queue';
import './review-cron.queue';
import './whatsapp-cron.queue';
import './email-cron.queue';
import './admin-pbac-cron.queue';
import './search-upkeep.queue';
import './visitor-analytics.queue';
import './community.queue';
import './account-deletion.queue';
import './agent-traffic.queue';

// Registers the recurring jobs the queue files above declared
import { syncRecurringJobs } from './scheduler.queue';

/**
 * Register the declared recurring jobs and delete retired ones. All periodic
 * jobs live in the single scheduler queue.
 */
async function registerRecurringJobs(): Promise<void> {
  try {
    const { registered, removed, unknown } = await syncRecurringJobs();
    logger.info(
      `Scheduler: ${registered} recurring job(s) registered` +
        (removed > 0 ? `, ${removed} retired removed` : '')
    );
    if (unknown.length > 0) {
      // Usually jobs a newer version added, seen by an older pod mid-deploy. A
      // job taken out of the code belongs in RETIRED_RECURRING_JOBS.
      logger.info(
        `Scheduler: left ${unknown.length} recurring job(s) this version doesn't declare: ` +
          unknown.join(', ')
      );
    }
  } catch (error) {
    logger.error('Failed to register recurring jobs on scheduler-queue:', error);
  }
}

/**
 * Initialize BullMQ workers via leader election.
 * Only the leader instance creates Worker objects (blocking Redis connections).
 * The standby instance runs in API-only mode and auto-promotes if the leader dies.
 */
export async function initializeWorkers(): Promise<void> {
  await registerRecurringJobs();
  const isLeader = await workerLeader.tryBecomeLeader();
  logger.info(
    isLeader
      ? 'This instance is the BullMQ worker leader'
      : 'This instance is in standby mode (another instance is the worker leader)'
  );
}

/**
 * Shutdown: stop workers + release leader lock.
 */
export async function closeAllWorkers(): Promise<void> {
  // Tell long-running batch loops to yield BEFORE we wait on them. A campaign
  // batch can hold the worker for minutes; without this the shutdown always ran
  // out its hard deadline and the process was killed mid-send.
  const { beginWorkerShutdown } = await import('./whatsapp-campaign.worker');
  beginWorkerShutdown();
  await workerLeader.shutdown();
  logger.info('BullMQ worker leader shutdown complete');
}
