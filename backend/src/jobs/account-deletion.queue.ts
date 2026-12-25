import logger from '../config/logger';
import { scheduleRecurring } from './scheduler.queue';

export const ACCOUNT_DELETION_PURGE_JOB = 'account-deletion-purge';

// Every hour at :25: delete the accounts whose owners asked for it 29 days
// ago, try again what couldn't be stopped when they asked (autopay, open
// jobs), and delete registration records past their 180 days
// (account-deletion/purge.ts). A run that fails is made up for by the next.
scheduleRecurring(ACCOUNT_DELETION_PURGE_JOB, '25 * * * *', { attempts: 1 });

logger.info('Account deletions scheduled on: scheduler-queue (hourly)');
