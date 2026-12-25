import type { Job } from 'bullmq';
import { Worker } from './audited-worker';
import { redis } from '../config/redis';
import { env } from '../config/env';
import logger from '../config/logger';
import { MATCHING_QUEUE_NAME, matchingQueue } from './matching.queue';
import { matchingService, mayHaveMoreMatches } from '../services/matching.service';
import { notificationService } from '../services/notification.service';
import { digestPolicy, DUE_AFTER_MS } from '../services/digest-policy.service';
import { companyNameForCandidate } from '../services/public-sanitiser';
import { prisma } from '../config/prisma';
import { withExtractedContext, SpanKind } from '../utils/trace-propagation';

interface MatchCandidatesData {
  jobId: string;
}

interface MatchJobsData {
  userId: string;
  /** Set on a digest the policy held back and rescheduled (see 'notify-match-digest'). */
  held?: boolean;
  /** Candidate Premium's instant alert for strong matches (see priorityDecision). */
  priority?: boolean;
}

type MatchingJobData = MatchCandidatesData | MatchJobsData;

/**
 * Candidate Premium's priority alerts (20 Nov 2026): a match this strong
 * (0–1, as JobCandidateMatch stores it) reaches a holder at once instead of
 * in the once-a-day digest; at most PRIORITY_DAILY_MAX such sends a rolling
 * day, and never in their quiet hours.
 */
const STRONG_MATCH = 0.7;
const PRIORITY_DAILY_MAX = 3;
const PRIORITY_FEATURE = 'feature.candidate_priority_alerts';
const prioritySentKey = (userId: string) => `matching:priority-sent:${userId}`;
/** One digest send at a time per candidate (a priority and a daily one can meet). */
const digestLockKey = (userId: string) => `matching:digest-lock:${userId}`;

/**
 * Whether a priority digest goes now: they hold the feature, a strong match
 * is waiting, they haven't turned match alerts off, it isn't their quiet
 * hours, and their priority sends today are under the limit. 'skip' hands
 * the waiting matches back to the usual digest; quiet hours hold it.
 */
async function priorityDecision(userId: string): Promise<'send' | 'skip' | { retryAt: Date }> {
  const { getUsersWithFeature } = await import('../services/entitlement.service');
  const holders = await getUsersWithFeature([userId], PRIORITY_FEATURE).catch(
    () => new Set<string>()
  );
  if (!holders.has(userId)) return 'skip';
  const strong = await prisma.jobCandidateMatch.count({
    where: { candidateId: userId, notificationsSent: false, matchScore: { gte: STRONG_MATCH } },
  });
  if (!strong) return 'skip';
  // No cadence (no last-sent time given) and outside the shared budget
  const decision = await digestPolicy.canSend(userId, 'job_match', null, new Date(), {
    ignoreBudget: true,
  });
  if (!decision.ok) {
    return decision.reason === 'quiet_hours' && decision.retryAt
      ? { retryAt: decision.retryAt }
      : 'skip';
  }
  try {
    const sent = await redis.incr(prioritySentKey(userId));
    if (sent === 1) await redis.expire(prioritySentKey(userId), 24 * 60 * 60);
    if (sent > PRIORITY_DAILY_MAX) return 'skip';
  } catch {
    // Unknown budget: the usual digest instead
    return 'skip';
  }
  return 'send';
}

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
async function scheduleMatchDigest(
  userId: string,
  lastSentAt?: number | null,
  /**
   * `priority`: a strong match for a Candidate Premium holder of priority
   * alerts: sent at once (or once the short cooldown after the last digest
   * has passed); when it can't go, the usual digest takes the matches.
   */
  opts: { priority?: boolean } = {}
): Promise<void> {
  const last = lastSentAt === undefined ? await lastMatchDigestAt(userId) : lastSentAt;
  if (opts.priority) {
    const soon = last === null ? 0 : Math.max(0, MATCH_COOLDOWN_MS - (Date.now() - last));
    await matchingQueue.add(
      'notify-match-digest',
      { userId, priority: true },
      { delay: soon, deduplication: { id: `match-digest-priority-${userId}` } }
    );
    return;
  }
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

                  // Candidate Premium's priority alerts: who of those this job
                  // fits strongly hold them (one query for the whole job)
                  const strongIds = eligible
                    .filter((m) => m.score >= STRONG_MATCH)
                    .map((m) => m.userId);
                  let priorityHolders = new Set<string>();
                  if (strongIds.length > 0) {
                    const { getUsersWithFeature } = await import('../services/entitlement.service');
                    priorityHolders = await getUsersWithFeature(strongIds, PRIORITY_FEATURE).catch(
                      () => new Set<string>()
                    );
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
                          lastSentByCandidate.get(match.userId) ?? null,
                          {
                            priority:
                              match.score >= STRONG_MATCH && priorityHolders.has(match.userId),
                          }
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

                  // Notify employer about matching candidates: only those the
                  // employer may find (the job page shows those; private
                  // profiles were counted before, 20 Nov 2026), and those
                  // pairs are settled for the employer digests
                  if (notified > 0 && jobDetails.company?.userId) {
                    const matchedUserIds = matches
                      .filter((m) => m.score >= 0.5)
                      .map((m) => m.userId);
                    const { DISCOVERABLE_CANDIDATE } =
                      await import('../services/candidate-visibility');
                    const findable = await prisma.candidateProfile.findMany({
                      where: { userId: { in: matchedUserIds }, ...DISCOVERABLE_CANDIDATE },
                      select: { userId: true },
                    });
                    if (findable.length > 0) {
                      notificationService
                        .notifyMatchingCandidatesFound(
                          jobDetails.company.userId,
                          jobId,
                          jobTitle,
                          findable.length
                        )
                        .catch(() => {});
                      const { markToldForJob } = await import('./employer-match-alerts');
                      await markToldForJob(
                        jobId,
                        findable.map((f) => f.userId)
                      ).catch(() => {});
                    }
                  }

                  logger.info(`Notified ${notified} candidates for job ${jobId}`);
                  return { matchCount: matches.length, notifiedCount: notified };
                }

                case 'match-jobs': {
                  const { userId } = job.data as MatchJobsData;
                  logger.info(`Processing match-jobs job ${job.id} for userId=${userId}`);

                  // The other direction first (20 Nov 2026): employers whose
                  // live jobs this profile fits hear in their daily digest.
                  // Never in the way of the candidate's own matches below.
                  try {
                    const { matchEmployersForCandidate } = await import('./employer-match-alerts');
                    const employers = await matchEmployersForCandidate(userId);
                    if (employers > 0) {
                      logger.info(`Candidate ${userId} fits jobs of ${employers} employer(s)`);
                    }
                  } catch (err) {
                    logger.warn(`Employer matching failed for candidate ${userId}`, {
                      err: err instanceof Error ? err.message : err,
                    });
                  }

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
                  // A strong one for a holder of Premium's priority alerts goes at once.
                  let priority = false;
                  if (fresh.some((m) => m.score >= STRONG_MATCH)) {
                    const { getUsersWithFeature } = await import('../services/entitlement.service');
                    priority = (
                      await getUsersWithFeature([userId], PRIORITY_FEATURE).catch(
                        () => new Set<string>()
                      )
                    ).has(userId);
                  }
                  await scheduleMatchDigest(userId, undefined, { priority });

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

                // An employer's daily digest of new candidates fitting their
                // live jobs (jobs/employer-match-alerts.ts, 20 Nov 2026)
                case 'notify-employer-matches': {
                  const { employerUserId } = job.data as unknown as { employerUserId: string };
                  const { notifyEmployerMatches } = await import('./employer-match-alerts');
                  return notifyEmployerMatches(employerUserId);
                }

                // The employer Premium plan's instant strong-match alerts
                // (jobs/employer-match-alerts.ts, 20 Nov 2026): new people
                // who fit a live job strongly, and strong applicants
                case 'notify-employer-strong': {
                  const { employerUserId, jobId } = job.data as unknown as {
                    employerUserId: string;
                    jobId: string;
                  };
                  const { notifyEmployerStrong } = await import('./employer-match-alerts');
                  return notifyEmployerStrong(employerUserId, jobId);
                }
                case 'notify-strong-applicant': {
                  const { applicationId } = job.data as unknown as { applicationId: string };
                  const { notifyStrongApplicant } = await import('./employer-match-alerts');
                  return notifyStrongApplicant(applicationId);
                }

                // An edit to what a job asks: its applicants scored again
                // (matching/engine.ts rescoreApplications, 20 Nov 2026)
                case 'rescore-applications': {
                  const { jobId } = job.data as unknown as { jobId: string };
                  const { rescoreApplications } = await import('../matching/engine');
                  return { rescored: await rescoreApplications(jobId) };
                }

                case 'notify-match-digest': {
                  // The coalesced send for both directions. Every
                  // JobCandidateMatch row still flagged unsent for this
                  // candidate becomes ONE "top 5 + view all" message.
                  const { userId, held, priority } = job.data as MatchJobsData;

                  const waiting = await prisma.jobCandidateMatch.count({
                    where: { candidateId: userId, notificationsSent: false },
                  });
                  if (waiting === 0) {
                    await redis.del(moreMatchesKey(userId)).catch(() => {});
                    return { notifiedCount: 0 };
                  }

                  // One send at a time per candidate: Premium's instant digest
                  // and the daily one can meet, and each would send what waits
                  const locked = await redis
                    .set(digestLockKey(userId), '1', 'EX', 120, 'NX')
                    .catch(() => 'OK');
                  if (locked !== 'OK') {
                    await matchingQueue.add(
                      'notify-match-digest',
                      { userId, held, priority },
                      {
                        delay: 2 * 60_000,
                        deduplication: { id: `match-digest-busy-${userId}` },
                      }
                    );
                    return { notifiedCount: 0, held: 'busy' };
                  }

                  try {
                    let sendAsPriority = false;
                    if (priority) {
                      // Candidate Premium's strong matches at once (20 Nov
                      // 2026), else back to the usual digest
                      const go = await priorityDecision(userId);
                      if (go === 'skip') {
                        await scheduleMatchDigest(userId);
                        return { notifiedCount: 0, priority: 'skipped' };
                      }
                      if (go !== 'send') {
                        await matchingQueue.add(
                          'notify-match-digest',
                          { userId, priority: true, held: !held },
                          {
                            delay: Math.max(60_000, go.retryAt.getTime() - Date.now()),
                            deduplication: {
                              id: held
                                ? `match-digest-priority-${userId}`
                                : `match-digest-priority-held-${userId}`,
                            },
                          }
                        );
                        return { notifiedCount: 0, held: 'quiet_hours' };
                      }
                      sendAsPriority = true;
                    } else {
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
                        // The account is being deleted: what's waiting stays, and
                        // goes with the next match if they keep the account
                        if (decision.reason === 'account_closing') {
                          return { notifiedCount: 0, held: 'account_closing' };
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
                    }

                    // "20+": the last search stopped at its limit, or more are
                    // waiting than one digest reads
                    const flagged = await redis.getdel(moreMatchesKey(userId)).catch(() => null);
                    const more = flagged !== null || waiting > MATCH_DIGEST_MAX_ROWS;

                    const pending = await prisma.jobCandidateMatch.findMany({
                      where: { candidateId: userId, notificationsSent: false },
                      // The job plans' "matched first" (20 Nov 2026): among
                      // equal matches, Premium jobs, then Standard ones
                      orderBy: [
                        { matchScore: 'desc' },
                        { job: { isPremium: 'desc' } },
                        { job: { isFeatured: 'desc' } },
                      ],
                      take: MATCH_DIGEST_MAX_ROWS,
                      include: {
                        job: {
                          select: {
                            id: true,
                            title: true,
                            status: true,
                            isConfidential: true,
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
                        companyName: companyNameForCandidate(p.job!),
                        score: p.matchScore ?? 0,
                      })),
                      5,
                      'job_match',
                      { more, priority: sendAsPriority }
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
                      `Sent 1 ${sendAsPriority ? 'priority ' : ''}match digest to ${userId} ` +
                        `covering ${sendable.length} job(s)`
                    );
                    return {
                      notifiedCount: sendable.length,
                      digests: 1,
                      ...(sendAsPriority ? { priority: true } : {}),
                    };
                  } finally {
                    await redis.del(digestLockKey(userId)).catch(() => {});
                  }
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
