import { publishEvent } from '../kafka/producer';
import { KafkaTopics } from '../kafka/topics';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { loadSource, policiesFor } from './runner/context';

/**
 * What the engine tells the rest of the platform through Kafka
 * (free-routes §3.6; tasks 2.13 and the side-effect policy)
 * ═══════════════════════════════════════════════════════════════════════
 *
 *   - one summary per ingest run (never one event per job), and one a day for
 *     each source, for BigQuery and the admin event viewer. The API writes them
 *     there: the ingest worker's network rule lets it reach no Google Cloud
 *     address, and BigQuery answers at those (26 Dec 2026);
 *   - per-job job.posted / job.closed only for a source whose policy turns
 *     on `fanout.kafkaPublic` (partner webhooks), marked origin EXTERNAL so
 *     the consumer never starts per-job matching from them.
 */

export async function publishRunSummary(runId: string): Promise<void> {
  try {
    const run = await prisma.jobIngestRun.findUnique({
      where: { id: runId },
      include: { source: { select: { key: true, routeId: true, medium: true } } },
    });
    if (!run || run.dryRun) return;
    await publishEvent(KafkaTopics.INGEST_RUN_COMPLETED, run.id, {
      runId: run.id,
      sourceId: run.sourceId,
      sourceKey: run.source.key,
      routeId: run.source.routeId,
      medium: run.source.medium,
      boardId: run.boardId,
      operation: run.operation,
      trigger: run.trigger,
      status: run.status,
      complete: run.complete,
      durationMs: run.durationMs,
      fetched: run.fetched,
      parsed: run.parsed,
      inScope: run.inScope,
      created: run.created,
      updated: run.updated,
      unchanged: run.unchanged,
      published: run.published,
      held: run.held,
      staged: run.staged,
      quarantined: run.quarantined,
      rejected: run.rejected,
      duplicates: run.duplicates,
      closed: run.closed,
      reopened: run.reopened,
      errors: run.errors,
      bytes: Number(run.bytes),
    });
  } catch (err) {
    logger.debug('Ingest run summary not published', {
      err: err instanceof Error ? err.message : err,
    });
  }
}

/** One source's figures for one day (IST), from the nightly rollup. */
export async function publishSourceDay(
  source: { id: string; key: string },
  day: string,
  figures: Record<string, number | null>
): Promise<void> {
  await publishEvent(KafkaTopics.INGEST_SOURCE_DAILY, `${source.id}:${day}`, {
    day,
    sourceId: source.id,
    sourceKey: source.key,
    ...figures,
  });
}

const fanoutCache = new Map<string, { at: number; on: boolean }>();

async function kafkaPublic(sourceId: string): Promise<boolean> {
  const hit = fanoutCache.get(sourceId);
  if (hit && Date.now() - hit.at < 60_000) return hit.on;
  const source = await loadSource(sourceId);
  const on = source ? (await policiesFor(source, null)).policy.fanout.kafkaPublic : false;
  fanoutCache.set(sourceId, { at: Date.now(), on });
  return on;
}

/** job.posted / job.closed for an external job, when its source publishes them. */
export async function announceExternal(
  kind: 'posted' | 'closed',
  args: { jobPostId: string; sourceId: string; reason?: string }
): Promise<void> {
  try {
    if (!(await kafkaPublic(args.sourceId))) return;
    const job = await prisma.jobPost.findUnique({
      where: { id: args.jobPostId },
      select: {
        id: true,
        title: true,
        companyId: true,
        location: true,
        industry: true,
        skillsRequired: true,
        salaryMin: true,
        salaryMax: true,
        source: { select: { key: true } },
      },
    });
    if (!job) return;
    const base = {
      jobId: job.id,
      origin: 'EXTERNAL',
      sourceKey: job.source?.key ?? null,
      title: job.title,
      companyId: job.companyId,
      location: job.location,
      industry: job.industry,
      skills: job.skillsRequired,
      salary_min: job.salaryMin !== null ? Number(job.salaryMin) : null,
      salary_max: job.salaryMax !== null ? Number(job.salaryMax) : null,
    };
    if (kind === 'posted') await publishEvent(KafkaTopics.JOB_POSTED, job.id, base);
    else {
      await publishEvent(KafkaTopics.JOB_CLOSED, job.id, {
        ...base,
        reason: args.reason ?? 'SOURCE_CLOSED',
      });
    }
  } catch (err) {
    logger.debug('External job event not published', {
      err: err instanceof Error ? err.message : err,
    });
  }
}
