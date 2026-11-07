import type { Prisma } from '@prisma/client';
import logger from '../config/logger';
import prisma from '../config/prisma';

/**
 * The database lock on the audit trail (6 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A trigger on "AuditLog" (migration 20261106210000_audit_log_lock) refuses
 * any change to an entry's facts and any deletion or truncation, whoever
 * asks, except:
 * - the upkeep columns: the last check's result, the chain link and the seal
 *   of an entry that had none (or had one made without the key);
 * - `performedBy` cleared when the account is deleted (its foreign key);
 * - the archiver: a session that says so with the `hireadda.audit_archiver`
 *   setting (`asArchiver` below), which is how the nightly job deletes
 *   entries archived past their time and pseudonymises a deleted account's
 *   data.
 *
 * It stops mistakes: a bug that updates or deletes audit rows, or a careless
 * statement typed into psql. The app keeps logging in as the database owner
 * (owner decision, 7 Nov 2026: one login, no separate roles), which could
 * still switch the trigger off; a deliberate change is caught instead by the
 * seals, the chain and its off-site anchors (services/audit-seal.ts,
 * audit/chain.ts).
 */

/** Whether the lock's triggers are in the database. */
export async function lockState(): Promise<{ trigger: boolean }> {
  try {
    const [row] = await prisma.$queryRaw<Array<{ trigger: boolean }>>`
      SELECT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'audit_log_guard_update') AS trigger`;
    return { trigger: Boolean(row?.trigger) };
  } catch (err) {
    logger.warn('Audit lock state not read', { err: err instanceof Error ? err.message : err });
    return { trigger: false };
  }
}

/**
 * Run `fn` as the archiver: one transaction whose session says so, the only
 * way past the lock to delete or pseudonymise entries.
 */
export async function asArchiver<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('hireadda.audit_archiver', 'on', true)`;
      return fn(tx);
    },
    { timeout: 120_000, maxWait: 10_000 }
  );
}
