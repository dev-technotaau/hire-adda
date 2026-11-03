import { ExternalJobState, Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { redis } from '../../config/redis';
import logger from '../../config/logger';
import { getGlobalSettings } from '../policy/global-settings';
import type { SourcePolicy } from '../policy/source-policy';
import { loadSource, policiesFor, type SourceWithRoute } from '../runner/context';
import { normalisedOf } from '../warehouse/actions';
import { reconsiderSeoMode } from '../seo/ramp';
import { SCAM_RULES_VERSION, moderateJob, officialNotice } from './moderate';

/**
 * Keep stored scam scores in step with the scam rules
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A record is scored when its source changes it, so a corrected rule would
 * otherwise reach new and changed jobs only. When SCAM_RULES_VERSION moves, a
 * housekeeping job walks the records a batch at a time:
 *   - a live, staged or duplicate record the rules now score lower takes the
 *     new score and reasons. A live job that drops under the index gate's 30
 *     is offered one of today's indexing places; the daily promotion takes
 *     the rest.
 *   - a record the engine rejected for a scam rule that no longer fires is
 *     decided again at its next sighting, like any record whose content changed.
 * It never raises a score or changes a state by itself: a higher score means
 * something other than the rules changed, and a run decides that.
 */

/** Records read per run. Every five minutes this covers 3,600 an hour. */
const BATCH = 300;
const STATE_KEY = 'ingest:rescore-scam';
const SCORED: ExternalJobState[] = [
  ExternalJobState.ACTIVE,
  ExternalJobState.HIDDEN_TEMP,
  ExternalJobState.STAGED,
  ExternalJobState.DUPLICATE,
];
/** indexableSeoMode keeps a job with a scam score of 30 or more out of search engines. */
const INDEX_GATE = 30;

interface WalkState {
  version: number;
  /** The last record done; the walk resumes after it */
  cursor: string | null;
  done: boolean;
}

interface SourceRules {
  source: SourceWithRoute;
  policy: SourcePolicy;
}

/** One batch of the walk; a no-op once every record has met the current rules. */
export async function rescoreScam(): Promise<{
  read: number;
  lowered: number;
  indexed: number;
  reconsidered: number;
  done: boolean;
}> {
  const raw = await redis.get(STATE_KEY);
  let state: WalkState | null = null;
  try {
    state = raw ? (JSON.parse(raw) as WalkState) : null;
  } catch {
    state = null;
  }
  const same = state?.version === SCAM_RULES_VERSION;
  if (same && state?.done) return { read: 0, lowered: 0, indexed: 0, reconsidered: 0, done: true };
  const cursor = same ? (state?.cursor ?? null) : null;

  const rows = await prisma.externalJobLink.findMany({
    where: {
      ...(cursor ? { id: { gt: cursor } } : {}),
      NOT: [{ normalised: { equals: Prisma.DbNull } }],
      OR: [
        { state: { in: SCORED } },
        // Rejected by the engine for a scam rule; a person's rejection stays.
        { state: ExternalJobState.REJECTED, rejectCode: { startsWith: 'SCAM_' }, rejectedBy: null },
      ],
    },
    orderBy: { id: 'asc' },
    take: BATCH,
    select: {
      id: true,
      sourceId: true,
      boardId: true,
      state: true,
      jobPostId: true,
      companyId: true,
      flags: true,
      qualityScore: true,
      scamScore: true,
      decisions: true,
      normalised: true,
    },
  });

  const settings = await getGlobalSettings({ fresh: true });
  const rules = new Map<string, SourceRules | null>();
  const rulesFor = async (sourceId: string, boardId: string | null) => {
    const key = `${sourceId}|${boardId ?? ''}`;
    if (!rules.has(key)) {
      const source = await loadSource(sourceId);
      const board = boardId
        ? await prisma.jobSourceBoard.findUnique({
            where: { id: boardId },
            select: { legalBasis: true },
          })
        : null;
      rules.set(
        key,
        source ? { source, policy: (await policiesFor(source, board, settings)).policy } : null
      );
    }
    return rules.get(key) ?? null;
  };

  let lowered = 0;
  let indexed = 0;
  let reconsidered = 0;
  for (const row of rows) {
    const job = normalisedOf(row);
    const ctx = job ? await rulesFor(row.sourceId, row.boardId) : null;
    if (!job || !ctx) continue;
    const official = officialNotice(ctx.source, job.applyHost) === true;
    const outcome = moderateJob(job, ctx.policy, { official });

    if (row.state === ExternalJobState.REJECTED) {
      if (outcome.verdict === 'reject') continue;
      // Decided again, with the current rules, the next time a run sees it.
      await prisma.externalJobLink.update({
        where: { id: row.id },
        data: { contentHash: 'reprocess' },
      });
      reconsidered += 1;
      continue;
    }

    if (outcome.scamScore >= row.scamScore) continue;
    await prisma.externalJobLink.update({
      where: { id: row.id },
      data: {
        scamScore: outcome.scamScore,
        decisions: {
          ...((row.decisions as Prisma.JsonObject | null) ?? {}),
          scamRules: outcome.hits.map((h) => ({
            rule: h.rule,
            score: h.score,
            evidence: h.evidence,
          })),
          keywordTerms: outcome.keywordTerms,
          rescoredAt: new Date().toISOString(),
        } as Prisma.InputJsonValue,
      },
    });
    lowered += 1;

    if (
      row.state === ExternalJobState.ACTIVE &&
      row.jobPostId &&
      row.scamScore >= INDEX_GATE &&
      outcome.scamScore < INDEX_GATE
    ) {
      const mode = await reconsiderSeoMode({
        jobPostId: row.jobPostId,
        policy: ctx.policy,
        sourceId: row.sourceId,
        settings,
        job: {
          descriptionText: job.descriptionText,
          flags: row.flags,
          companyResolved: Boolean(row.companyId),
          qualityScore: row.qualityScore,
          scamScore: outcome.scamScore,
        },
        official,
      }).catch((err: unknown) => {
        logger.warn('Re-scored job could not be offered an indexing place', {
          linkId: row.id,
          err: err instanceof Error ? err.message : err,
        });
        return null;
      });
      if (mode) indexed += 1;
    }
  }

  const done = rows.length < BATCH;
  const next: WalkState = {
    version: SCAM_RULES_VERSION,
    cursor: rows.at(-1)?.id ?? cursor,
    done,
  };
  await redis.set(STATE_KEY, JSON.stringify(next));
  if (lowered > 0 || reconsidered > 0 || done) {
    logger.info('Re-scored scam rules', {
      read: rows.length,
      lowered,
      indexed,
      reconsidered,
      done,
    });
  }
  return { read: rows.length, lowered, indexed, reconsidered, done };
}
