import { IngestRunStatus, JobBoardStatus, JobSourceKind } from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { ingestHttp } from '../http/client';
import { FetchError, type FetchContext } from '../connectors/types';
import {
  fingerprintSeeds,
  nameProbeBoards,
  postsForOthers,
  upsertDiscoveredBoard,
} from '../discovery/discover';
import { approveBoard } from '../notices/boards';
import type { RunContext } from './context';

/**
 * The DISCOVER operation of one source (task 1.8): its connector's own board
 * list (the Workable feed) or, for the public-API ATSs, name probes of the
 * seed list. Careers-page fingerprinting of the seeds runs once a day for
 * every ATS together (ingest/discovery/discover.ts, the dispatch queue); on
 * the careers-site reader, discovering runs its next batch at once (D31).
 * Boards land as CANDIDATE; a source set to auto-approve discovered boards
 * approves them (listed, the employer notified) when they have enough India
 * jobs and don't post for other employers.
 */
export async function discoverBoards(
  ctx: RunContext,
  workDir: string
): Promise<{
  status: IngestRunStatus;
  complete: boolean;
  errorMessage?: string;
  fetchError?: FetchError;
}> {
  const { run, source, policy } = ctx;
  let found = 0;
  let created = 0;
  let fetchError: FetchError | undefined;
  const http: Record<string, number> = {};
  let bytes = 0;
  try {
    if (source.kind === JobSourceKind.JSONLD && ctx.capabilities.multiBoard) {
      // Careers sites come from fingerprinting the seeds (D31): the next batch, now.
      // It files any ATS boards it finds under their own sources too.
      const result = await fingerprintSeeds({ workDir, batch: 50 });
      if (result.skipped) throw new FetchError(result.skipped, 'rate_limited');
      found = result.seeds;
      created = result.careersSites;
    } else if (ctx.connector.listBoards) {
      const fctx: FetchContext = {
        info: ctx.info,
        http: ingestHttp,
        log: (m) => logger.info(`[ingest ${source.key} discover] ${m}`),
        issue: () => {},
        observe: ({ bytes: b, status }) => {
          if (b) bytes += b;
          if (status !== undefined) http[String(status)] = (http[String(status)] ?? 0) + 1;
        },
        conditional: { etag: null, lastModified: null, set: () => {}, notModified: () => {} },
        workDir,
      };
      for await (const ref of ctx.connector.listBoards(fctx)) {
        found++;
        const outcome = await upsertDiscoveredBoard(source.id, {
          ...ref,
          postsForOthers: ref.postsForOthers ?? postsForOthers(ref.displayName),
        });
        if (outcome === 'created') created++;
      }
    } else {
      created = await nameProbeBoards({
        sourceId: source.id,
        sourceKey: source.key,
        kind: source.kind,
        config: ctx.info.config,
        workDir,
      });
      found = created;
    }
  } catch (err) {
    fetchError =
      err instanceof FetchError
        ? err
        : new FetchError(err instanceof Error ? err.message : String(err), 'network_error');
  }

  // Auto-approval, when the source asks for it (off by default).
  let approved = 0;
  if (policy.boards.autoApproveDiscovered && !run.dryRun) {
    const candidates = await prisma.jobSourceBoard.findMany({
      where: {
        sourceId: source.id,
        status: JobBoardStatus.CANDIDATE,
        postsForOthers: false,
        lastIndiaCount: { gte: Math.max(1, policy.boards.minIndiaJobs) },
      },
      select: { id: true },
      take: 200,
    });
    for (const c of candidates) {
      await approveBoard(c.id, 'system').catch((err) =>
        logger.warn('Auto-approving a board failed', {
          err: err instanceof Error ? err.message : err,
        })
      );
      approved++;
    }
  }

  const finishedAt = new Date();
  const status = fetchError
    ? found > 0
      ? IngestRunStatus.PARTIAL
      : IngestRunStatus.FAILED
    : IngestRunStatus.SUCCEEDED;
  await prisma.jobIngestRun.update({
    where: { id: run.id },
    data: {
      status,
      finishedAt,
      durationMs: finishedAt.getTime() - run.startedAt.getTime(),
      boardsDiscovered: created,
      fetched: found,
      bytes: BigInt(bytes),
      httpSummary: http,
      errorMessage: fetchError?.message ?? null,
      preview: { found, created, autoApproved: approved },
    },
  });
  return { status, complete: !fetchError, errorMessage: fetchError?.message, fetchError };
}
