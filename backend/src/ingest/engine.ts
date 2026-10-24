import {
  IngestMissedRunPolicy,
  IngestRunStatus,
  IngestTrigger,
  JobBoardStatus,
  JobSourceStatus,
} from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { isFeatureEnabled } from '../config/feature-flags';
import {
  getGlobalSettings,
  updateGlobalSettings,
  type EngineState,
  type GlobalSettings,
} from './policy/global-settings';
import { nextRunAfter } from './scheduler/schedule';
import { ingestEngineState } from './metrics';

/**
 * The engine's switches (free-routes §3.13; master §9.14)
 * ═══════════════════════════════════════════════════════════════════════
 *
 *   code master   Remote Config `enableJobIngestion` (off by default): with
 *                 it off, nothing runs — not even dry runs.
 *   engine state  RUNNING: normal. PAUSED: the dispatcher starts nothing
 *                 new, runs in progress finish, a person's runs still go.
 *                 STOPPED: runs in progress are cancelled at their next
 *                 batch boundary and only dry runs and connection tests go.
 *   infrastructure  scaling the ingest-worker Deployment to zero.
 */

export async function codeMasterOn(): Promise<boolean> {
  try {
    return await isFeatureEnabled('enableJobIngestion');
  } catch {
    return false;
  }
}

/** Whether a run with this trigger may start now, and why not. */
export async function runAllowed(
  trigger: IngestTrigger,
  dryRun: boolean
): Promise<{ ok: boolean; reason?: string }> {
  if (!(await codeMasterOn())) {
    return {
      ok: false,
      reason: 'Ingestion is switched off in code (Remote Config enableJobIngestion)',
    };
  }
  const settings = await getGlobalSettings();
  if (dryRun) return { ok: true };
  if (settings.state === 'STOPPED') return { ok: false, reason: 'The engine is stopped' };
  if (settings.state === 'PAUSED') {
    const byPerson: IngestTrigger[] = [
      IngestTrigger.MANUAL,
      IngestTrigger.RERUN,
      IngestTrigger.BACKFILL,
      IngestTrigger.PUSH,
      IngestTrigger.EVENT,
    ];
    if (!byPerson.includes(trigger)) return { ok: false, reason: 'The engine is paused' };
  }
  return { ok: true };
}

/** Publish the engine state as a metric (for the dashboard and alerts). */
export async function reportEngineState(settings?: GlobalSettings): Promise<void> {
  const s = settings ?? (await getGlobalSettings());
  const code = await codeMasterOn();
  for (const state of ['RUNNING', 'PAUSED', 'STOPPED', 'DISABLED']) {
    ingestEngineState.set({ state }, 0);
  }
  ingestEngineState.set({ state: code ? s.state : 'DISABLED' }, 1);
}

/**
 * When the engine resumes: each operation's missed runs either collapse into
 * one run now (the default) or are skipped to the next slot. Boards follow
 * their source's fetch operation.
 */
export async function applyMissedRunRules(): Promise<{ collapsed: number; skipped: number }> {
  const now = new Date();
  const overdue = await prisma.jobSourceOperation.findMany({
    where: { enabled: true, nextRunAt: { lt: now } },
  });
  let collapsed = 0;
  let skipped = 0;
  for (const op of overdue) {
    const next = op.missedRunPolicy === IngestMissedRunPolicy.SKIP ? nextRunAfter(op, now) : now;
    await prisma.jobSourceOperation.update({ where: { id: op.id }, data: { nextRunAt: next } });
    if (op.missedRunPolicy === IngestMissedRunPolicy.SKIP) {
      skipped++;
      await prisma.jobSourceBoard.updateMany({
        where: { sourceId: op.sourceId, status: JobBoardStatus.ACTIVE, nextRunAt: { lt: now } },
        data: { nextRunAt: next },
      });
    } else {
      collapsed++;
    }
  }
  return { collapsed, skipped };
}

/** Set the engine state (Overview: start, pause, resume, stop). */
export async function setEngineState(
  next: EngineState,
  actorId: string,
  reason?: string | null
): Promise<GlobalSettings> {
  const current = await getGlobalSettings({ fresh: true });
  const settings = await updateGlobalSettings(
    {
      state: next,
      stateChangedAt: new Date().toISOString(),
      stateChangedBy: actorId,
      stateReason: reason ?? null,
    },
    actorId
  );
  if (next === 'STOPPED') {
    // Cancelled at each run's next batch boundary.
    const res = await prisma.jobIngestRun.updateMany({
      where: { status: { in: [IngestRunStatus.RUNNING, IngestRunStatus.QUEUED] }, dryRun: false },
      data: { cancelRequested: true },
    });
    logger.info(`Engine stopped by ${actorId}: ${res.count} run(s) asked to cancel`);
  }
  if (next === 'RUNNING' && current.state !== 'RUNNING') {
    const missed = await applyMissedRunRules();
    logger.info(
      `Engine started by ${actorId}: ${missed.collapsed} operation(s) run now, ${missed.skipped} skipped to their next slot`
    );
  }
  await reportEngineState(settings);
  return settings;
}

/** A source that may run scheduled operations right now. */
export const RUNNABLE_SOURCE_STATUSES: JobSourceStatus[] = [JobSourceStatus.ACTIVE];
