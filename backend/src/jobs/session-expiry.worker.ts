import type { Job } from 'bullmq';
import logger from '../config/logger';
import { sessionService } from '../services/session.service';

export async function handleSessionExpiry(job: Job) {
  logger.info(`Processing session expiry job ${job.id}`);
  const ended = await sessionService.expireLapsedSessions();
  if (ended > 0) logger.info(`Session expiry: ended ${ended} lapsed session(s)`);
  return { ended };
}
