import logger from '../config/logger';

/**
 * What the platform does by itself, in the audit trail (6 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Background jobs, provider webhooks and event consumers run thousands of
 * times a day; one entry per run would bury the people's actions. Instead:
 * - every run is counted (in memory, flushed to Redis every 30 seconds, so
 *   all pods add up), and once an hour one entry per kind sums up the hour
 *   before: `SYSTEM_JOBS_SUMMARY`, `WEBHOOKS_SUMMARY`, `CONSUMERS_SUMMARY`,
 *   with the runs and failures of each job, webhook or event;
 * - a job's first failure in an hour gets an entry of its own
 *   (`SYSTEM_JOB_FAILED`, with the error), so a failing job is seen without
 *   one entry per retry;
 * - what a job, webhook or consumer changes is written by the code that
 *   changes it, as the system (audit/context.ts `runAs`).
 * An hour with no summary while the platform ran is a gap: the integrity
 * check reports it (audit/integrity.ts).
 */

export type SystemKind = 'job' | 'webhook' | 'consumer';

const SUMMARY_ACTION: Record<SystemKind, string> = {
  job: 'SYSTEM_JOBS_SUMMARY',
  webhook: 'WEBHOOKS_SUMMARY',
  consumer: 'CONSUMERS_SUMMARY',
};

const KEY_PREFIX = 'audit:system:';
const FLUSH_MS = 30_000;
/** Kept until summed up; a pod down for longer than this loses its counts */
const KEEP_SECONDS = 3 * 24 * 3600;

const pending = new Map<string, number>();
let timer: NodeJS.Timeout | null = null;

/** The hour a time falls in, in UTC: `2026-11-06T10`. */
export function hourKey(at: Date = new Date()): string {
  return at.toISOString().slice(0, 13);
}

/** The whole-number counts a result reports, top level only (at most 20). */
function numbersIn(result: unknown): Array<[string, number]> {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return [];
  return Object.entries(result as Record<string, unknown>)
    .filter(
      (entry): entry is [string, number] =>
        typeof entry[1] === 'number' && Number.isInteger(entry[1]) && entry[1] > 0
    )
    .slice(0, 20)
    .map(([key, n]) => [key.replace(/[|\s]+/g, '-').slice(0, 40), n]);
}

/** Names as counted: no separators, and short. */
const clean = (name: string) => name.replace(/[|\s]+/g, '-').slice(0, 120) || 'unknown';

/** Count one run of a job, webhook or consumer, and whether it failed. */
export function countSystemRun(
  kind: SystemKind,
  name: string,
  ok: boolean,
  /** What the run reports it did (a job's result: { expired: 5 }), added up for the hour */
  result?: unknown
): void {
  const base = `${hourKey()}|${kind}|${clean(name)}`;
  const field = `${base}|${ok ? 'ok' : 'failed'}`;
  pending.set(field, (pending.get(field) ?? 0) + 1);
  for (const [key, n] of numbersIn(result)) {
    const total = `${base}|n:${key}`;
    pending.set(total, (pending.get(total) ?? 0) + n);
  }
  if (!timer) {
    timer = setInterval(() => void flushSystemRuns(), FLUSH_MS);
    timer.unref();
  }
}

/** Add the counts so far to Redis (every 30 seconds, and on shutdown). */
export async function flushSystemRuns(): Promise<void> {
  if (pending.size === 0) return;
  const batch = [...pending.entries()];
  pending.clear();
  try {
    const { redis } = await import('../config/redis');
    const pipeline = redis.pipeline();
    const hours = new Set<string>();
    for (const [field, count] of batch) {
      const [hour, kind, name, outcome] = field.split('|');
      hours.add(hour);
      pipeline.hincrby(`${KEY_PREFIX}${hour}`, `${kind}|${name}|${outcome}`, count);
    }
    for (const hour of hours) pipeline.expire(`${KEY_PREFIX}${hour}`, KEEP_SECONDS);
    await pipeline.exec();
  } catch (err) {
    // Counted again next time rather than lost
    for (const [field, count] of batch) pending.set(field, (pending.get(field) ?? 0) + count);
    logger.debug('System activity counts not flushed yet', {
      err: err instanceof Error ? err.message : err,
    });
  }
}

/**
 * A job's first failure this hour gets an entry of its own (the rest are in
 * the hour's summary). Never throws.
 */
export async function noteJobFailure(name: string, error: unknown): Promise<void> {
  try {
    const { redis } = await import('../config/redis');
    const first = await redis.set(
      `audit:system:failed:${hourKey()}:${clean(name)}`,
      '1',
      'EX',
      7200,
      'NX'
    );
    if (first !== 'OK') return;
    const { AuditService } = await import('../services/audit.service');
    const message = error instanceof Error ? error.message : String(error);
    await AuditService.log({
      action: 'SYSTEM_JOB_FAILED',
      entity: 'SystemJob',
      entityId: clean(name),
      performedBy: null,
      outcome: 'FAILED',
      reason: message.slice(0, 300),
      details: { job: name, firstThisHour: true },
    });
  } catch {
    // Counted in the summary all the same
  }
}

type Tally = Record<string, { runs: number; failed: number; totals?: Record<string, number> }>;

/**
 * Sum up each finished hour into one entry per kind (every hour, a few
 * minutes past). An hour's counts are renamed away first, so two runs never
 * take the same hour; a run that died after taking one leaves it renamed,
 * and the next run sums it up, skipping an entry already written.
 */
export async function writeSystemSummaries(): Promise<{ hours: number; entries: number }> {
  await flushSystemRuns();
  const { redis } = await import('../config/redis');
  const { AuditService } = await import('../services/audit.service');
  const prisma = (await import('../config/prisma')).default;
  const current = hourKey();
  let hours = 0;
  let entries = 0;

  const scanAll = async (pattern: string) => {
    const found: string[] = [];
    let cursor = '0';
    do {
      const [next, keys] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', 200);
      cursor = next;
      found.push(...keys);
    } while (cursor !== '0');
    return found;
  };
  const HOUR = '????-??-??T??';
  const open = await scanAll(`${KEY_PREFIX}${HOUR}`);
  const claimedBefore = await scanAll(`${KEY_PREFIX}${HOUR}:summing`);

  const claimed: string[] = [...claimedBefore];
  for (const key of open.sort()) {
    if (key.slice(KEY_PREFIX.length) >= current) continue;
    try {
      await redis.rename(key, `${key}:summing`);
      claimed.push(`${key}:summing`);
    } catch {
      // Taken by another run
    }
  }

  for (const key of [...new Set(claimed)].sort()) {
    const hour = key.slice(KEY_PREFIX.length, KEY_PREFIX.length + 13);
    const counts = await redis.hgetall(key);
    const byKind: Record<SystemKind, Tally> = { job: {}, webhook: {}, consumer: {} };
    for (const [field, value] of Object.entries(counts)) {
      const [kind, name, outcome] = field.split('|') as [SystemKind, string, string];
      if (!byKind[kind]) continue;
      const row = (byKind[kind][name] ??= { runs: 0, failed: 0 });
      const n = Number(value) || 0;
      if (outcome.startsWith('n:')) {
        // What the runs reported doing, added up
        row.totals ??= {};
        row.totals[outcome.slice(2)] = (row.totals[outcome.slice(2)] ?? 0) + n;
        continue;
      }
      row.runs += n;
      if (outcome === 'failed') row.failed += n;
    }
    for (const kind of Object.keys(byKind) as SystemKind[]) {
      const tally = byKind[kind];
      const names = Object.keys(tally);
      if (names.length === 0) continue;
      const action = SUMMARY_ACTION[kind];
      const done = await prisma.auditLog.findFirst({
        where: { action, entityId: hour },
        select: { id: true },
      });
      if (done) continue;
      const runs = names.reduce((sum, n) => sum + tally[n].runs, 0);
      const failed = names.reduce((sum, n) => sum + tally[n].failed, 0);
      await AuditService.log({
        action,
        entity: 'System',
        // The hour it sums up (UTC): written a few minutes after it ends
        entityId: hour,
        performedBy: null,
        actorType: kind === 'webhook' ? 'WEBHOOK' : 'SYSTEM',
        source: `${kind}:summary`,
        outcome: failed > 0 ? 'FAILED' : 'SUCCESS',
        reason: failed > 0 ? `${failed} of ${runs} runs failed` : undefined,
        details: {
          hour: `${hour}:00:00.000Z`,
          runs,
          failed,
          [kind === 'job' ? 'jobs' : kind === 'webhook' ? 'webhooks' : 'events']: tally,
        },
      });
      entries++;
    }
    await redis.del(key);
    hours++;
  }
  return { hours, entries };
}
