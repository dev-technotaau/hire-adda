import ExcelJS from 'exceljs';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { ExternalJobState, IngestBulkJobStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { AppError } from '../../middleware/error';
import { formatCsv } from '../../utils/email-csv';
import { ingestItemsQueue } from '../queues';
import { EDITABLE_FIELDS } from '../persist/job-data';
import { ExternalCloseReason, closeRecord, purgeRecords } from '../persist/lifecycle';
import { readTitle } from '../pipeline/title';
import { queueLivenessCheck } from '../reconcile/liveness';
import { holdRecord, publishExisting, rejectRecord, restoreRecord } from './actions';
import { editRecord, moveCompany, pinRecord, reprocessRecords, unpinRecord } from './edit';
import { warehouseFilterSchema, warehouseWhere } from './filters';

/**
 * Bulk operations on warehouse records and live external jobs (free-routes
 * §3.14; master §9.12): on a selection, or on everything matching a filter
 * (the email module's select-all-across-filter model). Up to 200 records run
 * in the request; more run as a background IngestBulkJob with progress, and so
 * does every export and publish, whatever its size. A background job keeps the
 * records it couldn't apply to, with the reason, and carries on after a worker
 * restart.
 */

export const BULK_ACTIONS = [
  'publish',
  'hold',
  'reject',
  'restore',
  'edit',
  'remoderate',
  'recheck',
  'move-company',
  'close',
  'purge',
  'pin',
  'unpin',
  'export',
] as const;
export type BulkAction = (typeof BULK_ACTIONS)[number];

export const bulkRequestSchema = z.object({
  action: z.enum(BULK_ACTIONS),
  selection: z.union([
    z.object({ ids: z.array(z.string().uuid()).min(1).max(5000) }),
    z.object({
      filter: warehouseFilterSchema,
      excludeIds: z.array(z.string().uuid()).max(5000).optional(),
    }),
  ]),
  params: z
    .object({
      field: z.enum(EDITABLE_FIELDS).optional(),
      value: z.unknown().optional(),
      companyId: z.string().uuid().optional(),
      note: z.string().max(1000).optional(),
      format: z.enum(['csv', 'xlsx']).optional(),
      weight: z.number().min(0.1).max(5).optional(),
      until: z.string().datetime().optional(),
      /** Publish: within the caps, as the engine's own publishing is */
      respectCaps: z.boolean().optional(),
    })
    .default({}),
});
export type BulkRequest = z.infer<typeof bulkRequestSchema>;

const SYNC_LIMIT = 200;
const CHUNK = 100;
/** The failed records a job keeps, with their reasons, for the Bulk jobs list. */
const MAX_FAILURES = 50;

/** A record a bulk action couldn't apply to, and why. */
export interface BulkFailure {
  id: string;
  /** The record's title as shown */
  title: string;
  reason: string;
}

/** The failures with each record's title, for a person reading the list. */
async function withTitles(failures: Array<{ id: string; reason: string }>): Promise<BulkFailure[]> {
  if (failures.length === 0) return [];
  const rows = await prisma.externalJobLink.findMany({
    where: { id: { in: failures.map((f) => f.id) } },
    select: { id: true, title: true, companyName: true },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return failures.map((f) => {
    const row = byId.get(f.id);
    const title = row ? readTitle(row.title, { companyName: row.companyName }).title : '';
    return { id: f.id, title, reason: f.reason };
  });
}

/** A job's saved failures (an older job has none). */
function savedFailures(value: unknown): BulkFailure[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (f): f is BulkFailure =>
      typeof f === 'object' &&
      f !== null &&
      typeof (f as BulkFailure).id === 'string' &&
      typeof (f as BulkFailure).reason === 'string'
  );
}

/**
 * The next records of a selection after the last one done (`after`), in id
 * order. Not Prisma's `cursor` with `skip: 1`: that skips the first record
 * still selected whenever the last one done has left the selection, as each
 * published record leaves "everything staged" (one record lost in every 100,
 * Oct 2026).
 */
function nextWhere(
  where: Prisma.ExternalJobLinkWhereInput,
  after: string | null
): Prisma.ExternalJobLinkWhereInput {
  return after ? { AND: [where, { id: { gt: after } }] } : where;
}
/**
 * Always in the background. Publishing does too much per record for a request:
 * 200 of them ran past its 30 seconds (a 408 while the work went on), and the
 * retries that followed collided on the same job slugs (Oct 2026).
 */
const BACKGROUND_ONLY = new Set<BulkAction>(['export', 'publish']);

function whereFor(selection: BulkRequest['selection']): Prisma.ExternalJobLinkWhereInput {
  if ('ids' in selection) return { id: { in: selection.ids } };
  const where = warehouseWhere(selection.filter);
  return selection.excludeIds?.length
    ? { AND: [where, { id: { notIn: selection.excludeIds } }] }
    : where;
}

/** Start a bulk action: small ones run now, large ones in the background. */
export async function startBulk(
  request: BulkRequest,
  actorId: string
): Promise<{
  jobId?: string;
  total: number;
  done?: { succeeded: number; failed: number; failures?: BulkFailure[] };
  resultKey?: string;
}> {
  const where = whereFor(request.selection);
  const total = await prisma.externalJobLink.count({ where });
  if (total === 0) throw new AppError('Nothing matches the selection', 400);
  if (request.action === 'edit' && !request.params.field) {
    throw new AppError('Choose the field to edit', 400);
  }
  if (request.action === 'move-company' && !request.params.companyId) {
    throw new AppError('Choose the company', 400);
  }
  if (total <= SYNC_LIMIT && !BACKGROUND_ONLY.has(request.action)) {
    const ids = (await prisma.externalJobLink.findMany({ where, select: { id: true } })).map(
      (r) => r.id
    );
    const r = await applyBulk(request, ids, actorId);
    const failures = await withTitles(r.failures.slice(0, MAX_FAILURES));
    return {
      total,
      done: {
        succeeded: r.succeeded,
        failed: r.failed,
        ...(failures.length > 0 ? { failures } : {}),
      },
    };
  }
  const job = await prisma.ingestBulkJob.create({
    data: {
      action: request.action,
      selection: request.selection as unknown as Prisma.InputJsonValue,
      params: request.params as unknown as Prisma.InputJsonValue,
      total,
      createdBy: actorId,
    },
  });
  await ingestItemsQueue.add('bulk', { bulkJobId: job.id }, { jobId: `bulk-${job.id}` });
  return { jobId: job.id, total };
}

/** Apply an action to some record ids; each record it couldn't apply to comes back with why. */
async function applyBulk(
  request: Pick<BulkRequest, 'action' | 'params'>,
  ids: string[],
  actorId: string
): Promise<{
  succeeded: number;
  failed: number;
  failures: Array<{ id: string; reason: string }>;
}> {
  let succeeded = 0;
  let failed = 0;
  const failures: Array<{ id: string; reason: string }> = [];
  const p = request.params;
  if (request.action === 'remoderate') {
    await reprocessRecords(ids, actorId);
    return { succeeded: ids.length, failed: 0, failures };
  }
  for (const id of ids) {
    try {
      switch (request.action) {
        case 'publish': {
          const r = await publishExisting(id, { actorId, respectCaps: p.respectCaps });
          if (!r.published) throw new Error(r.reason);
          break;
        }
        case 'hold':
          await holdRecord(id, actorId, p.note);
          break;
        case 'reject':
          await rejectRecord(id, actorId, p.note);
          break;
        case 'restore':
          await restoreRecord(id, actorId);
          break;
        case 'edit':
          await editRecord(id, { [p.field!]: p.value }, actorId);
          break;
        case 'recheck':
          await queueLivenessCheck(id, 'admin');
          break;
        case 'move-company':
          await moveCompany(id, p.companyId!, actorId);
          break;
        case 'close': {
          const link = await prisma.externalJobLink.findUnique({ where: { id } });
          if (!link) throw new Error('not found');
          await closeRecord({
            link,
            reason: ExternalCloseReason.ADMIN_HIDDEN,
            state: ExternalJobState.SUPPRESSED,
            actorId,
            note: p.note,
            feed: false,
          });
          break;
        }
        case 'purge':
          await purgeRecords({ id }, ExternalCloseReason.PURGED, actorId);
          break;
        case 'pin':
          await pinRecord(id, actorId, {
            weight: p.weight ?? null,
            until: p.until ? new Date(p.until) : null,
          });
          break;
        case 'unpin':
          await unpinRecord(id, actorId);
          break;
        default:
          throw new Error(`Unknown action ${request.action}`);
      }
      succeeded++;
    } catch (err) {
      failed++;
      const reason = (err instanceof Error ? err.message : String(err)).slice(0, 300);
      failures.push({ id, reason: reason || 'Failed' });
      logger.debug('Bulk action failed for a record', { id, err: reason });
    }
  }
  return { succeeded, failed, failures };
}

const EXPORT_COLUMNS = [
  'id',
  'source',
  'board',
  'externalId',
  'state',
  'title',
  'companyName',
  'locationText',
  'city',
  'functionalArea',
  'qualityScore',
  'scamScore',
  'flags',
  'sourcePostedAt',
  'firstSeenAt',
  'lastSeenAt',
  'applyUrl',
  'jobPostId',
];

/**
 * Run a background bulk job (the ingest-items worker), 100 records at a time
 * in id order, saving its progress after each chunk. A job whose worker
 * stopped part way (a restart, a crash) stays RUNNING; the queue hands it on
 * once that worker's lock has lapsed, and it carries on after the last record
 * done. An export starts its file again.
 */
export async function processBulkJob(bulkJobId: string): Promise<void> {
  const job = await prisma.ingestBulkJob.findUnique({ where: { id: bulkJobId } });
  if (!job) return;
  const resuming = job.status === IngestBulkJobStatus.RUNNING;
  if (job.status !== IngestBulkJobStatus.QUEUED && !resuming) return;
  if (resuming) {
    logger.info('Bulk job resumed', {
      id: job.id,
      action: job.action,
      processed: job.processed,
      total: job.total,
    });
  } else {
    await prisma.ingestBulkJob.update({
      where: { id: job.id },
      data: { status: IngestBulkJobStatus.RUNNING, startedAt: new Date() },
    });
  }
  try {
    // Inside the try: a request that no longer reads ends the job as failed.
    const request = bulkRequestSchema.parse({
      action: job.action,
      selection: job.selection,
      params: job.params ?? {},
    });
    const where = whereFor(request.selection);
    if (request.action === 'export') {
      const key = await exportRecords(
        where,
        request.params.format ?? 'csv',
        job.id,
        async (processed) => {
          await prisma.ingestBulkJob.update({
            where: { id: job.id },
            data: { processed, succeeded: processed },
          });
        }
      );
      await prisma.ingestBulkJob.update({
        where: { id: job.id },
        data: { status: IngestBulkJobStatus.DONE, resultKey: key, finishedAt: new Date() },
      });
      return;
    }
    // Resuming: after the last record done, its counts kept. A job stopped
    // before it saved one (or by code older than this) starts its count again.
    let cursor = resuming ? job.cursor : null;
    let processed = cursor ? job.processed : 0;
    let succeeded = cursor ? job.succeeded : 0;
    let failed = cursor ? job.failed : 0;
    const failures = cursor ? savedFailures(job.failures) : [];
    for (;;) {
      const fresh = await prisma.ingestBulkJob.findUnique({
        where: { id: job.id },
        select: { status: true },
      });
      if (fresh?.status === IngestBulkJobStatus.CANCELLED) return;
      const ids = (
        await prisma.externalJobLink.findMany({
          where: nextWhere(where, cursor),
          select: { id: true },
          orderBy: { id: 'asc' },
          take: CHUNK,
        })
      ).map((r) => r.id);
      if (ids.length === 0) break;
      const r = await applyBulk(request, ids, job.createdBy);
      cursor = ids[ids.length - 1];
      processed += ids.length;
      succeeded += r.succeeded;
      failed += r.failed;
      if (failures.length < MAX_FAILURES && r.failures.length > 0) {
        failures.push(...(await withTitles(r.failures.slice(0, MAX_FAILURES - failures.length))));
      }
      await prisma.ingestBulkJob.update({
        where: { id: job.id },
        data: {
          processed,
          succeeded,
          failed,
          cursor,
          ...(failures.length > 0
            ? { failures: failures as unknown as Prisma.InputJsonValue }
            : {}),
        },
      });
      if (ids.length < CHUNK) break;
    }
    await prisma.ingestBulkJob.update({
      where: { id: job.id },
      data: { status: IngestBulkJobStatus.DONE, finishedAt: new Date() },
    });
    logger.info('Bulk job finished', {
      id: job.id,
      action: job.action,
      total: job.total,
      processed,
      succeeded,
      failed,
    });
  } catch (err) {
    await prisma.ingestBulkJob.update({
      where: { id: job.id },
      data: {
        status: IngestBulkJobStatus.FAILED,
        error: (err instanceof Error ? err.message : String(err)).slice(0, 2000),
        finishedAt: new Date(),
      },
    });
  }
}

const EXPORT_INCLUDE = {
  source: { select: { key: true } },
  board: { select: { boardKey: true } },
} satisfies Prisma.ExternalJobLinkInclude;
type ExportRecord = Prisma.ExternalJobLinkGetPayload<{ include: typeof EXPORT_INCLUDE }>;

async function exportRecords(
  where: Prisma.ExternalJobLinkWhereInput,
  format: 'csv' | 'xlsx',
  jobId: string,
  onProgress: (processed: number) => Promise<void>
): Promise<string> {
  const rows: Array<Record<string, unknown>> = [];
  let cursor: string | null = null;
  for (;;) {
    // A record a run changes while the file is built leaves no gap either.
    const batch: ExportRecord[] = await prisma.externalJobLink.findMany({
      where: nextWhere(where, cursor),
      orderBy: { id: 'asc' },
      take: 1000,
      include: EXPORT_INCLUDE,
    });
    if (batch.length === 0) break;
    cursor = batch[batch.length - 1].id;
    for (const l of batch) {
      rows.push({
        id: l.id,
        source: l.source.key,
        board: l.board?.boardKey ?? '',
        externalId: l.externalId,
        state: l.state,
        title: l.title,
        companyName: l.companyName,
        locationText: l.locationText ?? '',
        city: l.city ?? '',
        functionalArea: l.functionalArea ?? '',
        qualityScore: l.qualityScore,
        scamScore: l.scamScore,
        flags: l.flags.join(' '),
        sourcePostedAt: l.sourcePostedAt?.toISOString() ?? '',
        firstSeenAt: l.firstSeenAt.toISOString(),
        lastSeenAt: l.lastSeenAt.toISOString(),
        applyUrl: l.applyUrl,
        jobPostId: l.jobPostId ?? '',
      });
    }
    await onProgress(rows.length);
    if (batch.length < 1000 || rows.length >= 200_000) break;
  }
  let buffer: Buffer;
  let mime: string;
  if (format === 'xlsx') {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Records');
    sheet.columns = EXPORT_COLUMNS.map((c) => ({
      header: c,
      key: c,
      width: c === 'title' ? 40 : 20,
    }));
    for (const r of rows) sheet.addRow(r);
    buffer = Buffer.from(await workbook.xlsx.writeBuffer());
    mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  } else {
    buffer = Buffer.from(formatCsv(EXPORT_COLUMNS, rows), 'utf8');
    mime = 'text/csv';
  }
  const { putBufferToR2 } = await import('../../services/storage.service');
  const key = `ingest/exports/${jobId}.${format}`;
  await putBufferToR2(buffer, key, mime);
  return key;
}
