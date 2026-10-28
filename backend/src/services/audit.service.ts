import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import logger from '../config/logger';
import prisma from '../config/prisma';

interface AuditLogData {
  action: string;
  entity: string;
  entityId?: string;
  /** The user who acted; null for the system (e.g. a change made on deploy) */
  performedBy: string | null;
  details?: Record<string, unknown>;
  ipAddress?: string;
  userAgent?: string;
}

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
  const now = new Date();
  const checksum = generateChecksum(
    data.action,
    data.entity,
    data.entityId,
    // Same as verifyIntegrity reads a system entry back
    data.performedBy ?? '',
    data.details || {},
    now.toISOString()
  );

  await prisma.auditLog.create({
    data: {
      action: data.action,
      entity: data.entity,
      entityId: data.entityId,
      performedBy: data.performedBy,
      details: (data.details ?? {}) as object,
      ipAddress: data.ipAddress,
      userAgent: data.userAgent,
      checksum,
      createdAt: now,
    },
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
          details: { ...(data.details ?? {}), actor: data.performedBy },
        });
      }
    } catch (error) {
      logger.error('Failed to create audit log:', error as Error);
      if (opts.throwOnError) throw error;
    }
  }

  /**
   * Verify the integrity of an audit log entry by recalculating its checksum.
   */
  static async verifyIntegrity(auditLogId: string): Promise<boolean> {
    const log = await prisma.auditLog.findUnique({ where: { id: auditLogId } });
    if (!log || !log.checksum) return false;

    const expected = generateChecksum(
      log.action,
      log.entity,
      log.entityId ?? undefined,
      log.performedBy ?? '',
      log.details ?? {},
      log.createdAt.toISOString()
    );

    return expected === log.checksum;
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
