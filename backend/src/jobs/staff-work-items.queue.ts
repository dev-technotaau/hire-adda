import logger from '../config/logger';
import { scheduleRecurring } from './scheduler.queue';

export const SETTLE_STAFF_NOTIFICATIONS_JOB = 'settle-staff-notifications';

// Every minute: staff notifications about work someone already handled (a
// decided verification, a picked-up ticket…) are marked read for everyone
// else, with who did what (services/staff-work-items.ts).
scheduleRecurring(SETTLE_STAFF_NOTIFICATIONS_JOB, '* * * * *');

logger.info('Staff notification settling scheduled on: scheduler-queue');
