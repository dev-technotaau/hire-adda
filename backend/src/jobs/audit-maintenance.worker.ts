import type { Job } from 'bullmq';
import logger from '../config/logger';

/** The audit trail's upkeep jobs (see audit-maintenance.queue.ts). Modules load lazily. */

export async function handleAuditAlerts() {
  const { evaluateAlertRules } = await import('../audit/alerts');
  return evaluateAlertRules();
}

export async function handleAuditStream() {
  const { streamEntries } = await import('../audit/stream');
  return streamEntries();
}

export async function handleAuditChain() {
  const { extendChain } = await import('../audit/chain');
  return extendChain();
}

export async function handleAuditMirror() {
  const { mirrorModuleHistories } = await import('../audit/mirror');
  return mirrorModuleHistories();
}

export async function handleAuditSystemSummary() {
  const { writeSystemSummaries } = await import('../audit/system-activity');
  return writeSystemSummaries();
}

export async function handleAuditAnchor() {
  const { anchorChain } = await import('../audit/chain');
  return anchorChain();
}

/** Volume past which the table should be split by month (infra/db/audit-partition.sql). */
const PARTITION_ROWS = 5_000_000;
const PARTITION_BYTES = 5 * 1024 ** 3;

async function volumeCheck() {
  const prisma = (await import('../config/prisma')).default;
  const [row] = await prisma.$queryRaw<Array<{ bytes: bigint; rows: bigint }>>`
    SELECT pg_total_relation_size('"AuditLog"') AS bytes,
           (SELECT reltuples::bigint FROM pg_class WHERE relname = 'AuditLog') AS rows`;
  const bytes = Number(row?.bytes ?? 0n);
  const rows = Number(row?.rows ?? 0n);
  if (bytes < PARTITION_BYTES && rows < PARTITION_ROWS) return { bytes, rows, partition: false };
  const { raiseAlert } = await import('../audit/alerts');
  await raiseAlert({
    rule: 'integrity',
    title: 'Audit table ready to be split by month',
    summary: `The audit table holds about ${rows.toLocaleString('en-IN')} entries (${(bytes / 1024 ** 3).toFixed(1)} GB): time to move it to monthly partitions (infra/AUDIT-RUNBOOK.md).`,
    severity: 'NOTICE',
    facts: [
      { label: 'Entries', value: rows.toLocaleString('en-IN') },
      { label: 'Size', value: `${(bytes / 1024 ** 3).toFixed(1)} GB` },
    ],
    key: `partition:${new Date().toISOString().slice(0, 7)}`,
    windowSeconds: 31 * 86_400,
    linkQuery: 'tab=integrity',
  });
  return { bytes, rows, partition: true };
}

/** Archive, prune, expire and pseudonymise: each step on its own, so one failing doesn't stop the rest. */
export async function handleAuditRetention(job: Job) {
  logger.info(`Audit retention, job ${job.id}`);
  const [archive, retention, exportsMod] = await Promise.all([
    import('../audit/archive'),
    import('../audit/retention'),
    import('../audit/export'),
  ]);
  const steps: Array<[string, () => Promise<unknown>]> = [
    ['archived', () => archive.archiveClosedMonths()],
    ['pruned', () => archive.pruneArchivedEntries()],
    ['expired', () => archive.expireArchives()],
    ['pseudonymised', () => retention.pseudonymiseDeletedAccounts()],
    ['exports', () => exportsMod.expireExports()],
    ['volume', () => volumeCheck()],
  ];
  const result: Record<string, unknown> = {};
  for (const [name, step] of steps) {
    try {
      result[name] = await step();
    } catch (err) {
      result[name] = { error: err instanceof Error ? err.message : String(err) };
      logger.error(`Audit retention step "${name}" failed`, {
        err: err instanceof Error ? err.message : err,
      });
    }
  }
  return result;
}

export async function handleAuditWeeklySummary() {
  const { sendWeeklySummary } = await import('../audit/alerts');
  return sendWeeklySummary();
}

export async function handleAuditExportRun(job: Job) {
  const exportId = (job.data as { exportId?: string })?.exportId;
  if (!exportId) return null;
  const { runExport } = await import('../audit/export');
  return runExport(exportId);
}

export async function handleAuditIntegrityRun() {
  const { runIntegrityCheck } = await import('../audit/integrity');
  return runIntegrityCheck('manual');
}
