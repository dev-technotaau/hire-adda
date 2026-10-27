import logger from '../config/logger';
import { scheduleRecurring } from './scheduler.queue';

/**
 * Help desk upkeep (helpdesk-implementation-plan.md), all on the scheduler
 * queue (support-maintenance.worker.ts):
 *  · support-sla-sweep        every 10 min: mark missed first-reply and
 *                             resolution targets, tell the assignee/queue
 *  · support-survey-dispatch  every 10 min: send due resolution surveys
 *  · support-auto-close       hourly at :35: close resolved tickets after N
 *                             days; remind, then close, waiting tickets
 *  · hiring-enquiry-followups every 15 min: due follow-ups and leads
 *                             nobody contacted in time
 */
export const SUPPORT_SLA_SWEEP_JOB = 'support-sla-sweep';
export const SUPPORT_SURVEY_DISPATCH_JOB = 'support-survey-dispatch';
export const SUPPORT_AUTO_CLOSE_JOB = 'support-auto-close';
export const HIRING_ENQUIRY_FOLLOWUPS_JOB = 'hiring-enquiry-followups';

scheduleRecurring(SUPPORT_SLA_SWEEP_JOB, '*/10 * * * *');
scheduleRecurring(SUPPORT_SURVEY_DISPATCH_JOB, '5-55/10 * * * *');
scheduleRecurring(SUPPORT_AUTO_CLOSE_JOB, '35 * * * *');
scheduleRecurring(HIRING_ENQUIRY_FOLLOWUPS_JOB, '*/15 * * * *');

logger.info('Help desk upkeep scheduled on: scheduler-queue');
