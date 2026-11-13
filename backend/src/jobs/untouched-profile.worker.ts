import type { Job } from 'bullmq';
import logger from '../config/logger';
import { remindUntouchedProfiles } from '../services/untouched-profile-reminders';

/** The daily `remind-untouched-profiles` job: profiles a year or more untouched. */
export async function handleUntouchedProfileReminders(job: Job) {
  const result = await remindUntouchedProfiles();
  logger.info(
    `Untouched profile reminders ${job.id}: ${result.reminded} of ${result.due} due reminded`
  );
  return result;
}
