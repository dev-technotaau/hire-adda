import {
  ExternalJobState,
  IngestOperation,
  IngestOperationMode,
  JobBoardStatus,
  JobPublishMode,
  JobRouteStatus,
  JobSourceMedium,
  JobSourceStatus,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import { redis } from '../../config/redis';
import logger from '../../config/logger';
import { getGlobalSettings } from '../policy/global-settings';
import { silentAfterHours } from '../policy/source-policy';
import { effectivePublishMode, policiesFor } from '../runner/context';
import { connectorFor } from '../connectors/registry';
import { SoftHideReason, restoreSoftHidden } from '../persist/lifecycle';
import { ingestGlobalOutage } from '../metrics';
import { notifyAdmins } from '../notify/admin';

/**
 * Silent sources (master §6.4; owner decision, 18 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A source or board with no successful sync for max(3 × cadence, 12 h)
 * (policy `expiry.staleFuseHours`) is silent. Its jobs stay up: a source we
 * can't read says nothing about whether a job is still open at the employer.
 * Until 18 Nov 2026 a staleness fuse soft-hid them (STALE_SOURCE), and
 * Workday's refusals (HTTP 429) kept 1,055 jobs on 54 boards hidden for days,
 * on their way to closing as unseen when their time-to-live ran out. Now:
 *   - nothing is hidden for silence, and a job still hidden for it comes
 *     back here (every 10 minutes, so also one that a worker still running
 *     the old code hides during a rollout);
 *   - a silent scope's live jobs don't run out their time-to-live
 *     (reconcile/expiry.ts): their clock waits until the source is read again;
 *   - the global outage guard still watches for sources going silent at the
 *     same time, which points to Hire Adda's side (the ingest worker, Redis,
 *     Postgres): `job_ingest_global_outage`, the IngestGlobalOutage alert. A
 *     silence it has let pass is known from then on (Redis), as a fused one
 *     used to leave the count, so one long refusal (Workday's) can't hold it
 *     up; while it is up, the new silences stay new until they end.
 * Only a source that syncs on a schedule and publishes by itself goes silent:
 * a pushed or uploaded source, one run by hand, a query source and one whose
 * jobs a person publishes are kept fresh by their time-to-live instead.
 */

/** Media whose jobs arrive by themselves or by hand */
const NEVER_SILENT: JobSourceMedium[] = [JobSourceMedium.PUSH_API, JobSourceMedium.MANUAL];

/** The silences the outage guard already let pass: a JSON list of scope keys */
const KNOWN_KEY = 'ingest:silent:known';
/** The admin notice of an outage, at most this often */
const OUTAGE_NOTICE_EVERY_S = 6 * 3_600;

/** The known silences, or null before the first watch (or once Redis lost them) */
async function knownSilences(): Promise<Set<string> | null> {
  const stored = await redis.get(KNOWN_KEY).catch(() => null);
  if (stored === null) return null;
  try {
    const keys: unknown = JSON.parse(stored);
    return new Set(Array.isArray(keys) ? keys.filter((k) => typeof k === 'string') : []);
  } catch {
    return null;
  }
}

export interface SilentScope {
  label: string;
  sourceId: string;
  /** The board, for a source with boards */
  boardId: string | null;
  /** When it went silent: its last successful sync plus its threshold */
  silentSince: Date;
  /** Stopped on purpose: the engine, its route, source or board paused */
  deliberate: boolean;
}

/** The key a scope, or a record in it, goes by */
export function scopeKey(scope: { sourceId: string; boardId: string | null }): string {
  return scope.boardId ?? `source:${scope.sourceId}`;
}

/** Every source and board silent now. */
export async function silentScopes(now = new Date()): Promise<SilentScope[]> {
  const settings = await getGlobalSettings({ fresh: true });
  const sources = await prisma.jobSource.findMany({
    where: {
      status: { in: [JobSourceStatus.ACTIVE, JobSourceStatus.PAUSED] },
      medium: { notIn: NEVER_SILENT },
    },
    include: {
      route: true,
      fieldPolicy: true,
      operations: { where: { operation: IngestOperation.FETCH_NEW } },
    },
  });
  const out: SilentScope[] = [];
  for (const source of sources) {
    const connector = connectorFor(source.kind);
    const caps = connector.capabilities((source.config ?? {}) as Record<string, unknown>);
    if (caps.snapshot === 'query') continue;
    const fetchOp = source.operations[0];
    if (!fetchOp?.enabled || fetchOp.mode === IngestOperationMode.MANUAL) continue;
    if (effectivePublishMode(source) === JobPublishMode.MANUAL) continue;
    const { policy } = await policiesFor(source, null, settings);
    const cadence = fetchOp.intervalMinutes ?? 60;
    const deliberate =
      settings.state !== 'RUNNING' ||
      source.status === JobSourceStatus.PAUSED ||
      source.route.status === JobRouteStatus.PAUSED;
    if (caps.multiBoard) {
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
        const since = board.lastSuccessAt ?? board.approvedAt;
        if (!since) continue;
        const hours = silentAfterHours(policy, board.cadenceMinutes ?? cadence);
        const silentSince = new Date(since.getTime() + hours * 3_600_000);
        if (silentSince.getTime() > now.getTime()) continue;
        out.push({
          label: `${source.key}/${board.boardKey}`,
          sourceId: source.id,
          boardId: board.id,
          silentSince,
          deliberate: deliberate || board.status === JobBoardStatus.PAUSED,
        });
      }
    } else {
      const since = source.lastSuccessAt ?? source.createdAt;
      const silentSince = new Date(since.getTime() + silentAfterHours(policy, cadence) * 3_600_000);
      if (silentSince.getTime() > now.getTime()) continue;
      out.push({ label: source.key, sourceId: source.id, boardId: null, silentSince, deliberate });
    }
  }
  return out;
}

/**
 * The 10-minute watch: what an earlier version hid for silence comes back,
 * and sources going silent at the same time raise the outage guard. Nothing
 * is hidden.
 */
export async function watchSilentSources(): Promise<{
  restored: number;
  silent: number;
  outage: boolean;
}> {
  const restored = await restoreSoftHidden({}, [SoftHideReason.STALE_SOURCE]);
  const settings = await getGlobalSettings({ fresh: true });
  const scopes = await silentScopes(new Date());
  const keys = scopes.map(scopeKey);
  const known = await knownSilences();
  // The first watch, or a stopped engine (it reads nothing, on purpose): the
  // silences now are known ones, not an outage, so none alerts once it starts.
  if (!known || settings.state === 'STOPPED') {
    await redis.set(KNOWN_KEY, JSON.stringify(keys)).catch(() => {});
    ingestGlobalOutage.set(0);
    return { restored, silent: scopes.length, outage: false };
  }
  const quiet = new Set<string>();
  let jobs = 0;
  for (const scope of scopes) {
    if (scope.deliberate || known.has(scopeKey(scope))) continue;
    const live = await prisma.externalJobLink.count({
      where: {
        ...(scope.boardId ? { boardId: scope.boardId } : { sourceId: scope.sourceId }),
        state: ExternalJobState.ACTIVE,
      },
    });
    if (live === 0) continue;
    jobs += live;
    quiet.add(scope.sourceId);
  }
  const totalLive =
    jobs > 0
      ? await prisma.externalJobLink.count({ where: { state: ExternalJobState.ACTIVE } })
      : 0;
  const outage = quiet.size > 2 || (totalLive > 0 && jobs / totalLive > 0.3);
  ingestGlobalOutage.set(outage ? 1 : 0);
  // What the guard let pass is known from now on; while it is up, the new
  // silences stay new until they end. An ended one leaves either way.
  await redis
    .set(KNOWN_KEY, JSON.stringify(outage ? keys.filter((k) => known.has(k)) : keys))
    .catch(() => {});
  if (outage) {
    logger.error(
      `Ingest global outage guard: ${quiet.size} source(s) with ${jobs} of ${totalLive} live jobs went silent at the same time`
    );
    const fresh = await redis
      .set('ingest:outage-notice', '1', 'EX', OUTAGE_NOTICE_EVERY_S, 'NX')
      .catch(() => 'OK');
    if (fresh === 'OK') {
      await notifyAdmins({
        kind: 'SOURCE_HEALTH',
        title: 'External jobs: many sources silent at once',
        message: `${quiet.size} sources (${jobs} live jobs) went silent at the same time. Presumed a problem on our side (the ingest worker, Redis or Postgres). Their jobs stay up.`,
        link: '/super-admin/external-jobs',
      });
    }
  }
  return { restored, silent: scopes.length, outage };
}
