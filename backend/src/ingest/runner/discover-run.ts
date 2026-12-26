import { IngestRunStatus, IngestTrigger, JobBoardStatus, JobSourceKind } from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { ingestHttp } from '../http/client';
import { isHeld, type CrawlHeldError } from '../http/held';
import { FetchError, type FetchContext } from '../connectors/types';
import {
  fingerprintSeeds,
  nameProbeBoards,
  namesPace,
  postsForOthers,
  upsertDiscoveredBoard,
} from '../discovery/discover';
import { WEBSITE_CHECKS, takeDue, takeNow } from '../discovery/pace';
import { approveBoard } from '../notices/boards';
import { getGlobalSettings } from '../policy/global-settings';
import type { RunContext } from './context';

/** Website checks, or names tried, when someone presses Discover: of what the day has left. */
const ASKED_FOR = 10;

/**
 * The DISCOVER operation of one source (task 1.8): its connector's own board
 * list (the Workable feed) or, for the public-API ATSs, name probes of the
 * seed list. The website checks and name probes run all day at an even pace
 * (housekeeping.ts, discovery/pace.ts), so a source's weekly run has only what
 * is due at that moment; someone who presses Discover gets a few at once
 * (D31), out of the same day's number.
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
  let approved = 0;
  let fetchError: FetchError | undefined;
  let held: CrawlHeldError | undefined;
  /** How many of a day's checks this run may do */
  const share = async (name: string, perDay: number): Promise<number> =>
    run.trigger === IngestTrigger.SCHEDULE
      ? takeDue(name, perDay)
      : takeNow(name, perDay, ASKED_FOR);
  const http: Record<string, number> = {};
  let bytes = 0;
  try {
    if (source.kind === JobSourceKind.JSONLD && ctx.capabilities.multiBoard) {
      // Careers sites come from fingerprinting the seeds (D31): the next batch, now.
      // It files any ATS boards it finds under their own sources too.
      // Boards are approved as they're filed, when their source approves them
      // (never in a dry run)
      const { discoveryWebsitesPerDay } = await getGlobalSettings();
      const result = await fingerprintSeeds({
        workDir,
        batch: () => share(WEBSITE_CHECKS, discoveryWebsitesPerDay),
        approve: !run.dryRun,
      });
      // Another website check holds the lock: its batch files (and approves)
      // boards itself; this run still approves those waiting, below
      if (result.skipped) {
        logger.info(`[ingest ${source.key} discover] ${result.skipped}: approving waiting boards`);
      }
      found = result.seeds;
      created = result.careersSites;
      approved += result.approved ?? 0;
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
      const { discoveryNameProbesPerDay } = await getGlobalSettings();
      created = await nameProbeBoards({
        sourceId: source.id,
        sourceKey: source.key,
        kind: source.kind,
        config: ctx.info.config,
        workDir,
        batch: await share(namesPace(source.key), discoveryNameProbesPerDay),
      });
      found = created;
    }
  } catch (err) {
    if (isHeld(err)) held = err;
    else {
      fetchError =
        err instanceof FetchError
          ? err
          : new FetchError(err instanceof Error ? err.message : String(err), 'network_error');
    }
  }

  // Auto-approval, when the source asks for it (off by default).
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
      // Counted when it went through: the run's preview says how many were
      const ok = await approveBoard(c.id, 'system').then(
        () => true,
        (err: unknown) => {
          logger.warn('Auto-approving a board failed', {
            err: err instanceof Error ? err.message : err,
          });
          return false;
        }
      );
      if (ok) approved++;
    }
  }

  const finishedAt = new Date();
  const status = held
    ? IngestRunStatus.CANCELLED
    : fetchError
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
      errorMessage: fetchError?.message ?? held?.message ?? null,
      preview: { found, created, autoApproved: approved },
    },
  });
  return { status, complete: !fetchError && !held, errorMessage: fetchError?.message, fetchError };
}
