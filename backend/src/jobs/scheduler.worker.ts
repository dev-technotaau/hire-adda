import type { Job } from 'bullmq';
import { Worker } from './audited-worker';
import { redis } from '../config/redis';
import { env } from '../config/env';
import logger from '../config/logger';
import { SCHEDULER_QUEUE_NAME } from './scheduler.queue';
import { withExtractedContext, SpanKind } from '../utils/trace-propagation';
import { handleJobExpiration } from './job-expiration.worker';
import { handleJobEngagementNudge } from './job-engagement-nudge.worker';
import { handleTokenCleanup } from './token-cleanup.worker';
import { handleSessionExpiry } from './session-expiry.worker';
import { handleJobAlert } from './job-alert.worker';
import { handleJobRecommendationDigest } from './job-recommendation-digest.worker';
import {
  handleFollowedCompanyJobsDigest,
  handleProfileViewsDigest,
  handleSavedJobsClosingDigest,
  handleCandidateRecommendationsDigest,
  handleApplicationsAwaitingDigest,
  handleCvSearchAlertsDigest,
} from './recurring-digests.worker';
import { handleSlaCheck } from './sla-check.worker';
import { handleProfileReminder } from './profile-reminder.worker';
import { handleScheduledPublish } from './scheduled-publish.worker';
import { handleWeeklyDigest } from './weekly-digest.worker';
import { handleDataExport, handleExportCleanup } from './data-export.worker';
import { handleExpirationWarning } from './expiration-warning.worker';
import { handleReviewReminder } from './review-reminder.worker';
import { handleStaleProfileCheck } from './stale-profile.worker';
import { handleUntouchedProfileReminders } from './untouched-profile.worker';
import { handleEmployerOnboardingReminders } from './employer-onboarding-reminder.worker';
import { handleContactVerificationReminders } from './contact-verification-reminder.worker';
import { handleJobVisits } from './job-visits.worker';
import { handleKafkaEventRetention } from './kafka-event-retention.worker';
import { handleJobMatchRetention } from './job-match-retention.worker';
import { handleCompanyClaimMaintenance } from './company-claim-maintenance.worker';
import { handleCompanyIntegritySweep } from './company-integrity.worker';
import { handleVerificationMaintenance } from './verification-maintenance.worker';
import { handleAuditSealCheck, handleAuditSealPending } from './audit-seal.worker';
import {
  handleAuditAlerts,
  handleAuditAnchor,
  handleAuditChain,
  handleAuditExportRun,
  handleAuditIntegrityRun,
  handleAuditMirror,
  handleAuditRetention,
  handleAuditStream,
  handleAuditSystemSummary,
  handleAuditWeeklySummary,
} from './audit-maintenance.worker';
import { handleAssistedHiringSweep } from './assisted-hiring.worker';
import { handleSettleStaffNotifications } from './staff-work-items.worker';
import {
  handleSupportSlaSweep,
  handleSupportSurveyDispatch,
  handleSupportAutoClose,
  handleHiringEnquiryFollowUps,
} from './support-maintenance.worker';
import { handleBillingReminder } from './billing-reminder.worker';
import { handleEntitlementExpiry } from './entitlement-expiry.worker';
import { handleSettlementSync } from './settlement-sync.worker';
import { handleDisputeSync } from './dispute-sync.worker';
import { handleSubscriptionRenewal } from './subscription-renewal.worker';
import { handlePaymentStatusSweep } from './payment-status-poll.worker';
import {
  handlePaymentRetry,
  handleExpirePendingOrders,
  handleExpireSubscriptionCheckouts,
  handleAutoRenewOneTimePlans,
} from './payment-retry.worker';
import { handleWebhookRetrySweep } from './webhook-retry-sweep.worker';
import { handlePbacSweepGrants, handlePbacSweepLocks } from './admin-pbac-cron.worker';
import { handleVendorLeadExpiry, handleVendorHireFollowUp } from './vendor-lead-expiry.worker';
import { handleSearchHistorySweep } from './search-history.worker';
import {
  handleJobLandingsRebuild,
  handleSearchIntegrityCheck,
  handleSearchSuggestionsRebuild,
  handleSuggestionRecordsRewrite,
} from './search-upkeep.worker';
import { handleReviewIndustryAverages, handleReviewAggregateSweep } from './review-cron.worker';
import {
  handleWaSyncTemplates,
  handleWaScheduledCampaigns,
  handleWaSyncChannelHealth,
  handleWaPruneRetention,
  handleWaEventRecovery,
  handleWaCampaignRecovery,
  handleWaDripTick,
  handleWaScheduledTick,
  handleWaRecurringTick,
  handleWaMediaReconcile,
  handleWaWebhookHeartbeat,
  handleWaClickRollup,
  handleWaMessageRollup,
  handleWaMetaCostSync,
  handleWaWeeklyReport,
  handleWaCapiDispatch,
  handleWaAccountChecks,
  handleWaRoutingTick,
  handleWaScoreHousekeeping,
  handleWaAutomationTick,
} from './whatsapp-cron.worker';
import {
  handleEmailScheduledCampaigns,
  handleEmailRecurringTick,
  handleEmailDripTick,
  handleEmailScheduledTick,
  handleEmailCampaignRecovery,
  handleEmailPruneRetention,
  handleEmailDeliverabilityVerify,
  handleEmailBulkCleanup,
} from './email-cron.worker';

/**
 * Combined scheduler worker — processes ALL periodic/cron jobs through
 * a single BullMQ Worker (1 blocking Redis connection) instead of many
 * separate Workers.
 */
export function createSchedulerWorker(): Worker {
  const worker = new Worker(
    SCHEDULER_QUEUE_NAME,
    async (job: Job) => {
      const traceCtx = (job.data as Record<string, any>)?._traceContext || {};
      return withExtractedContext(
        traceCtx,
        `bullmq.process ${job.name}`,
        SpanKind.CONSUMER,
        async () => {
          switch (job.name) {
            case 'check-expired-jobs':
              return handleJobExpiration(job);
            case 'send-engagement-nudges':
              return handleJobEngagementNudge(job);
            case 'cleanup-tokens':
              return handleTokenCleanup(job);
            case 'expire-sessions':
              return handleSessionExpiry(job);
            case 'process-alerts':
              return handleJobAlert(job);
            case 'send-job-recommendations':
              return handleJobRecommendationDigest(job);
            case 'digest-saved-jobs-closing':
              return handleSavedJobsClosingDigest(job);
            case 'digest-applications-awaiting':
              return handleApplicationsAwaitingDigest(job);
            case 'digest-followed-companies':
              return handleFollowedCompanyJobsDigest(job);
            case 'digest-candidate-recommendations':
              return handleCandidateRecommendationsDigest(job);
            case 'digest-cv-search-alerts':
              return handleCvSearchAlertsDigest(job);
            case 'digest-profile-views':
              return handleProfileViewsDigest(job);
            case 'check-sla-breaches':
              return handleSlaCheck(job);
            case 'send-profile-reminders':
              return handleProfileReminder(job);
            case 'check-scheduled-jobs':
              return handleScheduledPublish(job);
            case 'send-weekly-digest':
              return handleWeeklyDigest(job);
            case 'export-data':
              return handleDataExport(job);
            case 'export-cleanup':
              return handleExportCleanup(job);
            case 'send-expiration-warnings':
              return handleExpirationWarning(job);
            case 'send-review-reminders':
              return handleReviewReminder(job);
            case 'check-stale-profiles':
              return handleStaleProfileCheck(job);
            case 'remind-untouched-profiles':
              return handleUntouchedProfileReminders(job);
            case 'remind-unfinished-employer-onboarding':
              return handleEmployerOnboardingReminders(job);
            case 'remind-contact-verification':
              return handleContactVerificationReminders(job);
            case 'count-job-visits':
              return handleJobVisits(job);
            case 'prune-kafka-events':
              return handleKafkaEventRetention(job);
            case 'prune-job-matches':
              return handleJobMatchRetention(job);
            case 'company-claim-maintenance':
              return handleCompanyClaimMaintenance(job);
            case 'company-integrity-sweep':
              return handleCompanyIntegritySweep(job);
            case 'verification-maintenance':
              return handleVerificationMaintenance(job);
            case 'audit-seal-pending':
              return handleAuditSealPending(job);
            case 'audit-seal-check':
              return handleAuditSealCheck(job);
            case 'audit-alerts':
              return handleAuditAlerts();
            case 'audit-stream':
              return handleAuditStream();
            case 'audit-chain':
              return handleAuditChain();
            case 'audit-mirror':
              return handleAuditMirror();
            case 'audit-system-summary':
              return handleAuditSystemSummary();
            case 'audit-anchor':
              return handleAuditAnchor();
            case 'audit-retention':
              return handleAuditRetention(job);
            case 'audit-weekly-summary':
              return handleAuditWeeklySummary();
            case 'audit-export-run':
              return handleAuditExportRun(job);
            case 'audit-integrity-run':
              return handleAuditIntegrityRun();
            case 'assisted-hiring-sla':
              return handleAssistedHiringSweep(job);
            case 'settle-staff-notifications':
              return handleSettleStaffNotifications(job);
            case 'support-sla-sweep':
              return handleSupportSlaSweep(job);
            case 'support-survey-dispatch':
              return handleSupportSurveyDispatch(job);
            case 'support-auto-close':
              return handleSupportAutoClose(job);
            case 'hiring-enquiry-followups':
              return handleHiringEnquiryFollowUps(job);
            case 'send-billing-reminders':
              return handleBillingReminder(job);
            case 'sweep-expired-entitlements':
              return handleEntitlementExpiry(job);
            case 'sync-settlements':
              return handleSettlementSync(job);
            case 'sync-disputes':
              return handleDisputeSync(job);
            case 'subscription-renewal-precheck':
              return handleSubscriptionRenewal(job);
            case 'payment-status-sweep':
              return handlePaymentStatusSweep(job);
            case 'process-payment-retries':
              return handlePaymentRetry(job);
            case 'expire-pending-orders':
              return handleExpirePendingOrders(job);
            case 'expire-subscription-checkouts':
              return handleExpireSubscriptionCheckouts(job);
            case 'auto-renew-one-time-plans':
              return handleAutoRenewOneTimePlans(job);
            case 'webhook-retry-sweep':
              return handleWebhookRetrySweep(job);
            // Webhooks v2 (services/webhooks/deliver.ts)
            case 'webhook-delivery-sweep': {
              const { sweepDueDeliveries } = await import('../services/webhooks/deliver');
              return sweepDueDeliveries();
            }
            case 'webhook-delivery-cleanup': {
              const { cleanupDeliveries } = await import('../services/webhooks/deliver');
              return cleanupDeliveries();
            }
            case 'vendor-lead-expiry-sweep':
              return handleVendorLeadExpiry(job);
            case 'vendor-hire-followup':
              return handleVendorHireFollowUp(job);
            case 'search-history-sweep':
              return handleSearchHistorySweep(job);
            // Visitor analytics: what needs attention (tracking/visits/attention.ts)
            case 'analytics-attention-check': {
              const { runAttentionCheck } = await import('../tracking/visits/attention');
              return runAttentionCheck();
            }
            // AI agent events older than 90 days (agent-traffic/retention.ts)
            case 'agent-events-prune': {
              const { pruneAgentEvents } = await import('../agent-traffic/retention');
              return pruneAgentEvents();
            }
            // Accounts whose owners asked for them to be deleted (account-deletion/)
            case 'account-deletion-purge': {
              const { purgeDeletedAccounts } = await import('../account-deletion/purge');
              return purgeDeletedAccounts();
            }
            // "Download my data" (services/account-export)
            case 'account-data-export': {
              const { makeAccountExport } = await import('../services/account-export/requests');
              const tries = job.opts.attempts ?? 1;
              return makeAccountExport(String(job.data?.exportId), job.attemptsMade + 1 >= tries);
            }
            // The community feed (jobs/community.queue.ts)
            case 'community-publish-due': {
              const { publishDuePosts } = await import('../community/schedule');
              return publishDuePosts();
            }
            case 'community-save-counts': {
              const { saveCounts } = await import('../community/counts');
              return saveCounts();
            }
            case 'community-hourly': {
              const { hourlyUpkeep } = await import('../community/upkeep');
              return hourlyUpkeep();
            }
            case 'community-nightly': {
              const { nightlyUpkeep } = await import('../community/upkeep');
              return nightlyUpkeep();
            }
            case 'search-integrity-check':
              return handleSearchIntegrityCheck();
            case 'search-suggestions-rebuild':
              return handleSearchSuggestionsRebuild(job);
            case 'suggestion-records-rewrite':
              return handleSuggestionRecordsRewrite(job);
            case 'job-landings-rebuild':
              return handleJobLandingsRebuild();
            case 'refresh-industry-averages':
              return handleReviewIndustryAverages(job);
            case 'sweep-review-aggregates':
              return handleReviewAggregateSweep(job);
            case 'wa-sync-templates':
              return handleWaSyncTemplates();
            case 'wa-run-scheduled-campaigns':
              return handleWaScheduledCampaigns();
            case 'wa-sync-channel-health':
              return handleWaSyncChannelHealth();
            case 'wa-prune-retention':
              return handleWaPruneRetention();
            case 'wa-event-recovery':
              return handleWaEventRecovery();
            case 'wa-campaign-recovery':
              return handleWaCampaignRecovery();
            case 'wa-drip-tick':
              return handleWaDripTick();
            case 'wa-scheduled-tick':
              return handleWaScheduledTick();
            case 'wa-recurring-tick':
              return handleWaRecurringTick();
            case 'wa-media-reconcile':
              return handleWaMediaReconcile();
            case 'wa-webhook-heartbeat':
              return handleWaWebhookHeartbeat();
            case 'wa-click-rollup':
              return handleWaClickRollup();
            case 'wa-message-rollup':
              return handleWaMessageRollup();
            case 'wa-meta-cost-sync':
              return handleWaMetaCostSync();
            case 'wa-weekly-report':
              return handleWaWeeklyReport();
            case 'wa-capi-dispatch':
              return handleWaCapiDispatch();
            case 'wa-account-checks':
              return handleWaAccountChecks();
            case 'wa-routing-tick':
              return handleWaRoutingTick();
            case 'wa-score-housekeeping':
              return handleWaScoreHousekeeping();
            case 'wa-automation-tick':
              return handleWaAutomationTick();
            case 'email-run-scheduled-campaigns':
              return handleEmailScheduledCampaigns();
            case 'email-drip-tick':
              return handleEmailDripTick();
            case 'email-scheduled-tick':
              return handleEmailScheduledTick();
            case 'email-campaign-recovery':
              return handleEmailCampaignRecovery();
            case 'email-recurring-tick':
              return handleEmailRecurringTick();
            case 'email-prune-retention':
              return handleEmailPruneRetention();
            case 'email-deliverability-verify':
              return handleEmailDeliverabilityVerify();
            case 'email-bulk-cleanup':
              return handleEmailBulkCleanup();
            case 'pbac-sweep-locks':
              return handlePbacSweepLocks();
            case 'pbac-sweep-grants':
              return handlePbacSweepGrants();
            default:
              logger.warn(`Unknown scheduler job name: ${job.name}`);
              return null;
          }
        }
      );
    },
    {
      connection: redis,
      concurrency: parseInt(env.BULLMQ_SCHEDULER_CONCURRENCY, 10),
      lockDuration: 300000, // 5 min — some periodic tasks are heavy
      stalledInterval: 120000,
    }
  );

  worker.on('completed', (job) => {
    logger.info(`Scheduler job ${job.id} (${job.name}) completed`);
  });

  worker.on('failed', (job, err) => {
    logger.error(`Scheduler job ${job?.id} (${job?.name}) failed: ${err.message}`);
  });

  return worker;
}
