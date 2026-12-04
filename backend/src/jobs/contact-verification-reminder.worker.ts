import type { Job } from 'bullmq';
import logger from '../config/logger';
import { remindContactVerification } from '../services/contact-reminders';

/** The hourly `remind-contact-verification` job: a mobile number to add or verify, or WhatsApp to switch on. */
export async function handleContactVerificationReminders(job: Job) {
  const result = await remindContactVerification();
  if (result.due > 0) {
    logger.info(
      `Contact verification reminders ${job.id}: ${result.reminded} of ${result.due} due reminded`
    );
  }
  return result;
}
