import logger from '../config/logger';
import { isFeatureEnabled } from '../config/feature-flags';
import { companyNameForCandidate, type CandidateCompanyName } from './public-sanitiser';
import { ALERT_MIN, candidatesForJob, matchPair, matchingJobsForAlerts } from '../matching/engine';
import type { MatchResult } from '../matching/score';

interface CandidateMatch {
  userId: string;
  candidateId: string;
  /** 0–1: the match score over 100 */
  score: number;
  fullName: string;
}

interface JobMatch {
  jobId: string;
  /** EXTERNAL only from the recommendation digest's blend */
  origin?: 'NATIVE' | 'EXTERNAL';
  /** 0–1: the match score over 100 */
  score: number;
  title: string;
  companyName: CandidateCompanyName;
}

/** The most jobs one `findMatchingJobs` search returns: the best ones */
export const MATCHING_JOBS_LIMIT = 20;

/**
 * Whether more jobs may match than a search returned: it came back full and
 * even its weakest job passed `minScore`, so the next ones might too. The
 * match digest then says "20+" rather than a count that stops at the limit.
 */
export function mayHaveMoreMatches(found: Array<{ score: number }>, minScore: number): boolean {
  return found.length >= MATCHING_JOBS_LIMIT && found.every((m) => m.score >= minScore);
}

/** The old 13-part breakdown, kept for its callers, from a match. */
function dimensionsOf(match: MatchResult | null) {
  const part = (key: string) => match?.dimensions.find((d) => d.key === key)?.score ?? 0;
  return {
    skills: part('skills'),
    experience: part('experience'),
    salary: part('salary'),
    location: part('location'),
    industry: part('domain'),
    workMode: part('workMode'),
    education: part('education'),
    noticePeriod: 0,
    experienceLevel: part('experience'),
    functionalArea: part('domain'),
    jobType: part('jobType'),
    educationLevel: part('education'),
    drivingLicense: 0,
  };
}

/**
 * Match alerts' and the employer's match scores, from the match engine
 * (matching/engine.ts, 19 Nov 2026). Scores are absolute: 0.6 here is a
 * 60% fit on any day, not the share of the best result's score it used to
 * be (when the best of a weak pool always read 100%, and half of any pool
 * passed the 0.5 alert line).
 */
class MatchingService {
  /**
   * Candidates to tell about a new job: live accounts that fit it at least
   * ALERT_MIN, best first. Their privacy settings concern employers finding
   * them, not their own job alerts, so they all count.
   */
  async findMatchingCandidates(jobId: string): Promise<CandidateMatch[]> {
    if (!(await isFeatureEnabled('enableAIMatching'))) {
      logger.debug('AI matching disabled via feature flag — skipping');
      return [];
    }
    try {
      const found = await candidatesForJob(jobId, {
        discoverableOnly: false,
        minScore: ALERT_MIN,
        limit: 200,
        perspective: 'candidate',
      });
      return found.map(({ row, match }) => ({
        userId: row.userId,
        candidateId: row.id,
        score: match.score / 100,
        fullName: '',
      }));
    } catch (error) {
      logger.error(`Failed to find matching candidates for job ${jobId}`, error);
      return [];
    }
  }

  /**
   * Jobs that fit a candidate at least ALERT_MIN, best first. External jobs
   * never feed per-job matches (external-jobs-free-routes-scope.md §3.6, D9);
   * the weekly recommendation digest asks for them (`includeExternal`), where
   * their source allows match digests.
   */
  async findMatchingJobs(
    userId: string,
    opts: { includeExternal?: boolean } = {}
  ): Promise<JobMatch[]> {
    if (!(await isFeatureEnabled('enableAIMatching'))) {
      logger.debug('AI matching disabled via feature flag — skipping');
      return [];
    }
    try {
      const found = await matchingJobsForAlerts(userId, {
        includeExternal: opts.includeExternal,
        limit: MATCHING_JOBS_LIMIT,
        minScore: ALERT_MIN,
      });
      return found.map(({ job, match }) => ({
        jobId: job.id,
        origin: job.origin,
        score: match.score / 100,
        title: job.title,
        // Confidential postings carry no company (jobFeatures)
        companyName: companyNameForCandidate({
          isConfidential: job.companyName == null,
          company: job,
        }),
      }));
    } catch (error) {
      logger.error(`Failed to find matching jobs for user ${userId}`, error);
      return [];
    }
  }

  /**
   * A candidate's fit for a job, 0–100, with the old part-by-part breakdown
   * (0–1 each) and the match itself (reasons, gaps, skills).
   */
  async calculateCandidateJobMatchScore(
    candidateId: string,
    jobId: string
  ): Promise<{
    overall: number;
    dimensions: ReturnType<typeof dimensionsOf>;
    match: MatchResult | null;
  }> {
    const match = await matchPair(candidateId, jobId, 'employer').catch(() => null);
    return { overall: match?.score ?? 0, dimensions: dimensionsOf(match), match };
  }
}

export const matchingService = new MatchingService();
