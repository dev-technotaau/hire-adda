import {
  ExternalJobState,
  IngestOperation,
  IngestOperationMode,
  JobBoardStatus,
  JobPublishMode,
  JobRouteStatus,
  JobSourceMedium,
  JobSourceStatus,
  type Prisma,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { getGlobalSettings } from '../policy/global-settings';
import { staleFuseHoursFor } from '../policy/source-policy';
import { effectivePublishMode, policiesFor } from '../runner/context';
import { connectorFor } from '../connectors/registry';
import { SoftHideReason, softHide } from '../persist/lifecycle';
import { ingestGlobalOutage } from '../metrics';
import { notifyAdmins } from '../notify/admin';

/**
 * The staleness fuse (master §6.4)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A source or board with no successful sync for max(3 × cadence, 12 h)
 * soft-hides its live jobs (PAUSED, STALE_SOURCE): out of search, the page
 * up with a notice, no deletion signals; the next successful sync restores
 * them. Global outage guard: if more than 2 sources, or more than 30% of the
 * live external jobs, would be fused at once and nothing explains it (the
 * engine isn't paused), the cause is presumed to be on Hire Adda's side
 * (the worker down, Redis or Postgres trouble): nothing is fused and the
 * outage is reported. A STOPPED engine leaves jobs up (free-routes §3.13).
 */

const NO_FUSE: JobSourceMedium[] = [JobSourceMedium.PUSH_API, JobSourceMedium.MANUAL];

interface Candidate {
  label: string;
  sourceId: string;
  where: Prisma.ExternalJobLinkWhereInput;
  jobs: number;
  deliberate: boolean;
}

export async function runStaleFuse(): Promise<{
  fused: number;
  outage: boolean;
  candidates: number;
}> {
  const settings = await getGlobalSettings({ fresh: true });
  if (settings.state === 'STOPPED') {
    ingestGlobalOutage.set(0);
    return { fused: 0, outage: false, candidates: 0 };
  }
  const now = Date.now();
  const sources = await prisma.jobSource.findMany({
    where: {
      status: { in: [JobSourceStatus.ACTIVE, JobSourceStatus.PAUSED] },
      medium: { notIn: NO_FUSE },
    },
    include: {
      route: true,
      fieldPolicy: true,
      operations: { where: { operation: IngestOperation.FETCH_NEW } },
    },
  });
  const candidates: Candidate[] = [];
  for (const source of sources) {
    const connector = connectorFor(source.kind);
    const caps = connector.capabilities((source.config ?? {}) as Record<string, unknown>);
    if (caps.snapshot === 'query') continue;
    // Only a source that syncs on a schedule can go quiet: an uploaded file, or
    // a source run by hand (MANUAL), is kept fresh by its TTL instead.
    const fetchOp = source.operations[0];
    if (!fetchOp?.enabled || fetchOp.mode === IngestOperationMode.MANUAL) continue;
    if (effectivePublishMode(source) === JobPublishMode.MANUAL) continue;
    const { policy } = await policiesFor(source, null, settings);
    const cadence = source.operations[0]?.intervalMinutes ?? 60;
    // A pause (engine, route or source) is deliberate: the outage guard doesn't apply to it.
    const deliberate =
      settings.state === 'PAUSED' ||
      source.status === JobSourceStatus.PAUSED ||
      source.route.status === JobRouteStatus.PAUSED;
    if (connector.multiBoard) {
      const boards = await prisma.jobSourceBoard.findMany({
        where: {
          sourceId: source.id,
          status: { in: [JobBoardStatus.ACTIVE, JobBoardStatus.PAUSED] },
        },
        select: {
          id: true,
          boardKey: true,
          cadenceMinutes: true,
          lastSuccessAt: true,
          approvedAt: true,
          status: true,
        },
      });
      for (const board of boards) {
        const hours = staleFuseHoursFor(policy, board.cadenceMinutes ?? cadence);
        const since = board.lastSuccessAt ?? board.approvedAt;
        if (!since || now - since.getTime() < hours * 3_600_000) continue;
        const where = { boardId: board.id };
        const jobs = await prisma.externalJobLink.count({
          where: { ...where, state: ExternalJobState.ACTIVE },
        });
        if (jobs === 0) continue;
        candidates.push({
          label: `${source.key}/${board.boardKey}`,
          sourceId: source.id,
          where,
          jobs,
          deliberate: deliberate || board.status === JobBoardStatus.PAUSED,
        });
      }
    } else {
      const hours = staleFuseHoursFor(policy, cadence);
      const since = source.lastSuccessAt ?? source.createdAt;
      if (now - since.getTime() < hours * 3_600_000) continue;
      const where = { sourceId: source.id };
      const jobs = await prisma.externalJobLink.count({
        where: { ...where, state: ExternalJobState.ACTIVE },
      });
      if (jobs === 0) continue;
      candidates.push({ label: source.key, sourceId: source.id, where, jobs, deliberate });
    }
  }
  if (candidates.length === 0) {
    ingestGlobalOutage.set(0);
    return { fused: 0, outage: false, candidates: 0 };
  }
  const undeliberate = candidates.filter((c) => !c.deliberate);
  const totalLive = await prisma.externalJobLink.count({
    where: { state: ExternalJobState.ACTIVE },
  });
  const undeliberateJobs = undeliberate.reduce((s, c) => s + c.jobs, 0);
  const distinctSources = new Set(undeliberate.map((c) => c.sourceId)).size;
  const outage = distinctSources > 2 || (totalLive > 0 && undeliberateJobs / totalLive > 0.3);
  ingestGlobalOutage.set(outage ? 1 : 0);
  let fused = 0;
  for (const candidate of candidates) {
    if (outage && !candidate.deliberate) continue;
    fused += await softHide(candidate.where, SoftHideReason.STALE_SOURCE);
  }
  if (outage) {
    logger.error(
      `Ingest global outage guard: ${distinctSources} source(s), ${undeliberateJobs} of ${totalLive} live jobs would be fused — held back`
    );
    await notifyAdmins({
      kind: 'SOURCE_HEALTH',
      title: 'External jobs: many sources silent at once',
      message: `${distinctSources} sources (${undeliberateJobs} live jobs) haven't synced in time. Presumed a problem on our side (the ingest worker, Redis or Postgres): nothing was hidden.`,
      link: '/super-admin/external-jobs',
    });
  } else if (fused > 0) {
    await notifyAdmins({
      kind: 'SOURCE_HEALTH',
      title: `${fused} external jobs soft-hidden: their source went quiet`,
      message: `No successful sync in time for ${candidates.map((c) => c.label).join(', ')}. They come back with the next successful sync.`,
      link: '/super-admin/external-jobs',
    });
  }
  return { fused, outage, candidates: candidates.length };
}
