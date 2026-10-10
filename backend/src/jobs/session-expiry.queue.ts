import logger from '../config/logger';
import { schedulerQueue } from './scheduler.queue';

// End sessions past their time limits, and sign out tabs still open on them,
// every 15 minutes (admin sessions lapse after an hour unused).
schedulerQueue
  .add(
    'expire-sessions',
    {},
    {
      repeat: { pattern: '*/15 * * * *' },
      attempts: 3,
      backoff: { type: 'exponential', delay: 5000 },
    }
  )
  .catch((err) => {
    logger.error('Failed to add repeatable session expiry job:', err);
  });

logger.info(`Session Expiry scheduled on: scheduler-queue`);
