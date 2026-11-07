import type { Job } from 'bullmq';
import { Worker } from './audited-worker';
import { redis } from '../config/redis';
import { env } from '../config/env';
import logger from '../config/logger';
import { MATCHING_QUEUE_NAME, matchingQueue } from './matching.queue';
import { matchingService, mayHaveMoreMatches } from '../services/matching.service';
import { notificationService } from '../services/notification.service';
import { digestPolicy, DUE_AFTER_MS } from '../services/digest-policy.service';
import { prisma } from '../config/prisma';
import { withExtractedContext, SpanKind } from '../utils/trace-propagation';

interface MatchCandidatesData {
  jobId: string;
}

interface MatchJobsData {
  userId: string;
  /** Set on a digest the policy held back and rescheduled (see 'notify-match-digest'). */
  held?: boolean;
}

type MatchingJobData = MatchCandidatesData | MatchJobsData;

/**
 * Quiet period between job-match sends to one candidate.
 *
 * NOT a flat delay. The first match after a quiet spell goes out
 * IMMEDIATELY — a single new job should feel like a single new job. Anything
 * that lands while the candidate is still inside the cooldown is queued to
 * the END of it, so a bulk posting session becomes one digest instead of
 * twenty messages. That gives instant delivery in the common case and
 * batching only where batching is actually needed.
 */
const MATCH_COOLDOWN_MS = Number(process.env.MATCH_DIGEST_COOLDOWN_MS ?? 10 * 60 * 1000);

/** Ceiling on how many pending matches one digest will consider. */
const MATCH_DIGEST_MAX_ROWS = 100;

/**
 * Set when a candidate's match search stopped at its limit with more jobs
 * likely to match: their next digest counts "20+", not 20. Kept until that
 * digest runs, even one held for quiet hours or a weekly cadence.
 */
const moreMatchesKey = (userId: string) => `matching:digest-more:${userId}`;
const MORE_MATCHES_TTL_SECONDS = 8 * 24 * 60 * 60;

/**
 * When this candidate last got a match digest (ms), or null. Only the digest
 * marks its rows `pushSent`; the weekly recommendation digest and the clearing
 * of unsendable rows set `notificationsSent` alone.
 */
async function lastMatchDigestAt(userId: string): Promise<number | null> {
  const agg = await prisma.jobCandidateMatch.aggregate({
    where: { candidateId: userId, pushSent: true, notifiedAt: { not: null } },
    _max: { notifiedAt: true },
  });
  return agg._max.notifiedAt?.getTime() ?? null;
}

/**
 * Schedule this candidate's coalesced match digest (`notify-match-digest`).
 *
 * Both matching directions record pending `JobCandidateMatch` rows and then
 * call this, so a candidate gets one message however the matches arrived. At
 * most one digest is pending per candidate — later calls join it until it
 * runs. The first match after a quiet spell goes out at once; after a digest
 * the next waits until it is due (the `job_match` cadence, daily by default —
 * task 0.8), so a stream of new jobs becomes one message a day, not one every
 * cooldown. The policy check when it runs covers a WEEKLY or OFF choice.
 *
 * `lastSentAt` (ms) can be passed when the caller already looked it up; null
 * means never sent.
 */
async function scheduleMatchDigest(userId: string, lastSentAt?: number | null): Promise<void> {
  const last = lastSentAt === undefined ? await lastMatchDigestAt(userId) : lastSentAt;
  const gap = Math.max(MATCH_COOLDOWN_MS, DUE_AFTER_MS.DAILY);
  const delay = last === null ? 0 : Math.max(0, gap - (Date.now() - last));

  await matchingQueue.add(
    'notify-match-digest',
    { userId },
    {
      delay,
      // Deduplication rather than a fixed jobId: it's released when the digest
      // completes OR fails. A fixed jobId stayed taken by a failed job (failed
      // jobs are kept on this queue), silently blocking every later digest
      // for that candidate.
      deduplication: { id: `match-digest-${userId}` },
    }
  );
}

export function createMatchingWorker(): Worker<MatchingJobData> {
  const worker = new Worker<MatchingJobData>(
    MATCHING_QUEUE_NAME,
    async (job: Job<MatchingJobData>) => {
      const traceCtx = (job.data as Record<string, any>)?._traceContext || {};
      return withExtractedContext(
        traceCtx,
        `bullmq.process ${job.name}`,
        SpanKind.CONSUMER,
        async () => {
          const TIMEOUT_MS = 60_000;
          const timeoutId = setTimeout(() => {
            /* safety net */
          }, TIMEOUT_MS);
          try {
            const processJob = async () => {
              switch (job.name) {
                case 'match-candidates': {
                  const { jobId } = job.data as MatchCandidatesData;
                  logger.info(`Processing match-candidates job ${job.id} for jobId=${jobId}`);

                  const matches = await matchingService.findMatchingCandidates(jobId);
                  logger.info(`Found ${matches.length} candidate matches for job ${jobId}`);

                  // Load job details for notification
                  const jobDetails = await prisma.jobPost.findUnique({
                    where: { id: jobId },
                    include: { company: true },
                  });

                  if (!jobDetails) {
                    logger.warn(`Job ${jobId} not found, skipping notifications`);
                    return { matchCount: 0 };
                  }

                  const jobTitle = jobDetails.title;
                  // (company name is resolved by the digest handler at send time)

                  // ── When each candidate was last told about a match ──
                  // Resolved in ONE grouped query up front rather than per
                  // candidate: a popular job matches hundreds of people, and
                  // a lookup inside the loop would multiply the round-trips.
                  const eligible = matches.filter((m) => m.score >= 0.5);
                  const lastSentByCandidate = new Map<string, number>();
                  if (eligible.length > 0) {
                    const rows = await prisma.jobCandidateMatch.groupBy({
                      by: ['candidateId'],
                      // pushSent: rows a match digest actually went out for
                      // (see lastMatchDigestAt).
                      where: {
                        candidateId: { in: eligible.map((m) => m.userId) },
                        pushSent: true,
                        notifiedAt: { not: null },
                      },
                      _max: { notifiedAt: true },
                    });
                    for (const r of rows) {
                      if (r._max.notifiedAt) {
                        lastSentByCandidate.set(r.candidateId, r._max.notifiedAt.getTime());
                      }
                    }
                  }

                  let notified = 0;
                  for (const match of matches) {
                    if (match.score >= 0.5) {
                      try {
                        // Create JobCandidateMatch record
                        await prisma.jobCandidateMatch.upsert({
                          where: {
                            jobId_candidateId: {
                              jobId,
                              candidateId: match.userId,
                            },
                          },
                          update: {
                            matchScore: match.score,
                          },
                          create: {
                            jobId,
                            candidateId: match.userId,
                            matchScore: match.score,
                            notificationsSent: false,
                          },
                        });

                        // ── Coalesce instead of sending inline ──
                        // One message per candidate per job is fine for ONE
                        // job, but an employer bulk-posting 20 roles fires 20
                        // separate match-candidates runs, and a candidate
                        // matching all of them got 20 messages minutes apart.
                        // Every job posted inside the window joins the one
                        // digest already pending for the candidate (see
                        // scheduleMatchDigest). The row above is the
                        // pending-work ledger the digest reads, so nothing is
                        // lost when the schedule call joins an existing one.
                        await scheduleMatchDigest(
                          match.userId,
                          lastSentByCandidate.get(match.userId) ?? null
                        );

                        notified++;
                      } catch (error) {
                        logger.error(
                          `Failed to notify candidate ${match.userId} about job ${jobId}`,
                          error
                        );
                      }
                    }
                  }

                  // Notify employer about matching candidates
                  if (notified > 0 && jobDetails.company?.userId) {
                    notificationService
                      .notifyMatchingCandidatesFound(
                        jobDetails.company.userId,
                        jobId,
                        jobTitle,
                        notified
                      )
                      .catch(() => {});
                  }

                  logger.info(`Notified ${notified} candidates for job ${jobId}`);
                  return { matchCount: matches.length, notifiedCount: notified };
                }

                case 'match-jobs': {
                  const { userId } = job.data as MatchJobsData;
                  logger.info(`Processing match-jobs job ${job.id} for userId=${userId}`);

                  const matches = await matchingService.findMatchingJobs(userId);
                  logger.info(
                    `Found ${matches.length} job matches for user ${userId}: ${matches
                      .map((m) => `${m.title} (${Math.round(m.score * 100)}%)`)
                      .join(', ')}`
                  );

                  // ── ONE digest, not one message per job ──
                  // This loop used to call notifyJobMatch per match, so a
                  // candidate matching 100 open roles got 100 emails + 100
                  // WhatsApp templates + 100 SMS in a single burst. Now the
                  // new matches join the candidate's coalesced digest — the
                  // same one, and the same cooldown, as the employer-post
                  // direction — as a single "top 5 + view all" message.
                  const relevant = matches
                    .filter((m) => m.score >= 0.5)
                    .sort((a, b) => b.score - a.score);

                  if (relevant.length === 0) {
                    logger.info(`No matches above threshold for user ${userId}`);
                    return { matchCount: matches.length, notifiedCount: 0 };
                  }

                  // `JobCandidateMatch` is the dedup ledger for BOTH matcher
                  // directions. Recording first, then filtering on what was
                  // actually new, means a re-run (profile edited twice, resume
                  // re-parsed) never re-announces jobs the candidate has
                  // already been told about.
                  const alreadyNotified = await prisma.jobCandidateMatch.findMany({
                    where: {
                      candidateId: userId,
                      jobId: { in: relevant.map((m) => m.jobId) },
                      notificationsSent: true,
                    },
                    select: { jobId: true },
                  });
                  const seen = new Set(alreadyNotified.map((r) => r.jobId));
                  const fresh = relevant.filter((m) => !seen.has(m.jobId));

                  if (fresh.length === 0) {
                    logger.info(`All ${relevant.length} matches already notified for ${userId}`);
                    return { matchCount: matches.length, notifiedCount: 0 };
                  }

                  for (const m of fresh) {
                    await prisma.jobCandidateMatch.upsert({
                      where: { jobId_candidateId: { jobId: m.jobId, candidateId: userId } },
                      update: { matchScore: m.score },
                      create: {
                        jobId: m.jobId,
                        candidateId: userId,
                        matchScore: m.score,
                        notificationsSent: false,
                      },
                    });
                  }

                  // Only the best jobs come back: when the search was full
                  // and all of them qualified, more may match than we found
                  if (mayHaveMoreMatches(matches, 0.5)) {
                    await redis
                      .set(moreMatchesKey(userId), '1', 'EX', MORE_MATCHES_TTL_SECONDS)
                      .catch(() => {});
                  }

                  // The rows above are pending until the digest marks them
                  // sent, so a failed send is retried rather than dropped.
                  await scheduleMatchDigest(userId);

                  logger.info(
                    `Queued match digest for user ${userId}: ${fresh.length} new matching job(s) ` +
                      `(${relevant.length - fresh.length} already notified)`
                  );
                  return { matchCount: matches.length, queuedCount: fresh.length };
                }

                case 'notify-similar-jobs': {
                  const { handleSimilarJobsNudge } = await import('./recurring-digests.worker');
                  return handleSimilarJobsNudge(job as Job);
                }

                case 'notify-match-digest': {
                  // The coalesced send for both directions. Every
                  // JobCandidateMatch row still flagged unsent for this
                  // candidate becomes ONE "top 5 + view all" message.
                  const { userId, held } = job.data as MatchJobsData;

                  const waiting = await prisma.jobCandidateMatch.count({
                    where: { candidateId: userId, notificationsSent: false },
                  });
                  if (waiting === 0) {
                    await redis.del(moreMatchesKey(userId)).catch(() => {});
                    return { notifiedCount: 0 };
                  }

                  // The `job_match` digest policy (task 0.8): cadence (daily
                  // by default), quiet hours and the shared daily budget.
                  const last = await lastMatchDigestAt(userId);
                  const decision = await digestPolicy.canSend(
                    userId,
                    'job_match',
                    last === null ? null : new Date(last)
                  );
                  if (!decision.ok) {
                    if (decision.reason === 'opted_out') {
                      // Turned off: clear what's waiting so it doesn't pile up.
                      await prisma.jobCandidateMatch.updateMany({
                        where: { candidateId: userId, notificationsSent: false },
                        data: { notificationsSent: true, notifiedAt: new Date() },
                      });
                      await redis.del(moreMatchesKey(userId)).catch(() => {});
                      return { notifiedCount: 0, held: 'opted_out' };
                    }
                    // Held, not dropped: the rows stay pending and the digest
                    // runs again when it may go. This job still holds its own
                    // deduplication id, so the retry takes the other one.
                    const retryAt = decision.retryAt?.getTime() ?? Date.now() + 60 * 60_000;
                    await matchingQueue.add(
                      'notify-match-digest',
                      { userId, held: !held },
                      {
                        delay: Math.max(60_000, retryAt - Date.now()),
                        deduplication: {
                          id: held ? `match-digest-${userId}` : `match-digest-held-${userId}`,
                        },
                      }
                    );
                    return { notifiedCount: 0, held: decision.reason };
                  }

                  // "20+": the last search stopped at its limit, or more are
                  // waiting than one digest reads
                  const flagged = await redis.getdel(moreMatchesKey(userId)).catch(() => null);
                  const more = flagged !== null || waiting > MATCH_DIGEST_MAX_ROWS;

                  const pending = await prisma.jobCandidateMatch.findMany({
                    where: { candidateId: userId, notificationsSent: false },
                    orderBy: { matchScore: 'desc' },
                    take: MATCH_DIGEST_MAX_ROWS,
                    include: {
                      job: {
                        select: {
                          id: true,
                          title: true,
                          status: true,
                          company: { select: { companyName: true } },
                        },
                      },
                    },
                  });

                  // A job closed or expired between the match and the digest
                  // should not be advertised — but its row is still cleared so
                  // it cannot linger and be re-sent forever.
                  const sendable = pending.filter((p) => p.job && p.job.status === 'OPEN');

                  if (sendable.length === 0) {
                    if (pending.length > 0) {
                      await prisma.jobCandidateMatch.updateMany({
                        where: { id: { in: pending.map((p) => p.id) } },
                        data: { notificationsSent: true, notifiedAt: new Date() },
                      });
                    }
                    logger.info(`Match digest for ${userId}: nothing sendable`);
                    return { notifiedCount: 0 };
                  }

                  await notificationService.notifyJobMatchDigest(
                    userId,
                    sendable.map((p) => ({
                      jobId: p.jobId,
                      title: p.job!.title,
                      companyName: p.job!.company?.companyName || '',
                      score: p.matchScore ?? 0,
                    })),
                    5,
                    'job_match',
                    { more }
                  );

                  await prisma.jobCandidateMatch.updateMany({
                    where: { id: { in: pending.map((p) => p.id) } },
                    data: {
                      notificationsSent: true,
                      emailSent: true,
                      pushSent: true,
                      smsSent: true,
                      whatsappSent: true,
                      notifiedAt: new Date(),
                    },
                  });

                  logger.info(
                    `Sent 1 match digest to ${userId} covering ${sendable.length} job(s)`
                  );
                  return { notifiedCount: sendable.length, digests: 1 };
                }

                default:
                  logger.warn(`Unknown matching job name: ${job.name}`);
                  return null;
              }
            };

            return await Promise.race([
              processJob(),
              new Promise<never>((_resolve, reject) =>
                setTimeout(() => reject(new Error('Matching worker timeout after 60s')), TIMEOUT_MS)
              ),
            ]);
          } finally {
            clearTimeout(timeoutId);
          }
        }
      );
    },
    {
      connection: redis,
      concurrency: parseInt(env.BULLMQ_MATCHING_CONCURRENCY, 10),
      lockDuration: 300000, // 5 min — matching is CPU/IO heavy
      stalledInterval: 120000,
      limiter: {
        max: 5,
        duration: 1000,
      },
    }
  );

  worker.on('completed', (job) => {
    logger.info(`Matching job ${job.id} (${job.name}) completed`);
  });

  worker.on('failed', (job, err) => {
    logger.error(`Matching job ${job?.id} (${job?.name}) failed: ${err.message}`);
  });

  return worker;
}
