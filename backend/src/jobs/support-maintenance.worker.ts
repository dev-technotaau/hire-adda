import type { Job } from 'bullmq';
import logger from '../config/logger';

/** Help desk upkeep (see support-cron.queue.ts). */

export async function handleSupportSlaSweep(job: Job) {
  const { ticketService } = await import('../services/ticket.service');
  const result = await ticketService.runSlaSweep();
  if (result.firstResponse || result.resolution) {
    logger.info(
      `Help desk SLA sweep (job ${job.id}): ${result.firstResponse} first-reply and ${result.resolution} resolution targets missed`
    );
  }
  return result;
}

export async function handleSupportSurveyDispatch(job: Job) {
  const { ticketService } = await import('../services/ticket.service');
  const sent = await ticketService.dispatchSurveys();
  if (sent) logger.info(`Help desk surveys sent (job ${job.id}): ${sent}`);
  return { sent };
}

export async function handleSupportAutoClose(job: Job) {
  const { ticketService } = await import('../services/ticket.service');
  const result = await ticketService.runAutoClose();
  if (result.closedResolved || result.reminded || result.closedAwaiting) {
    logger.info(
      `Help desk auto-close (job ${job.id}): ${result.closedResolved} resolved closed, ${result.reminded} reminded, ${result.closedAwaiting} waiting closed`
    );
  }
  return result;
}

export async function handleHiringEnquiryFollowUps(job: Job) {
  const { hiringEnquiryService } = await import('../services/hiring-enquiry.service');
  const result = await hiringEnquiryService.runFollowUps();
  if (result.followUps || result.firstContact) {
    logger.info(
      `Hiring enquiry reminders (job ${job.id}): ${result.followUps} follow-ups, ${result.firstContact} first-contact alerts`
    );
  }
  return result;
}
