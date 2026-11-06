import type { Prisma } from '@prisma/client';
import { ExternalJobState, IngestOperation, IngestRunStatus, IngestTrigger } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import type { RawJob, RawJobFields } from './types';
import { IssueCollector } from './runner/issues';
import { loadRunContext } from './runner/context';
import { ItemProcessor } from './runner/process';
import { applyPending, reconcileAbsence } from './runner/finalize';
import { runAllowed } from './engine';
import { ExternalCloseReason, closeRecord } from './persist/lifecycle';
import { promoteDuplicate } from './warehouse/actions';
import { publishRunSummary } from './events';

/**
 * Items sent to the engine instead of fetched: the push API (partners) and
 * manual entry in the console (free-routes §6.2, §3.3 MANUAL). They run
 * through the same pipeline as a pulled run, as a PUSH or MANUAL run of
 * their source, so the warehouse, moderation, publish mode, caps and change
 * feed all apply. A full sync is a complete snapshot: anything the partner
 * didn't send closes.
 */

export interface InboundJob {
  externalId: string;
  fields: RawJobFields;
  raw?: unknown;
}

export interface InboundResult {
  runId: string;
  accepted: number;
  rejected: Array<{ externalId: string; code: string; message: string }>;
  closed: number;
}

export async function processInbound(args: {
  sourceId: string;
  mode: 'upsert' | 'close' | 'full-sync';
  jobs: InboundJob[];
  closeIds?: string[];
  trigger: IngestTrigger;
  actorId?: string | null;
  /**
   * The board the jobs are from (stored items processed again): read with
   * what the board knows, its employer's domain and name, its policy and a
   * connected employer's company, as its own runs read them. Without it a
   * careers site's job read again came out different from its next run's
   * (6 Nov 2026), which counted it changed. The run isn't filed under the
   * board: the scheduler reads a board's runs for its pace and its lane.
   */
  boardId?: string | null;
}): Promise<InboundResult> {
  const allowed = await runAllowed(args.trigger, false);
  if (!allowed.ok) throw new AppError(allowed.reason ?? 'Ingestion is off', 503, 'INGEST_OFF');
  const run = await prisma.jobIngestRun.create({
    data: {
      sourceId: args.sourceId,
      operation: IngestOperation.FETCH_NEW,
      trigger: args.trigger,
      status: IngestRunStatus.RUNNING,
      triggeredBy: args.actorId ?? null,
    },
  });
  const ctx = await loadRunContext(run, { boardId: args.boardId });
  const issues = new IssueCollector(run.id, ctx.source.id);
  const processor = new ItemProcessor(ctx, issues, false);
  await processor.init();
  const raws: RawJob[] = [];
  for (const job of args.jobs) {
    raws.push({ externalId: job.externalId, raw: job.raw ?? job.fields, fields: job.fields });
  }
  for (let i = 0; i < raws.length; i += 200) await processor.processBatch(raws.slice(i, i + 200));
  await ctx.mapping.flushHits();

  // An explicit close names a record by its id alone: close it directly.
  let closed = 0;
  for (const externalId of args.closeIds ?? []) {
    const link = await prisma.externalJobLink.findUnique({
      where: { sourceId_externalId: { sourceId: ctx.source.id, externalId } },
    });
    if (!link || link.state === ExternalJobState.CLOSED || link.state === ExternalJobState.PURGED) {
      continue;
    }
    if (link.state === ExternalJobState.ACTIVE || link.state === ExternalJobState.HIDDEN_TEMP) {
      if (
        await closeRecord({
          link,
          reason: ExternalCloseReason.SOURCE_CLOSED,
          runId: run.id,
          sourceKey: ctx.source.key,
        })
      ) {
        closed++;
        // A copy from another source takes its place (§3.16).
        if (link.clusterId) await promoteDuplicate(link.clusterId).catch(() => null);
      }
    } else {
      await prisma.externalJobLink.update({
        where: { id: link.id },
        data: {
          state: ExternalJobState.CLOSED,
          closedAt: new Date(),
          closedReason: ExternalCloseReason.SOURCE_CLOSED,
        },
      });
    }
  }
  const applied = await applyPending(run.id, { fields: ctx.fields, sourceKey: ctx.source.key });
  closed += applied.closed;
  if (args.mode === 'full-sync') {
    closed += await reconcileAbsence({
      scope: { sourceId: ctx.source.id, boardId: ctx.board?.id ?? null },
      seen: processor.seen,
      missingRunsToClose: 1,
      runId: run.id,
      sourceKey: ctx.source.key,
    });
  }
  await issues.flush();
  const rejectedIssues = await prisma.jobIngestIssue.findMany({
    where: { runId: run.id },
    select: { externalId: true, code: true, message: true },
    take: 1000,
  });
  const finishedAt = new Date();
  await prisma.jobIngestRun.update({
    where: { id: run.id },
    data: {
      status: IngestRunStatus.SUCCEEDED,
      complete: args.mode === 'full-sync',
      finishedAt,
      durationMs: finishedAt.getTime() - run.startedAt.getTime(),
      fetched: processor.counters.fetched,
      parsed: processor.counters.parsed,
      inScope: processor.inScope,
      created: processor.counters.created,
      updated: processor.counters.updated,
      unchanged: processor.counters.unchanged,
      published: processor.counters.published,
      staged: processor.counters.staged,
      quarantined: processor.counters.quarantined,
      rejected: processor.counters.rejected,
      duplicates: processor.counters.duplicates,
      closed,
      rejectCounts: issues.counts as Prisma.InputJsonValue,
    },
  });
  // Stored items processed again (EVENT: warehouse/edit.ts reprocessRecords,
  // the rejected re-check among its callers) contacted no one: such a run isn't
  // the source's last run, nor a successful read of it, which its health light
  // reads (5 Nov 2026: re-checks showed Workday "run 2 hours ago" next to an
  // error and a block they hadn't cleared). Pushed and hand-entered items are
  // the source's own and still count.
  if (args.trigger !== IngestTrigger.EVENT) {
    await prisma.jobSource.update({
      where: { id: ctx.source.id },
      data: { lastRunAt: finishedAt, lastSuccessAt: finishedAt },
    });
  }
  void publishRunSummary(run.id);
  return {
    runId: run.id,
    // What reached the warehouse: not the items left out (filters, too old) or that failed.
    accepted: Math.max(
      0,
      processor.counters.parsed -
        processor.counters.rejected -
        processor.droppedParsed -
        (issues.counts.PERSIST_FAILED ?? 0)
    ),
    rejected: [
      ...rejectedIssues.map((i) => ({
        externalId: i.externalId ?? '',
        code: i.code,
        message: i.message,
      })),
      // Outside India, the source's filters, too old: counted only, so named here.
      ...processor.dropped,
    ],
    closed,
  };
}
