import type { Job } from 'bullmq';
import logger from '../config/logger';
import { jobAlertService } from '../services/job-alert.service';

/**
 * The pass stops taking new alerts after SOFT_BUDGET_MS; the rest stay due and
 * go out next hour. The hard timeout is only for a single alert hanging (a
 * stuck search or send): it fails the job AND aborts the pass, so the run
 * doesn't carry on in the background while BullMQ retries it. Overlap can't
 * double-send either way — every alert is claimed in the database first.
 */
const SOFT_BUDGET_MS = 50_000;
const HARD_TIMEOUT_MS = 60_000;

export async function handleJobAlert(job: Job) {
  const abort = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  try {
    logger.info(`Processing job alerts ${job.id}`);

    const summary = await Promise.race([
      jobAlertService.processAlerts({
        deadline: Date.now() + SOFT_BUDGET_MS,
        signal: abort.signal,
      }),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          abort.abort();
          reject(new Error('Job alert worker timeout after 60s'));
        }, HARD_TIMEOUT_MS);
      }),
    ]);
    return { processed: true, ...summary };
  } catch (error) {
    logger.error('Job alert processing failed:', error);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
