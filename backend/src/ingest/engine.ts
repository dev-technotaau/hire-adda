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
import { egressReady } from '../utils/egress-proxy';
import { REQUEST_LOG_FULL, requestLogFits } from './http/request-log';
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
 *                 STOPPED: nothing more is asked of any site, at once
 *                 (http/guard.ts): requests out are cut off, runs in progress
 *                 end as cancelled, and only dry runs and connection tests go.
 *   the proxy     requests leave by the crawler's own server or not at all
 *                 (utils/egress-proxy.ts): while it can't be used, nothing
 *                 starts. Stopping Squid there stops the crawler whatever the
 *                 switches here say.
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
  // What a partner pushed to us, or we hold already, needs no way out
  if (trigger === IngestTrigger.PUSH || trigger === IngestTrigger.EVENT) return { ok: true };
  return wayOut();
}

/** Whether the crawler can go out at all: by its proxy, with room to write down what it asks. */
export function wayOut(): { ok: true } | { ok: false; reason: string } {
  const proxy = egressReady();
  if (!proxy.ok) return proxy;
  return requestLogFits() ? { ok: true } : { ok: false, reason: REQUEST_LOG_FULL };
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
    // The client stops asking at once; each run's row is closed as it ends.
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
