import logger from '../config/logger';
import { scheduleRecurring } from './scheduler.queue';

// End sessions past their time limits, and sign out tabs still open on them,
// every 15 minutes (admin sessions lapse after an hour unused).
scheduleRecurring('expire-sessions', '*/15 * * * *', {
  attempts: 3,
  backoff: { type: 'exponential', delay: 5000 },
});

logger.info(`Session Expiry scheduled on: scheduler-queue`);
