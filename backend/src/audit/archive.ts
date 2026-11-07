import crypto from 'crypto';
import { once } from 'events';
import { PassThrough } from 'stream';
import zlib from 'zlib';
import type { Prisma } from '@prisma/client';
import logger from '../config/logger';
import prisma from '../config/prisma';
import { keyedDigest } from '../services/audit-seal';
import { asArchiver } from './db-lock';
import { auditAction, type RetentionClass } from './registry';
import { getAuditSettings } from './settings';

/**
 * Monthly archives of the audit trail (6 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Each closed month (UTC), from the 4th of the next, is written to the
 * private audit bucket, one file per retention class:
 *   archives/<YYYY-MM>/<LONG|STANDARD|SHORT>.jsonl.gz   every column as stored
 *   archives/<YYYY-MM>/<class>.manifest.json            count, times, SHA-256, signature
 * The manifest is signed with the seal key, so an archive handed over later
 * can be shown untouched. Entries written into a month already archived
 * (rare: a module history copied late) go to a supplement (`YYYY-MM.2`).
 *
 * The database keeps entries `hotMonths` (13 by default, audit settings),
 * searchable; after that an entry lives only in its archive, and the archive
 * until its class's retention ends (8 years for security, admin and finance,
 * 3 for user actions, 1 for data access). Deleting an entry leaves its chain
 * tombstone (audit/chain.ts). An active legal hold keeps both.
 *
 * An archive can be restored for searching: its entries come back, marked
 * `restoredFrom`, for 30 days.
 */

const CLASSES: RetentionClass[] = ['LONG', 'STANDARD', 'SHORT'];
const GRACE_DAYS = 3;
const RESTORE_DAYS = 30;
const PAGE = 2_000;

const monthOf = (d: Date) => d.toISOString().slice(0, 7);
const monthStart = (month: string) => new Date(`${month.slice(0, 7)}-01T00:00:00.000Z`);
function monthAfter(month: string): Date {
  const d = monthStart(month);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
}
function addMonths(d: Date, n: number): Date {
  return new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, d.getUTCDate(), d.getUTCHours())
  );
}

/** The class an entry is kept by: as written, else its action's. */
const classOf = (row: { retention: string | null; action: string }): RetentionClass =>
  (row.retention as RetentionClass | null) ?? auditAction(row.action).retention;

/** Every column of an entry, as an archive keeps it. */
const ARCHIVE_SELECT = {
  id: true,
  action: true,
  entity: true,
  entityId: true,
  performedBy: true,
  details: true,
  ipAddress: true,
  userAgent: true,
  checksum: true,
  actorId: true,
  seal: true,
  sealedAt: true,
  isArchived: true,
  createdAt: true,
  category: true,
  severity: true,
  outcome: true,
  actorType: true,
  actorRole: true,
  reason: true,
  changes: true,
  requestId: true,
  sessionId: true,
  source: true,
  country: true,
  city: true,
  retention: true,
  integrity: true,
  integrityCheckedAt: true,
  chainSeq: true,
  chainHash: true,
  pseudonymisedAt: true,
  originalSeal: true,
  subjectId: true,
} satisfies Prisma.AuditLogSelect;

interface Writer {
  gzip: zlib.Gzip;
  sink: PassThrough;
  hash: crypto.Hash;
  upload: Promise<unknown>;
  rows: number;
  bytes: number;
  firstAt: Date | null;
  lastAt: Date | null;
  key: string;
}

async function openWriter(key: string): Promise<Writer> {
  const [{ Upload }, { r2Client }, { env }] = await Promise.all([
    import('@aws-sdk/lib-storage'),
    import('../config/r2'),
    import('../config/env'),
  ]);
  if (!r2Client) throw new Error('R2 is not configured');
  const gzip = zlib.createGzip({ level: 9 });
  const sink = new PassThrough();
  const hash = crypto.createHash('sha256');
  const writer: Writer = {
    gzip,
    sink,
    hash,
    upload: Promise.resolve(),
    rows: 0,
    bytes: 0,
    firstAt: null,
    lastAt: null,
    key,
  };
  // The SHA-256 is of the file as stored (compressed)
  gzip.on('data', (chunk: Buffer) => {
    hash.update(chunk);
    writer.bytes += chunk.length;
  });
  gzip.pipe(sink);
  writer.upload = new Upload({
    client: r2Client,
    params: {
      Bucket: env.R2_AUDIT_ARCHIVE_BUCKET,
      Key: key,
      Body: sink,
      ContentType: 'application/gzip',
    },
    queueSize: 2,
    partSize: 8 * 1024 * 1024,
  }).done();
  return writer;
}

async function writeLine(w: Writer, line: string) {
  if (!w.gzip.write(line)) await once(w.gzip, 'drain');
}

async function closeWriter(w: Writer) {
  w.gzip.end();
  await w.upload;
}

/** The months with entries not archived yet, oldest first (closed, after the grace days). */
async function monthsToArchive(): Promise<string[]> {
  const cutoff = new Date(Date.now() - GRACE_DAYS * 86_400_000);
  const lastClosed = monthOf(new Date(Date.UTC(cutoff.getUTCFullYear(), cutoff.getUTCMonth(), 0)));
  const rows = await prisma.$queryRaw<Array<{ month: string }>>`
    SELECT DISTINCT to_char("createdAt", 'YYYY-MM') AS month FROM "AuditLog"
    WHERE "restoredFrom" IS NULL AND "createdAt" < ${monthAfter(lastClosed)}
    ORDER BY 1`;
  return rows.map((r) => r.month);
}

/**
 * Archive every closed month not archived yet, or written into since (daily).
 * A month with entries not yet sealed waits for them: an archive holds seals.
 */
export async function archiveClosedMonths(): Promise<{ archived: string[]; waiting: string[] }> {
  const { storageConfigured } = await import('./storage');
  if (!(await storageConfigured())) return { archived: [], waiting: ['R2 is not configured'] };
  const settings = await getAuditSettings();
  const archived: string[] = [];
  const waiting: string[] = [];

  for (const month of await monthsToArchive()) {
    const start = monthStart(month);
    const end = monthAfter(month);
    const unsealed = await prisma.auditLog.count({
      where: { createdAt: { gte: start, lt: end }, seal: null, restoredFrom: null },
    });
    if (unsealed > 0) {
      waiting.push(`${month}: ${unsealed} entries not sealed yet`);
      continue;
    }
    // Already archived: only what was sealed since the latest part
    const parts = await prisma.auditArchive.findMany({
      where: { month: { startsWith: month } },
      orderBy: { createdAt: 'desc' },
    });
    const since = parts[0]?.createdAt ?? null;
    const partNo = parts.length === 0 ? '' : `.${Math.floor(parts.length / CLASSES.length) + 1}`;
    const where: Prisma.AuditLogWhereInput = {
      createdAt: { gte: start, lt: end },
      restoredFrom: null,
      ...(since ? { sealedAt: { gt: since } } : {}),
    };
    if (since && (await prisma.auditLog.count({ where })) === 0) continue;

    const label = `${month}${partNo}`;
    const writers = new Map<RetentionClass, Writer>();
    const startedAt = new Date();
    try {
      let cursor: { createdAt: Date; id: string } | null = null;
      for (;;) {
        const page: Array<Prisma.AuditLogGetPayload<{ select: typeof ARCHIVE_SELECT }>> =
          await prisma.auditLog.findMany({
            where: cursor
              ? {
                  AND: [
                    where,
                    {
                      OR: [
                        { createdAt: { gt: cursor.createdAt } },
                        { createdAt: cursor.createdAt, id: { gt: cursor.id } },
                      ],
                    },
                  ],
                }
              : where,
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take: PAGE,
            select: ARCHIVE_SELECT,
          });
        if (page.length === 0) break;
        for (const row of page) {
          const cls = classOf(row);
          let w = writers.get(cls);
          if (!w) {
            w = await openWriter(`archives/${label}/${cls}.jsonl.gz`);
            writers.set(cls, w);
          }
          await writeLine(w, `${JSON.stringify(row)}\n`);
          w.rows++;
          w.firstAt ??= row.createdAt;
          w.lastAt = row.createdAt;
        }
        const tail = page[page.length - 1];
        cursor = { createdAt: tail.createdAt, id: tail.id };
        if (page.length < PAGE) break;
      }
      for (const w of writers.values()) await closeWriter(w);
    } catch (err) {
      for (const w of writers.values()) w.gzip.destroy();
      logger.error('Audit archive failed', {
        month: label,
        err: err instanceof Error ? err.message : err,
      });
      waiting.push(`${label}: ${err instanceof Error ? err.message : String(err)}`);
      continue;
    }

    const { putObject } = await import('./storage');
    for (const [cls, w] of writers) {
      const sha256 = w.hash.digest('hex');
      const manifest = {
        month: label,
        retention: cls,
        file: w.key,
        rows: w.rows,
        bytes: w.bytes,
        firstAt: w.firstAt?.toISOString(),
        lastAt: w.lastAt?.toISOString(),
        sha256,
        archivedAt: startedAt.toISOString(),
      };
      const signature =
        keyedDigest(`audit-archive|${JSON.stringify(manifest)}`) ?? `sha256:${sha256}`;
      await putObject(
        `archives/${label}/${cls}.manifest.json`,
        JSON.stringify({ ...manifest, signature }, null, 2),
        'application/json'
      );
      const archive = await prisma.auditArchive.create({
        data: {
          month: label,
          retention: cls,
          fileKey: w.key,
          rowCount: w.rows,
          firstAt: w.firstAt ?? start,
          lastAt: w.lastAt ?? start,
          sha256: `${sha256}:${w.bytes}`,
          signature,
          // The month's retention runs from its end
          expiresAt: addMonths(end, settings.retentionMonths[cls]),
          createdAt: startedAt,
        },
      });
      const { AuditService } = await import('../services/audit.service');
      await AuditService.log({
        action: 'AUDIT_ARCHIVE_CREATED',
        entity: 'AuditArchive',
        entityId: archive.id,
        performedBy: null,
        details: { month: label, retention: cls, rows: w.rows, bytes: w.bytes, sha256 },
      });
      archived.push(`${label}/${cls}`);
    }
  }
  return { archived, waiting };
}

/** Conditions matching what an active legal hold keeps. */
async function heldWhere(): Promise<Prisma.AuditLogWhereInput[]> {
  const holds = await prisma.auditLegalHold.findMany({ where: { releasedAt: null } });
  return holds.map((h) => ({
    AND: [
      h.entity ? { entity: h.entity } : {},
      h.entityId ? { entityId: h.entityId } : {},
      h.actorId ? { OR: [{ actorId: h.actorId }, { performedBy: h.actorId }] } : {},
      h.from || h.to
        ? { createdAt: { ...(h.from ? { gte: h.from } : {}), ...(h.to ? { lte: h.to } : {}) } }
        : {},
    ],
  }));
}

/** Whether an active hold reaches into this month. */
async function monthHeld(month: string): Promise<boolean> {
  const start = monthStart(month);
  const end = monthAfter(month);
  const held = await prisma.auditLegalHold.count({
    where: {
      releasedAt: null,
      AND: [
        { OR: [{ from: null }, { from: { lt: end } }] },
        { OR: [{ to: null }, { to: { gte: start } }] },
      ],
    },
  });
  return held > 0;
}

/**
 * Take out of the database what an archive holds once it is older than the
 * months kept there, or its retention has ended (daily). Each deleted entry
 * leaves its chain tombstone. Never an entry a legal hold keeps, nor one the
 * archive doesn't hold (sealed after it was made).
 */
export async function pruneArchivedEntries(): Promise<{
  deleted: number;
  restoredRemoved: number;
}> {
  const settings = await getAuditSettings();
  const { objectExists } = await import('./storage');
  const held = await heldWhere();
  let deleted = 0;

  const archives = await prisma.auditArchive.findMany({
    where: { deletedAt: null },
    orderBy: { month: 'asc' },
  });
  for (const archive of archives) {
    const cls = archive.retention as RetentionClass;
    const keepMonths = Math.min(settings.hotMonths, settings.retentionMonths[cls]);
    const cutoff = addMonths(new Date(), -keepMonths);
    const end = monthAfter(archive.month);
    if (end > cutoff) continue;
    if (!(await objectExists(archive.fileKey))) {
      logger.error('Audit archive file missing: its entries are kept', {
        archive: archive.id,
        key: archive.fileKey,
      });
      continue;
    }
    const where: Prisma.AuditLogWhereInput = {
      AND: [
        { createdAt: { gte: monthStart(archive.month), lt: end } },
        { sealedAt: { lte: archive.createdAt } },
        { restoredFrom: null },
        { OR: [{ retention: cls }, { retention: null }] },
        ...(held.length ? [{ NOT: { OR: held } }] : []),
      ],
    };
    let after = '';
    for (;;) {
      const batch = await prisma.auditLog.findMany({
        where: { AND: [where, { id: { gt: after } }] },
        orderBy: { id: 'asc' },
        select: { id: true, action: true, retention: true, chainSeq: true, chainHash: true },
        take: 1_000,
      });
      if (batch.length === 0) break;
      after = batch[batch.length - 1].id;
      // Entries without a class of their own belong to their action's
      const mine = batch.filter((r) => classOf(r) === cls);
      if (mine.length === 0) continue;
      await asArchiver(async (tx) => {
        const tombs = mine.filter((r) => r.chainSeq !== null && r.chainHash);
        if (tombs.length) {
          await tx.auditChainTombstone.createMany({
            data: tombs.map((r) => ({
              seq: r.chainSeq!,
              entryId: r.id,
              chainHash: r.chainHash!,
              archiveId: archive.id,
            })),
            skipDuplicates: true,
          });
        }
        const out = await tx.auditLog.deleteMany({ where: { id: { in: mine.map((r) => r.id) } } });
        deleted += out.count;
      });
      if (batch.length < 1_000) break;
    }
  }

  // Restored entries go again after their 30 days
  const stale = await prisma.auditArchive.findMany({
    where: { restoredAt: { lt: new Date(Date.now() - RESTORE_DAYS * 86_400_000) } },
    select: { id: true },
  });
  let restoredRemoved = 0;
  for (const archive of stale) {
    restoredRemoved += await asArchiver(
      async (tx) =>
        (
          await tx.auditLog.deleteMany({
            where: { restoredFrom: archive.id, ...(held.length ? { NOT: { OR: held } } : {}) },
          })
        ).count
    );
    await prisma.auditArchive.update({ where: { id: archive.id }, data: { restoredAt: null } });
  }
  return { deleted, restoredRemoved };
}

/** Delete archives whose retention has ended, unless a legal hold reaches them (daily). */
export async function expireArchives(): Promise<{ expired: string[]; held: string[] }> {
  const { deleteObject } = await import('./storage');
  const due = await prisma.auditArchive.findMany({
    where: { deletedAt: null, expiresAt: { lt: new Date() } },
  });
  const expired: string[] = [];
  const keptByHold: string[] = [];
  for (const archive of due) {
    if (await monthHeld(archive.month.slice(0, 7))) {
      keptByHold.push(`${archive.month}/${archive.retention}`);
      continue;
    }
    await deleteObject(archive.fileKey).catch(() => undefined);
    await deleteObject(archive.fileKey.replace(/\.jsonl\.gz$/, '.manifest.json')).catch(
      () => undefined
    );
    await prisma.auditArchive.update({
      where: { id: archive.id },
      data: { deletedAt: new Date() },
    });
    const { AuditService } = await import('../services/audit.service');
    await AuditService.log({
      action: 'AUDIT_ARCHIVE_EXPIRED',
      entity: 'AuditArchive',
      entityId: archive.id,
      performedBy: null,
      details: { month: archive.month, retention: archive.retention, rows: archive.rowCount },
    });
    expired.push(`${archive.month}/${archive.retention}`);
  }
  return { expired, held: keptByHold };
}

/** Put an archive's entries back for searching, for 30 days. */
export async function restoreArchive(
  id: string
): Promise<{ restored: number; alreadyThere: number }> {
  const archive = await prisma.auditArchive.findUnique({ where: { id } });
  if (!archive || archive.deletedAt) throw new Error('No such archive, or its retention has ended');
  const { getObject } = await import('./storage');
  const gz = await getObject(archive.fileKey);
  const [expectedHash] = archive.sha256.split(':');
  const actual = crypto.createHash('sha256').update(gz).digest('hex');
  if (expectedHash && actual !== expectedHash) {
    throw new Error(
      'The archive file no longer matches its manifest: it was changed in the bucket'
    );
  }
  // Line by line: a month's file is never all in memory at once, uncompressed
  const { Readable } = await import('stream');
  const readline = await import('readline');
  const reader = readline.createInterface({
    input: Readable.from([gz]).pipe(zlib.createGunzip()),
    crlfDelay: Infinity,
  });
  let restored = 0;
  let total = 0;
  let pending: string[] = [];
  const flush = async () => {
    if (pending.length === 0) return;
    const data = pending.map((line) => {
      const row = JSON.parse(line) as Record<string, unknown>;
      const date = (v: unknown) => (v ? new Date(v as string) : null);
      return {
        ...row,
        createdAt: new Date(row.createdAt as string),
        sealedAt: date(row.sealedAt),
        integrityCheckedAt: date(row.integrityCheckedAt),
        pseudonymisedAt: date(row.pseudonymisedAt),
        chainSeq:
          row.chainSeq === null || row.chainSeq === undefined
            ? null
            : BigInt(row.chainSeq as string),
        // The account may be gone: the person is in actorId
        performedBy: null,
        restoredFrom: archive.id,
      } as Prisma.AuditLogCreateManyInput;
    });
    pending = [];
    // Already sealed: each comes back exactly as archived, its seal and chain link
    // with it (services/__tests__/audit-writes-sealed.test.ts lists this exception)
    const asArchived = data;
    restored += (await prisma.auditLog.createMany({ data: asArchived, skipDuplicates: true }))
      .count;
  };
  for await (const line of reader) {
    if (!line) continue;
    pending.push(line);
    total++;
    if (pending.length >= 500) await flush();
  }
  await flush();
  await prisma.auditArchive.update({ where: { id }, data: { restoredAt: new Date() } });
  return { restored, alreadyThere: total - restored };
}

/** The archives, newest first, for the audit page. */
export async function listArchives() {
  return prisma.auditArchive.findMany({
    orderBy: [{ month: 'desc' }, { retention: 'asc' }],
    take: 500,
  });
}
