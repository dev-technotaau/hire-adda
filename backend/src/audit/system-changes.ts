import type { Prisma } from '@prisma/client';
import logger from '../config/logger';
import prisma from '../config/prisma';
import { sealAuditEntry } from '../services/audit-seal';
import type { AuditChanges } from './diff';
import { auditEntriesWrittenTotal, auditWriteFailuresTotal, noteFailedWrite } from './metrics';
import { auditAction } from './registry';

/**
 * What the platform changed by itself, record by record (7 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A scheduled job that changes people's records (a plan's access expired,
 * an unpaid order closed, a ticket closed after its wait, a job published at
 * its time, a campaign launched on schedule) writes one entry per record it
 * changed: as the system, from the job it runs in (audit/context.ts: actor
 * SYSTEM, source `job:<name>`), with the change and whose record it was
 * (`subjectId`), so the record's history and the person's page show it next
 * to what people did. Each run is counted as well, in the hourly summary
 * (audit/system-activity.ts).
 *
 * Left to the summary's counts: housekeeping that changes no one's record
 * (sessions ended, tokens and old searches cleared, retention prunes,
 * counters flushed) and reminders sent.
 */

/** One record a job changed. */
export interface SystemChange {
  entityId: string;
  /** Whose record it is, when it isn't the record itself */
  subjectId?: string | null;
  changes?: AuditChanges | null;
  details?: Record<string, unknown>;
  outcome?: 'SUCCESS' | 'FAILED';
  /** Why, when it differs between records */
  reason?: string | null;
}

const CHUNK = 200;

/** The usual change: one field from one value to another. */
export const changed = (field: string, before: unknown, after: unknown): AuditChanges => ({
  [field]: { before: before ?? null, after: after ?? null },
});

/**
 * Write one sealed entry per record a job changed. Never throws: a failed
 * write is counted (the AuditWriteFailures alert) and logged, as for every
 * other entry (services/audit.service.ts).
 */
export async function recordSystemChanges(
  action: string,
  entity: string,
  records: SystemChange[],
  reason?: string
): Promise<void> {
  if (records.length === 0) return;
  const { category } = auditAction(action);
  for (let i = 0; i < records.length; i += CHUNK) {
    const chunk = records.slice(i, i + CHUNK);
    try {
      const entries: Prisma.AuditLogUncheckedCreateInput[] = chunk.map((r) => ({
        action,
        entity,
        entityId: r.entityId,
        performedBy: null,
        outcome: r.outcome ?? 'SUCCESS',
        reason: (r.reason ?? reason)?.slice(0, 500) ?? null,
        details: (r.details ?? {}) as Prisma.InputJsonValue,
        ...(r.changes ? { changes: r.changes as unknown as Prisma.InputJsonValue } : {}),
        ...(r.subjectId ? { subjectId: r.subjectId } : {}),
      }));
      await prisma.auditLog.createMany({ data: entries.map(sealAuditEntry) });
      auditEntriesWrittenTotal.inc({ category }, chunk.length);
    } catch (err) {
      auditWriteFailuresTotal.inc({ action }, chunk.length);
      void noteFailedWrite(action);
      logger.error(`Audit ${action}: ${chunk.length} entries not written`, {
        err: err instanceof Error ? err.message : err,
      });
    }
  }
}
