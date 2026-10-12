import { resumeParseQueue } from './resume-parse.queue';
import logger from '../config/logger';

/**
 * Queue a resume parse (Document AI). Returns the parse job's id.
 *
 * Matching is deliberately not part of this. A parse only stores suggestions
 * (`parsedResumeData`); matching reads the profile's own fields, so it runs
 * when the candidate reviews the result and saves their profile — that save
 * queues it, debounced, like any other.
 *
 * This used to be a BullMQ flow with `match-jobs` as the parse's child, on the
 * idea that the child runs after the parent. BullMQ is the other way round:
 * children run first, so matching ran before the parse, on an unchanged
 * profile, and the parse waited for it to finish.
 */
export async function startResumeFlow(
  userId: string,
  candidateProfileId: string,
  resumeUrl: string,
  mimeType: string,
  /** The ResumeParseUsage row this parse counts against; the worker records its outcome. */
  usageId?: string
): Promise<string> {
  try {
    const job = await resumeParseQueue.add('parse-resume', {
      userId,
      candidateProfileId,
      resumeUrl,
      mimeType,
      usageId,
    });

    logger.info(`Resume parse queued for user ${userId}`);
    return job.id || 'unknown';
  } catch (error) {
    logger.error(`Failed to queue resume parse for user ${userId}:`, error);
    throw error;
  }
}
