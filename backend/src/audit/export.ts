import crypto from 'crypto';
import { once } from 'events';
import { PassThrough } from 'stream';
import type { Prisma } from '@prisma/client';
import logger from '../config/logger';
import prisma from '../config/prisma';
import { keyedDigest } from '../services/audit-seal';
import {
  ENTRY_SELECT,
  buildWhere,
  presentEntry,
  type AuditFilters,
  type AuditViewer,
} from './query';

/**
 * Audit trail exports (6 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The whole trail, or what a filter matches, as CSV or JSON:
 * - up to 2,000 entries are written while the person waits; more go to a
 *   background job (the page shows its progress) — at most 1,000,000;
 * - the file streams into the private audit bucket (audit/storage.ts), or,
 *   without the bucket, is kept in the database up to 20 MB;
 * - it carries its SHA-256 and a keyed digest over it, so a copy handed to
 *   an auditor can be shown to be the one exported;
 * - it holds what the person could see when they asked (the scope is
 *   recorded with it), and only they (or a super admin) can download it;
 * - files expire after 7 days; asking for one and downloading it are both
 *   audited (AUDIT_LOG_EXPORTED, AUDIT_LOG_EXPORT_DOWNLOADED).
 * CSV cells that a spreadsheet would run as a formula are prefixed with `'`.
 */

export const EXPORT_FORMATS = ['csv', 'json'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

const INLINE_MAX = 2_000;
const MAX_ROWS = 1_000_000;
const PAGE = 1_000;
const DB_MAX_BYTES = 20 * 1024 * 1024;
const KEEP_DAYS = 7;

interface StoredRequest {
  filters: AuditFilters;
  scope: { role: string; sensitive: boolean };
}

const CSV_COLUMNS = [
  'id',
  'createdAt',
  'createdAtIST',
  'action',
  'label',
  'category',
  'severity',
  'outcome',
  'reason',
  'actorName',
  'actorEmail',
  'actorId',
  'actorType',
  'actorRole',
  'entity',
  'entityId',
  'ipAddress',
  'country',
  'city',
  'userAgent',
  'source',
  'requestId',
  'sessionId',
  'integrity',
  'sealedAt',
  'seal',
  'chainSeq',
  'chainHash',
  'pseudonymisedAt',
  'details',
  'changes',
] as const;

const IST = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  dateStyle: 'medium',
  timeStyle: 'medium',
});

/** One CSV cell: quoted when it must be, and never a formula. */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text =
    value instanceof Date
      ? value.toISOString()
      : typeof value === 'object'
        ? JSON.stringify(value)
        : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

type Presented = ReturnType<typeof presentEntry>;

function csvRow(e: Presented): string {
  const name = e.user ? [e.user.firstName, e.user.lastName].filter(Boolean).join(' ') : '';
  const values: Record<(typeof CSV_COLUMNS)[number], unknown> = {
    id: e.id,
    createdAt: e.createdAt,
    createdAtIST: IST.format(e.createdAt),
    action: e.action,
    label: e.label,
    category: e.category,
    severity: e.severity,
    outcome: e.outcome,
    reason: e.reason,
    actorName: name,
    actorEmail: e.user?.email,
    actorId: e.actorId ?? e.performedBy,
    actorType: e.actorType,
    actorRole: e.actorRole ?? e.user?.role,
    entity: e.entity,
    entityId: e.entityId,
    ipAddress: e.ipAddress,
    country: e.country,
    city: e.city,
    userAgent: e.userAgent,
    source: e.source,
    requestId: e.requestId,
    sessionId: e.sessionId,
    integrity: e.integrity.status,
    sealedAt: e.sealedAt,
    seal: e.seal,
    chainSeq: e.chainSeq,
    chainHash: e.chainHash,
    pseudonymisedAt: e.pseudonymisedAt,
    details: e.details,
    changes: e.changes,
  };
  return CSV_COLUMNS.map((c) => csvCell(values[c])).join(',') + '\r\n';
}

/** Ask for an export: written now when small, by the background job otherwise. */
export async function requestExport(args: {
  viewer: AuditViewer;
  filters: AuditFilters;
  format: ExportFormat;
}) {
  const where = await buildWhere(args.filters, args.viewer);
  const count = await prisma.auditLog.count({ where });
  const stored: StoredRequest = {
    filters: args.filters,
    scope: { role: args.viewer.role, sensitive: args.viewer.sensitive },
  };
  const row = await prisma.auditExport.create({
    data: {
      requestedBy: args.viewer.id,
      filters: stored as unknown as Prisma.InputJsonValue,
      format: args.format,
      status: 'QUEUED',
      rowCount: Math.min(count, MAX_ROWS),
    },
  });
  const { AuditService } = await import('../services/audit.service');
  await AuditService.log({
    action: 'AUDIT_LOG_EXPORTED',
    entity: 'AuditExport',
    entityId: row.id,
    performedBy: args.viewer.id,
    details: {
      format: args.format,
      rows: count,
      capped: count > MAX_ROWS,
      filters: args.filters as Record<string, unknown>,
    },
  });
  if (count <= INLINE_MAX) {
    await runExport(row.id);
  } else {
    const { schedulerQueue } = await import('../jobs/scheduler.queue');
    await schedulerQueue.add(
      'audit-export-run',
      { exportId: row.id },
      {
        attempts: 2,
        backoff: { type: 'exponential', delay: 30_000 },
        removeOnComplete: true,
        removeOnFail: 50,
      }
    );
  }
  return prisma.auditExport.findUniqueOrThrow({ where: { id: row.id }, select: exportSelect });
}

export const exportSelect = {
  id: true,
  requestedBy: true,
  format: true,
  status: true,
  rowCount: true,
  sha256: true,
  error: true,
  createdAt: true,
  completedAt: true,
  expiresAt: true,
  fileKey: true,
} as const;

/** Write an export's file (inline, or from the background job). */
export async function runExport(id: string): Promise<{ rows: number; bytes: number } | null> {
  const job = await prisma.auditExport.findUnique({ where: { id } });
  if (!job || (job.status !== 'QUEUED' && job.status !== 'FAILED')) return null;
  await prisma.auditExport.update({ where: { id }, data: { status: 'RUNNING', error: null } });
  const stored = job.filters as unknown as StoredRequest;
  const viewer: AuditViewer = {
    id: job.requestedBy ?? 'system',
    role: stored.scope?.role ?? 'ADMIN',
    sensitive: Boolean(stored.scope?.sensitive),
  };
  const format = (job.format === 'json' ? 'json' : 'csv') as ExportFormat;
  const ext = format === 'json' ? 'json' : 'csv';
  const contentType = format === 'json' ? 'application/json' : 'text/csv; charset=utf-8';

  const { storageConfigured } = await import('./storage');
  const toBucket = await storageConfigured();
  const key = `exports/${id}.${ext}`;
  const stream = new PassThrough();
  const hash = crypto.createHash('sha256');
  const kept: Buffer[] = [];
  let bytes = 0;
  let upload: Promise<unknown> | null = null;
  if (toBucket) {
    const [{ Upload }, { r2Client }, { env }] = await Promise.all([
      import('@aws-sdk/lib-storage'),
      import('../config/r2'),
      import('../config/env'),
    ]);
    upload = new Upload({
      client: r2Client!,
      params: {
        Bucket: env.R2_AUDIT_ARCHIVE_BUCKET,
        Key: key,
        Body: stream,
        ContentType: contentType,
      },
      queueSize: 2,
      partSize: 8 * 1024 * 1024,
    }).done();
  } else {
    stream.on('data', (chunk: Buffer) => kept.push(chunk));
  }

  const write = async (text: string) => {
    const chunk = Buffer.from(text, 'utf8');
    hash.update(chunk);
    bytes += chunk.length;
    if (!toBucket && bytes > DB_MAX_BYTES) {
      throw new Error(
        'Too large to keep without the audit archive bucket: set up R2_AUDIT_ARCHIVE_BUCKET, or export less'
      );
    }
    if (!stream.write(chunk)) await once(stream, 'drain');
  };

  try {
    const where = await buildWhere(stored.filters ?? {}, viewer);
    let rows = 0;
    let cursor: { createdAt: Date; id: string } | null = null;
    if (format === 'csv') await write('﻿' + CSV_COLUMNS.join(',') + '\r\n');
    else {
      await write(
        `{"exportedAt":${JSON.stringify(new Date().toISOString())},"exportId":${JSON.stringify(id)},"filters":${JSON.stringify(stored.filters ?? {})},"entries":[`
      );
    }
    while (rows < MAX_ROWS) {
      const page: Array<Prisma.AuditLogGetPayload<{ select: typeof ENTRY_SELECT }>> =
        await prisma.auditLog.findMany({
          where: cursor
            ? {
                AND: [
                  where,
                  {
                    OR: [
                      { createdAt: { lt: cursor.createdAt } },
                      { createdAt: cursor.createdAt, id: { lt: cursor.id } },
                    ],
                  },
                ],
              }
            : where,
          select: ENTRY_SELECT,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: Math.min(PAGE, MAX_ROWS - rows),
        });
      if (page.length === 0) break;
      for (const raw of page) {
        const entry = presentEntry(raw);
        await write(
          format === 'csv' ? csvRow(entry) : `${rows > 0 ? ',' : ''}\n${JSON.stringify(entry)}`
        );
        rows++;
      }
      const tail = page[page.length - 1];
      cursor = { createdAt: tail.createdAt, id: tail.id };
      if (page.length < PAGE) break;
    }
    if (format === 'json') await write(`\n],"count":${rows}}\n`);
    stream.end();
    if (upload) await upload;
    const sha256 = hash.digest('hex');
    const signature = keyedDigest(`audit-export|${id}|${rows}|${sha256}`);
    await prisma.auditExport.update({
      where: { id },
      data: {
        status: 'READY',
        rowCount: rows,
        sha256: signature ? `${sha256} ${signature}` : sha256,
        fileKey: toBucket ? key : null,
        fileData: toBucket ? null : Buffer.concat(kept),
        completedAt: new Date(),
        expiresAt: new Date(Date.now() + KEEP_DAYS * 86_400_000),
      },
    });
    return { rows, bytes };
  } catch (err) {
    stream.destroy();
    const message = err instanceof Error ? err.message : String(err);
    logger.error('Audit export failed', { id, error: message });
    await prisma.auditExport.update({
      where: { id },
      data: { status: 'FAILED', error: message.slice(0, 1000), completedAt: new Date() },
    });
    throw err;
  }
}

/** A person's exports, newest first (a super admin sees everyone's). */
export async function listExports(viewer: AuditViewer) {
  return prisma.auditExport.findMany({
    where: viewer.role === 'SUPER_ADMIN' ? {} : { requestedBy: viewer.id },
    select: exportSelect,
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
}

/** The file of a finished export: a short-lived link to the bucket, or its bytes. */
export async function exportDownload(id: string, viewer: AuditViewer) {
  const job = await prisma.auditExport.findUnique({ where: { id } });
  if (!job) return { status: 404 as const };
  if (job.requestedBy !== viewer.id && viewer.role !== 'SUPER_ADMIN') {
    return { status: 403 as const };
  }
  if (job.status !== 'READY') return { status: 409 as const, state: job.status };
  const filename = `hire-adda-audit-${job.createdAt.toISOString().slice(0, 10)}-${id.slice(0, 8)}.${job.format === 'json' ? 'json' : 'csv'}`;
  const { AuditService } = await import('../services/audit.service');
  await AuditService.log({
    action: 'AUDIT_LOG_EXPORT_DOWNLOADED',
    entity: 'AuditExport',
    entityId: id,
    performedBy: viewer.id,
    details: { rows: job.rowCount, format: job.format, sha256: job.sha256 },
  });
  if (job.fileKey) {
    const { signedDownload } = await import('./storage');
    return {
      status: 200 as const,
      url: await signedDownload(job.fileKey, filename),
      filename,
      sha256: job.sha256,
    };
  }
  return {
    status: 200 as const,
    bytes: job.fileData ? Buffer.from(job.fileData) : Buffer.alloc(0),
    filename,
    contentType: job.format === 'json' ? 'application/json' : 'text/csv; charset=utf-8',
    sha256: job.sha256,
  };
}

/** Remove expired exports' files (daily). */
export async function expireExports(): Promise<{ expired: number }> {
  const due = await prisma.auditExport.findMany({
    where: { status: 'READY', expiresAt: { lt: new Date() } },
    select: { id: true, fileKey: true },
    take: 500,
  });
  const { deleteObject } = await import('./storage');
  for (const job of due) {
    if (job.fileKey) await deleteObject(job.fileKey).catch(() => undefined);
    await prisma.auditExport.update({
      where: { id: job.id },
      data: { status: 'EXPIRED', fileData: null },
    });
  }
  return { expired: due.length };
}
