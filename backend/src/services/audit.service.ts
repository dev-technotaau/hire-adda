import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import logger from '../config/logger';
import prisma from '../config/prisma';
import { checkSeal, sealAuditEntry } from './audit-seal';
import type { ActorType } from '../audit/context';
import { diffChanges, type AuditChanges } from '../audit/diff';
import { auditAction } from '../audit/registry';
import {
  auditEntriesWrittenTotal,
  auditWriteFailuresTotal,
  noteFailedWrite,
} from '../audit/metrics';

/**
 * One audit entry, in the standard shape (6 Nov 2026). Only `action`,
 * `entity` and `performedBy` are needed: who and where (actor type, role,
 * session, request id, IP, user agent, location, source) come from the
 * request, job or webhook it is written in (audit/context.ts), and the
 * category, severity and retention from the registry (audit/registry.ts).
 */
export interface AuditLogData {
  action: string;
  entity: string;
  entityId?: string | null;
  /** The user who acted; null for the system (e.g. a change made on deploy) */
  performedBy: string | null;
  details?: Record<string, unknown>;
  ipAddress?: string;
  userAgent?: string;
  /** SUCCESS unless said: FAILED for a refused attempt, INCOMPLETE when cut short */
  outcome?: 'SUCCESS' | 'FAILED' | 'INCOMPLETE';
  /** Why: a reason given, or a refusal's code */
  reason?: string | null;
  /** The record before and after: the changed fields are kept (audit/diff.ts) */
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  /** Limits before/after to these fields */
  fields?: string[];
  /** Changes worked out already, instead of before/after */
  changes?: AuditChanges | null;
  /** Instead of the context's */
  actorType?: ActorType;
  actorRole?: string | null;
  source?: string;
  /** When it happened, if not now (a module's history, mirrored) */
  createdAt?: Date;
  /** The person, when it isn't performedBy (a deleted account's id) */
  actorId?: string | null;
  /**
   * Whose data the entry holds, when it isn't the actor's or the record's own
   * id (a record's owner, audit/capture.ts): pseudonymised with their account.
   */
  subjectId?: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Generate a SHA-256 checksum for audit log integrity verification.
 */
function generateChecksum(
  action: string,
  entity: string,
  entityId: string | undefined,
  performedBy: string,
  details: unknown,
  createdAt: string
): string {
  const payload = `${action}|${entity}|${entityId || ''}|${performedBy}|${JSON.stringify(details)}|${createdAt}`;
  return crypto.createHash('sha256').update(payload).digest('hex');
}

async function writeEntry(data: AuditLogData): Promise<void> {
  const now = data.createdAt ?? new Date();
  const changes = data.changes ?? diffChanges(data.before, data.after, data.fields);
  const checksum = generateChecksum(
    data.action,
    data.entity,
    data.entityId ?? undefined,
    // Same as verifyIntegrity reads a system entry back
    data.performedBy ?? '',
    data.details || {},
    now.toISOString()
  );

  // Sealed (services/audit-seal.ts) as well: the old checksum is kept, but it
  // can't be checked once Postgres has reordered the details.
  await prisma.auditLog.create({
    data: sealAuditEntry({
      action: data.action,
      entity: data.entity,
      entityId: data.entityId,
      performedBy: data.performedBy,
      details: (data.details ?? {}) as object,
      ipAddress: data.ipAddress,
      userAgent: data.userAgent,
      checksum,
      createdAt: now,
      outcome: data.outcome,
      reason: data.reason ?? undefined,
      changes: (changes ?? undefined) as Prisma.InputJsonValue | undefined,
      actorType: data.actorType,
      actorRole: data.actorRole,
      source: data.source,
      ...(data.actorId !== undefined ? { actorId: data.actorId } : {}),
      ...(data.subjectId ? { subjectId: data.subjectId } : {}),
    }),
  });
}

/** `performedBy` is the entry's only foreign key (to User) */
const isUnknownActor = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003';

export class AuditService {
  /**
   * Write an audit entry. Failures are logged and swallowed, unless
   * `throwOnError` is set: then the caller can refuse to act when the entry
   * could not be written (e.g. revealing a contact number only once logged).
   *
   * `performedBy` links to a user: null is the system. A label there
   * ('system', 'fraud-engine') or a deleted user's id failed the insert and
   * the entry was lost; it is now kept with no user and the value under
   * `details.actor`.
   */
  static async log(data: AuditLogData, opts: { throwOnError?: boolean } = {}) {
    try {
      try {
        await writeEntry(data);
      } catch (error) {
        if (!data.performedBy || !isUnknownActor(error)) throw error;
        logger.warn(
          `Audit ${data.action}: performedBy "${data.performedBy}" is not a user — kept without one`
        );
        await writeEntry({
          ...data,
          performedBy: null,
          // A deleted account's id is still who it was; a label is not an id
          actorId: UUID.test(data.performedBy) ? data.performedBy : null,
          details: { ...(data.details ?? {}), actor: data.performedBy },
        });
      }
      auditEntriesWrittenTotal.inc({ category: auditAction(data.action).category });
    } catch (error) {
      auditWriteFailuresTotal.inc({ action: data.action });
      void noteFailedWrite(data.action);
      logger.error('Failed to create audit log:', error as Error);
      if (opts.throwOnError) throw error;
    }
  }

  /**
   * Verify the integrity of an audit log entry by recalculating its checksum.
   */
  static async verifyIntegrity(auditLogId: string): Promise<boolean> {
    const log = await prisma.auditLog.findUnique({ where: { id: auditLogId } });
    if (!log) return false;
    // The seal (6 Nov 2026), checked with the key: the old checksum could not
    // be, once Postgres had reordered the details' keys.
    const { status } = checkSeal(log);
    return status === 'VERIFIED' || status === 'UNCHANGED_SINCE_SEALED';
  }

  /**
   * Archive audit logs older than a given date (for compliance retention).
   */
  static async archiveLogs(olderThan: Date): Promise<number> {
    const result = await prisma.auditLog.updateMany({
      where: { createdAt: { lt: olderThan }, isArchived: false },
      data: { isArchived: true },
    });
    logger.info(`Archived ${result.count} audit logs older than ${olderThan.toISOString()}`);
    return result.count;
  }
}
