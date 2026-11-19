import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import {
  IngestOperation,
  IngestRunStatus,
  IngestTrigger,
  JobScheduledRunStatus,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error';
import { acquireLock, releaseLock } from '../../utils/distributed-lock';
import { createRun } from '../scheduler/operations';
import { applySuspectRunChanges, confirmSuspectRun, ignoreSuspectRun } from '../runner/suspect';
import { countsBy, csvList, pageArgs, paged, serialiseRun, tableSort } from './util';
import { listOrderBy } from '../../utils/list-sort';

/**
 * Runs and logs (master §9.15; free-routes §3.13): run history, issues by
 * code, re-runs (now or scheduled), cancel, and the suspect-run decision.
 */

export const runFilterSchema = z.object({
  routeId: z.string().uuid().optional(),
  sourceId: z.string().uuid().optional(),
  boardId: z.string().uuid().optional(),
  operation: csvList(z.nativeEnum(IngestOperation)).optional(),
  status: csvList(z.nativeEnum(IngestRunStatus)).optional(),
  trigger: csvList(z.nativeEnum(IngestTrigger)).optional(),
  dryRun: z.enum(['yes', 'no']).optional(),
  suspect: z.enum(['open']).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export async function listRuns(f: z.infer<typeof runFilterSchema>) {
  const p = pageArgs(f);
  const where: Prisma.JobIngestRunWhereInput = {};
  if (f.sourceId) where.sourceId = f.sourceId;
  if (f.routeId) where.source = { routeId: f.routeId };
  if (f.boardId) where.boardId = f.boardId;
  if (f.operation?.length) where.operation = { in: f.operation };
  if (f.status?.length) where.status = { in: f.status };
  if (f.trigger?.length) where.trigger = { in: f.trigger };
  if (f.dryRun) where.dryRun = f.dryRun === 'yes';
  if (f.suspect === 'open') {
    where.status = IngestRunStatus.SUSPECT;
    where.suspectDecision = null;
  }
  if (f.from || f.to) {
    where.startedAt = {
      ...(f.from ? { gte: new Date(f.from) } : {}),
      ...(f.to ? { lte: new Date(f.to) } : {}),
    };
  }
  const [items, total, statuses] = await Promise.all([
    prisma.jobIngestRun.findMany({
      where,
      orderBy: listOrderBy<Prisma.JobIngestRunOrderByWithRelationInput>(
        tableSort(f),
        {
          startedAt: (o) => ({ startedAt: o }),
          source: (o) => ({ source: { displayName: o } }),
          operation: (o) => ({ operation: o }),
          trigger: (o) => ({ trigger: o }),
          status: (o) => ({ status: o }),
          durationMs: (o) => ({ durationMs: { sort: o, nulls: 'last' } }),
          fetched: (o) => ({ fetched: o }),
          created: (o) => ({ created: o }),
          updated: (o) => ({ updated: o }),
          published: (o) => ({ published: o }),
          closed: (o) => ({ closed: o }),
          issues: (o) => ({ issues: { _count: o } }),
        },
        { startedAt: 'desc' },
        (o) => ({ id: o })
      ),
      skip: p.skip,
      take: p.take,
      include: {
        source: { select: { id: true, key: true, displayName: true } },
        board: { select: { id: true, boardKey: true, displayName: true } },
        _count: { select: { issues: true } },
      },
      omit: { preview: true },
    }),
    prisma.jobIngestRun.count({ where }),
    prisma.jobIngestRun.groupBy({
      by: ['status'],
      where: { ...where, status: undefined },
      _count: { _all: true },
    }),
  ]);
  return {
    ...paged(items.map(serialiseRun), total, p),
    statusCounts: countsBy(statuses, 'status'),
  };
}

export const issueFilterSchema = z.object({
  code: z.string().trim().max(80).optional(),
  severity: z.enum(['INFO', 'WARN', 'ERROR']).optional(),
  stage: z.string().trim().max(20).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

/**
 * The latest run that read a held run's board after it: the same board and
 * operation, not a dry run, one that read jobs (or is reading them now),
 * whatever its outcome. Confirm closes by the held run's own snapshot, so once
 * such a run has listed jobs the snapshot lacks (a held run creates new ones
 * too), Confirm would close them; Apply changes only wouldn't.
 */
export function laterRead(run: {
  sourceId: string;
  boardId: string | null;
  operation: IngestOperation;
  startedAt: Date;
}): Promise<{ startedAt: Date; status: IngestRunStatus } | null> {
  return prisma.jobIngestRun.findFirst({
    where: {
      sourceId: run.sourceId,
      boardId: run.boardId,
      operation: run.operation,
      dryRun: false,
      startedAt: { gt: run.startedAt },
      OR: [{ status: IngestRunStatus.RUNNING }, { fetched: { gt: 0 } }],
    },
    orderBy: { startedAt: 'desc' },
    select: { startedAt: true, status: true },
  });
}

export async function runDetail(id: string, f: z.infer<typeof issueFilterSchema>) {
  const run = await prisma.jobIngestRun.findUnique({
    where: { id },
    include: {
      source: {
        select: { id: true, key: true, displayName: true, kind: true, medium: true, routeId: true },
      },
      board: { select: { id: true, boardKey: true, displayName: true } },
    },
  });
  if (!run) throw new AppError('Run not found', 404);
  const p = pageArgs(f);
  const issueWhere: Prisma.JobIngestIssueWhereInput = {
    runId: id,
    ...(f.code ? { code: f.code } : {}),
    ...(f.severity ? { severity: f.severity } : {}),
    ...(f.stage ? { stage: f.stage } : {}),
  };
  const undecided = run.status === IngestRunStatus.SUSPECT && !run.suspectDecision;
  const [issues, issueTotal, byCode, reruns, pendingChanges, pendingRows, later] =
    await Promise.all([
      prisma.jobIngestIssue.findMany({
        where: issueWhere,
        orderBy: listOrderBy<Prisma.JobIngestIssueOrderByWithRelationInput>(
          tableSort(f),
          {
            item: (o) => ({ externalId: { sort: o, nulls: 'last' } }),
            stage: (o) => ({ stage: o }),
            code: (o) => ({ code: o }),
            severity: (o) => ({ severity: o }),
            message: (o) => ({ message: o }),
            createdAt: (o) => ({ createdAt: o }),
          },
          { createdAt: 'asc' },
          (o) => ({ id: o })
        ),
        skip: p.skip,
        take: p.take,
      }),
      prisma.jobIngestIssue.count({ where: issueWhere }),
      prisma.jobIngestIssue.groupBy({
        by: ['code', 'severity', 'stage'],
        where: { runId: id },
        _count: { _all: true },
        orderBy: { _count: { code: 'desc' } },
      }),
      prisma.jobIngestRun.findMany({
        where: { rerunOfId: id },
        select: { id: true, status: true, startedAt: true, trigger: true },
        orderBy: { startedAt: 'desc' },
      }),
      undecided
        ? prisma.externalJobLink.count({ where: { pendingRunId: id } })
        : Promise.resolve(0),
      // What the held changes are: content updates, hides, closes, reopens.
      undecided
        ? prisma.$queryRaw<Array<{ action: string; n: number }>>`
          SELECT coalesce("pendingPatch"->>'action', 'none') AS "action", count(*)::int AS "n"
          FROM "ExternalJobLink"
          WHERE "pendingRunId" = ${id}
          GROUP BY 1`
        : Promise.resolve([]),
      // The board has been read since: Confirm would replay this run's old snapshot.
      undecided ? laterRead(run) : Promise.resolve(null),
    ]);
  return {
    run: serialiseRun(run),
    issues: paged(issues, issueTotal, p),
    issuesByCode: byCode.map((g) => ({
      code: g.code,
      severity: g.severity,
      stage: g.stage,
      count: g._count._all,
    })),
    reruns,
    pendingChanges,
    pendingByAction: Object.fromEntries(pendingRows.map((r) => [r.action, Number(r.n)])),
    laterReadAt: later?.startedAt ?? null,
  };
}

const RERUNNABLE: IngestRunStatus[] = [
  IngestRunStatus.FAILED,
  IngestRunStatus.PARTIAL,
  IngestRunStatus.CANCELLED,
  IngestRunStatus.ABORTED,
  IngestRunStatus.SUCCEEDED,
];

export const rerunSchema = z.object({
  at: z.string().datetime().optional(),
  note: z.string().trim().max(500).optional(),
});

/** Re-run a run now, or schedule the re-run (a JobScheduledRun). */
export async function rerun(id: string, input: z.infer<typeof rerunSchema>, actorId: string) {
  const run = await prisma.jobIngestRun.findUnique({ where: { id } });
  if (!run) throw new AppError('Run not found', 404);
  if (!RERUNNABLE.includes(run.status)) {
    throw new AppError(`A ${run.status.toLowerCase()} run can't be re-run`, 409);
  }
  if (input.at && new Date(input.at).getTime() > Date.now() + 60_000) {
    const scheduled = await prisma.jobScheduledRun.create({
      data: {
        sourceId: run.sourceId,
        boardId: run.boardId,
        operation: run.operation,
        runAt: new Date(input.at),
        trigger: IngestTrigger.RERUN,
        rerunOfId: run.id,
        note: input.note ?? null,
        createdBy: actorId,
        status: JobScheduledRunStatus.PENDING,
      },
    });
    return { scheduledRunId: scheduled.id, runAt: scheduled.runAt };
  }
  return createRun({
    sourceId: run.sourceId,
    boardId: run.boardId,
    operation: run.operation,
    trigger: IngestTrigger.RERUN,
    dryRun: run.dryRun,
    itemLimit: run.itemLimit,
    rerunOfId: run.id,
    triggeredBy: actorId,
  });
}

/** Cancel a queued run at once, or a running one at its next batch boundary. */
export async function cancelRun(id: string, actorId: string) {
  const run = await prisma.jobIngestRun.findUnique({ where: { id } });
  if (!run) throw new AppError('Run not found', 404);
  if (run.status === IngestRunStatus.QUEUED) {
    const res = await prisma.jobIngestRun.updateMany({
      where: { id, status: IngestRunStatus.QUEUED },
      data: {
        status: IngestRunStatus.CANCELLED,
        finishedAt: new Date(),
        errorMessage: `Cancelled by ${actorId}`,
      },
    });
    if (res.count > 0) return { cancelled: true };
  }
  if (run.status === IngestRunStatus.RUNNING || run.status === IngestRunStatus.QUEUED) {
    await prisma.jobIngestRun.update({ where: { id }, data: { cancelRequested: true } });
    return { cancelRequested: true };
  }
  throw new AppError(`A ${run.status.toLowerCase()} run can't be cancelled`, 409);
}

export const SUSPECT_DECISIONS = ['confirm', 'apply', 'ignore'] as const;
export type SuspectDecision = (typeof SUSPECT_DECISIONS)[number];

export const suspectDecisionSchema = z.object({ decision: z.enum(SUSPECT_DECISIONS) });

/** One decision at a time per run: a second one (bulk, another tab) waits its turn. */
const DECISION_LOCK_S = 15 * 60;

export type SuspectOutcome =
  | Awaited<ReturnType<typeof confirmSuspectRun>>
  | Awaited<ReturnType<typeof applySuspectRunChanges>>
  | Awaited<ReturnType<typeof ignoreSuspectRun>>;

export async function decideSuspect(
  id: string,
  decision: SuspectDecision,
  actorId: string
): Promise<SuspectOutcome> {
  const key = `lock:ingest:suspect-decision:${id}`;
  const lock = await acquireLock(key, DECISION_LOCK_S);
  if (!lock) throw new AppError('This run is being decided already', 409);
  try {
    if (decision === 'confirm') return await confirmSuspectRun(id, actorId);
    if (decision === 'apply') return await applySuspectRunChanges(id, actorId);
    return await ignoreSuspectRun(id, actorId);
  } finally {
    await releaseLock(key, lock);
  }
}

/**
 * Decide many held runs at once, each as its run page's button does: confirm,
 * apply changes only, or ignore. The runs picked, or every undecided one
 * matching the Runs page's filter. Oldest first, for about BULK_BUDGET_MS a
 * request, so no proxy cuts it off: `remaining` says how many are left, and
 * the page asks again with the runs that failed or were skipped in
 * `excludeIds`.
 *
 * Confirm closes by each run's own snapshot, so a run whose board has been
 * read since (laterRead; its page warns of it) is skipped and left undecided:
 * confirming it would close jobs listed since (a held JPMorgan run confirmed
 * on 3 Nov 2026 closed 12 posted after it). Apply changes only, or a look at
 * the run, decides those.
 */
export const suspectBulkSchema = z.object({
  decision: z.enum(SUSPECT_DECISIONS),
  selection: z.union([
    z.object({ ids: z.array(z.string().uuid()).min(1).max(200) }),
    z.object({
      filter: runFilterSchema.pick({
        routeId: true,
        sourceId: true,
        boardId: true,
        from: true,
        to: true,
      }),
    }),
  ]),
  excludeIds: z.array(z.string().uuid()).max(1000).optional(),
});

const BULK_BUDGET_MS = 25_000;
const BULK_BATCH = 200;

export async function decideSuspectBulk(input: z.infer<typeof suspectBulkSchema>, actorId: string) {
  const excluded = new Set(input.excludeIds ?? []);
  const where: Prisma.JobIngestRunWhereInput = {
    status: IngestRunStatus.SUSPECT,
    suspectDecision: null,
  };
  if ('ids' in input.selection) {
    where.id = { in: input.selection.ids.filter((runId) => !excluded.has(runId)) };
  } else {
    const f = input.selection.filter;
    if (f.sourceId) where.sourceId = f.sourceId;
    if (f.routeId) where.source = { routeId: f.routeId };
    if (f.boardId) where.boardId = f.boardId;
    if (f.from || f.to) {
      where.startedAt = {
        ...(f.from ? { gte: new Date(f.from) } : {}),
        ...(f.to ? { lte: new Date(f.to) } : {}),
      };
    }
    if (excluded.size) where.id = { notIn: [...excluded] };
  }
  const runs = await prisma.jobIngestRun.findMany({
    where,
    select: { id: true, sourceId: true, boardId: true, operation: true, startedAt: true },
    orderBy: { startedAt: 'asc' },
    take: BULK_BATCH,
  });

  const started = Date.now();
  const totals = { applied: 0, recheck: 0, dropped: 0, discarded: 0, closed: 0 };
  const failures: Array<{ id: string; error: string }> = [];
  /** Runs Confirm left undecided: their board was read at `readAt`, after them */
  const skips: Array<{ id: string; readAt: string }> = [];
  let succeeded = 0;
  for (const run of runs) {
    // Always at least one run decided or tried, so every request makes progress.
    if (succeeded + failures.length > 0 && Date.now() - started > BULK_BUDGET_MS) break;
    if (input.decision === 'confirm') {
      const later = await laterRead(run);
      if (later) {
        skips.push({ id: run.id, readAt: later.startedAt.toISOString() });
        continue;
      }
    }
    try {
      const outcome = await decideSuspect(run.id, input.decision, actorId);
      succeeded++;
      if ('recheck' in outcome) {
        totals.applied += outcome.applied;
        totals.recheck += outcome.recheck;
        totals.dropped += outcome.dropped;
      } else if ('discarded' in outcome) {
        totals.discarded += outcome.discarded;
      } else {
        totals.applied += outcome.applied;
        totals.closed += outcome.closed;
      }
    } catch (err) {
      failures.push({ id: run.id, error: err instanceof Error ? err.message : String(err) });
    }
  }
  const leftOut = [...failures.map((f) => f.id), ...skips.map((s) => s.id)];
  const remaining = await prisma.jobIngestRun.count({
    where: leftOut.length ? { AND: [where, { id: { notIn: leftOut } }] } : where,
  });
  return {
    succeeded,
    failed: failures.length,
    failures: failures.slice(0, 50),
    // Every one (a batch's at most): the page leaves them out of its next requests
    skipped: skips.length,
    skips,
    remaining,
    ...totals,
  };
}

/** Issue codes across runs (the "issues by code" view). */
export async function issueCodes(f: { sourceId?: string; days?: number }) {
  const since = new Date(Date.now() - (f.days ?? 7) * 86_400_000);
  const rows = await prisma.jobIngestIssue.groupBy({
    by: ['code', 'severity', 'stage'],
    where: { createdAt: { gte: since }, ...(f.sourceId ? { sourceId: f.sourceId } : {}) },
    _count: { _all: true },
    orderBy: { _count: { code: 'desc' } },
    take: 200,
  });
  return rows.map((g) => ({
    code: g.code,
    severity: g.severity,
    stage: g.stage,
    count: g._count._all,
  }));
}
