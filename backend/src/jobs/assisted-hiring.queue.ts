import logger from '../config/logger';
import { scheduleRecurring } from './scheduler.queue';

export const ASSISTED_HIRING_SWEEP_JOB = 'assisted-hiring-sla';

// Every 15 minutes: Assisted Hiring alerts (unclaimed, call not booked, due
// soon, overdue), call reminders, brief nudges and closing delivered
// requests whose engagement is over (services/assisted-hiring-sla.ts).
scheduleRecurring(ASSISTED_HIRING_SWEEP_JOB, '*/15 * * * *', {
  attempts: 2,
  backoff: { type: 'exponential', delay: 10_000 },
});

logger.info('Assisted hiring sweep scheduled on: scheduler-queue');
