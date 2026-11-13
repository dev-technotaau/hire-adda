import type { Job } from 'bullmq';
import logger from '../config/logger';
import { remindUnfinishedEmployers } from '../services/employer-onboarding-reminders';

/** The daily `remind-unfinished-employer-onboarding` job: employers whose set-up was never finished. */
export async function handleEmployerOnboardingReminders(job: Job) {
  const result = await remindUnfinishedEmployers();
  logger.info(
    `Employer onboarding reminders ${job.id}: ${result.reminded} of ${result.due} due reminded`
  );
  return result;
}
