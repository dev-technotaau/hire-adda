import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { Role } from '@prisma/client';
import { z } from 'zod';
import prisma from '../config/prisma';
import { AppError } from '../middleware/error';
import { assertPermission, hasPermission } from '../middleware/require-permission';
import { AuditService } from '../services/audit.service';
import {
  auditDashboard,
  auditMeta,
  entryDetail,
  liveEntries,
  listEntries,
  personActivity,
  recordHistory,
  verifyEntries,
  type AuditFilters,
  type AuditViewer,
} from '../audit/query';
import { createView, deleteView, listViews, updateView } from '../audit/saved-views';
import { EXPORT_FORMATS, exportDownload, listExports, requestExport } from '../audit/export';
import { auditSettingsSchema, getAuditSettings, saveAuditSettings } from '../audit/settings';
import { createHold, listHolds, releaseHold } from '../audit/retention';
import { listArchives, restoreArchive } from '../audit/archive';
import { chainStatus } from '../audit/chain';
import { lockState } from '../audit/db-lock';
import { streamTargets, testStream } from '../audit/stream';
import { diffChanges } from '../audit/diff';

/**
 * The audit page's API (/api/v1/admin/audit, 6 Nov 2026). Reading needs
 * `platform.audit_logs.view`; the data-access entries also
 * `.view_sensitive`; exports `.export`; retention, holds, archives,
 * alerts, streaming and integrity runs `.manage`. Searches, opened entries,
 * histories and exports are themselves audited.
 */

type Handler = (req: Request, res: Response) => Promise<void>;
const wrap =
  (fn: Handler) =>
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await fn(req, res);
    } catch (err) {
      next(err);
    }
  };

const ok = (res: Response, data: unknown, status = 200): void => {
  res.status(status).json({ success: true, data });
};

async function viewerOf(req: Request): Promise<AuditViewer> {
  return {
    id: req.user!.id,
    role: req.user!.role,
    sensitive: await hasPermission(req, 'platform.audit_logs.view_sensitive'),
  };
}

/** Query values as a list: repeated (`?outcome=A&outcome=B`) or comma separated. */
function list(value: unknown, max = 50): string[] | undefined {
  const raw = Array.isArray(value) ? value : value === undefined ? [] : [value];
  const items = raw
    .flatMap((v) => String(v).split(','))
    .map((v) => v.trim())
    .filter(Boolean)
    .slice(0, max);
  return items.length ? items : undefined;
}

const text = (value: unknown, max = 200) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined;

/** The filters in a request's query (the page's URL holds them). */
export function filtersOf(q: Record<string, unknown>): AuditFilters {
  return {
    q: text(q.q),
    actions: list(q.actions ?? q.action, 200),
    entity: text(q.entity, 100),
    entityId: text(q.entityId, 200),
    person: text(q.person),
    actorId: text(q.actorId ?? q.performedBy, 100),
    ip: text(q.ip, 64),
    outcomes: list(q.outcomes ?? q.outcome),
    integrity: list(q.integrity),
    categories: list(q.categories ?? q.category),
    actorTypes: list(q.actorTypes ?? q.actorType),
    roles: list(q.roles ?? q.role),
    severities: list(q.severities ?? q.severity),
    requestId: text(q.requestId, 100),
    sessionId: text(q.sessionId, 100),
    source: text(q.source, 100),
    from: text(q.from ?? q.startDate, 40),
    to: text(q.to ?? q.endDate, 40),
  };
}

const pageOf = (q: Record<string, unknown>) => ({
  page: Number(q.page) > 0 ? Number(q.page) : 1,
  limit: Number(q.limit) > 0 ? Number(q.limit) : undefined,
});

/** Only the filters given, for the entries that record a search. */
const given = (f: AuditFilters) =>
  Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined)) as Record<
    string,
    unknown
  >;

/**
 * Write that someone read the trail: a search, an entry, a history. The
 * same read by the same person within a minute (paging back and forth, the
 * live view) is written once.
 */
async function logRead(
  req: Request,
  action: string,
  entityId: string | null,
  details: Record<string, unknown>
) {
  try {
    const { redis } = await import('../config/redis');
    const key = `audit:trail-read:${req.user!.id}:${crypto
      .createHash('sha1')
      .update(`${action}|${entityId}|${JSON.stringify(details)}`)
      .digest('hex')}`;
    const first = await redis.set(key, '1', 'EX', 60, 'NX').catch(() => 'OK');
    if (first !== 'OK') return;
  } catch {
    // Written all the same
  }
  void AuditService.log({
    action,
    entity: 'AuditLog',
    entityId,
    performedBy: req.user!.id,
    details,
  });
}

// ── Reading ──────────────────────────────────────────────────────────────

export const meta = wrap(async (req, res) => {
  const viewer = await viewerOf(req);
  const [data, settings] = await Promise.all([auditMeta(viewer), getAuditSettings()]);
  ok(res, {
    ...data,
    you: {
      sensitive: viewer.sensitive,
      canExport: await hasPermission(req, 'platform.audit_logs.export'),
      canManage: await hasPermission(req, 'platform.audit_logs.manage'),
      superAdmin: viewer.role === Role.SUPER_ADMIN,
    },
    retentionMonths: settings.retentionMonths,
    hotMonths: settings.hotMonths,
  });
});

export const entries = wrap(async (req, res) => {
  const viewer = await viewerOf(req);
  const filters = filtersOf(req.query);
  const { page, limit } = pageOf(req.query);
  const sortKey = text(req.query.sortBy ?? req.query.sort, 40);
  const sortDir = [req.query.sortOrder, req.query.sortDir, req.query.order].includes('asc')
    ? 'asc'
    : 'desc';
  const result = await listEntries({
    filters,
    viewer,
    page,
    limit,
    sort: sortKey ? { key: sortKey, dir: sortDir } : undefined,
  });
  await logRead(req, 'AUDIT_LOG_VIEWED', null, {
    filters: given(filters),
    page,
    results: result.total,
  });
  ok(res, result);
});

export const entry = wrap(async (req, res) => {
  const viewer = await viewerOf(req);
  const detail = await entryDetail(String(req.params.id), viewer);
  if (!detail) throw new AppError('No such entry, or not one you can see', 404, 'NOT_FOUND');
  await logRead(req, 'AUDIT_LOG_ENTRY_VIEWED', detail.entry.id, { action: detail.entry.action });
  ok(res, detail);
});

export const history = wrap(async (req, res) => {
  const viewer = await viewerOf(req);
  const { page, limit } = pageOf(req.query);
  const entityId = String(req.params.entityId);
  const result = await recordHistory({
    entityId,
    entity: text(req.query.entity, 100),
    viewer,
    page,
    limit,
    filters: filtersOf(req.query),
  });
  await logRead(req, 'AUDIT_LOG_HISTORY_VIEWED', entityId, {
    kind: 'record',
    entity: result.entity,
    page,
  });
  ok(res, result);
});

/**
 * A person's activity. `platform.audit_logs.view` opens anyone's; the
 * per-subject keys a candidate's or an employer's (their Activity tab), as
 * the old trail endpoint allows. Staff accounts need the platform key.
 */
export const person = wrap(async (req, res) => {
  const userId = String(req.params.userId);
  if (
    req.user!.role !== Role.SUPER_ADMIN &&
    !(await hasPermission(req, 'platform.audit_logs.view'))
  ) {
    const subject = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
    if (!subject || subject.role === Role.ADMIN || subject.role === Role.SUPER_ADMIN) {
      await assertPermission(req, 'platform.audit_logs.view');
    } else {
      await assertPermission(
        req,
        subject.role === Role.EMPLOYER
          ? 'users.employers.activity.audit'
          : 'users.candidates.activity.audit'
      );
    }
  }
  const viewer = await viewerOf(req);
  const { page, limit } = pageOf(req.query);
  const result = await personActivity({
    userId,
    viewer,
    page,
    limit,
    filters: filtersOf(req.query),
  });
  await logRead(req, 'AUDIT_LOG_HISTORY_VIEWED', userId, { kind: 'person', page });
  ok(res, result);
});

export const dashboard = wrap(async (req, res) => {
  const viewer = await viewerOf(req);
  const days = Number(req.query.days) > 0 ? Number(req.query.days) : 30;
  ok(res, await auditDashboard(viewer, days));
});

export const live = wrap(async (req, res) => {
  const viewer = await viewerOf(req);
  const at = text(req.query.afterAt, 40);
  const id = text(req.query.afterId, 100);
  const after = at && !isNaN(Date.parse(at)) ? { at: new Date(at), id: id ?? '' } : null;
  ok(res, await liveEntries({ after, viewer, filters: filtersOf(req.query) }));
});

const verifySchema = z.object({
  ids: z.array(z.string().max(100)).max(5000).optional(),
  filters: z.record(z.string(), z.unknown()).optional(),
});

export const verify = wrap(async (req, res) => {
  const body = verifySchema.parse(req.body ?? {});
  const viewer = await viewerOf(req);
  const result = await verifyEntries({
    ids: body.ids,
    filters: body.filters ? filtersOf(body.filters) : undefined,
    viewer,
  });
  res.locals.auditDetails = {
    checked: result.checked,
    counts: result.counts,
    changed: result.changed.slice(0, 20),
  };
  if (result.changed.length) {
    res.locals.auditReason = `${result.changed.length} changed entries found`;
  }
  ok(res, result);
});

// ── Saved views ─────────────────────────────────────────────────────────

const viewSchema = z.object({
  name: z.string().trim().min(1).max(100),
  filters: z.record(z.string(), z.unknown()),
  shared: z.boolean().optional(),
});

export const views = wrap(async (req, res) => ok(res, await listViews(await viewerOf(req))));

export const createSavedView = wrap(async (req, res) => {
  const view = await createView(await viewerOf(req), viewSchema.parse(req.body));
  res.locals.auditEntityId = view.id;
  ok(res, view, 201);
});

export const updateSavedView = wrap(async (req, res) => {
  ok(
    res,
    await updateView(
      await viewerOf(req),
      String(req.params.id),
      viewSchema.partial().parse(req.body)
    )
  );
});

export const deleteSavedView = wrap(async (req, res) => {
  await deleteView(await viewerOf(req), String(req.params.id));
  ok(res, { deleted: true });
});

// ── Exports ─────────────────────────────────────────────────────────────

const exportSchema = z.object({
  format: z.enum(EXPORT_FORMATS),
  filters: z.record(z.string(), z.unknown()).default({}),
});

export const exportsList = wrap(async (req, res) =>
  ok(res, await listExports(await viewerOf(req)))
);

export const createExport = wrap(async (req, res) => {
  const body = exportSchema.parse(req.body ?? {});
  const job = await requestExport({
    viewer: await viewerOf(req),
    filters: filtersOf(body.filters),
    format: body.format,
  });
  res.locals.auditEntityId = job.id;
  ok(res, job, 202);
});

export const downloadExport = wrap(async (req, res) => {
  const out = await exportDownload(String(req.params.id), await viewerOf(req));
  if (out.status === 404) throw new AppError('No such export', 404, 'NOT_FOUND');
  if (out.status === 403) {
    throw new AppError('Only whoever asked for this export can download it', 403, 'FORBIDDEN');
  }
  if (out.status === 409) {
    throw new AppError(`The export is ${out.state?.toLowerCase()}`, 409, 'NOT_READY');
  }
  if ('url' in out && out.url) {
    ok(res, { url: out.url, filename: out.filename, sha256: out.sha256 });
    return;
  }
  if ('bytes' in out && out.bytes) {
    res.setHeader('Content-Type', out.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
    if (out.sha256) res.setHeader('X-Audit-Export-SHA256', out.sha256);
    res.status(200).send(out.bytes);
  }
});

const clientExportSchema = z.object({
  table: z.string().trim().min(1).max(100),
  rows: z.number().int().min(0).max(10_000_000),
  columns: z.array(z.string().max(100)).max(100).optional(),
  filters: z.record(z.string(), z.unknown()).optional(),
  format: z.string().max(20).optional(),
});

/**
 * A staff table downloaded as a file in the browser (the admin DataTable's
 * export): the data never comes back here, so the page reports it.
 */
export const clientExport = wrap(async (req, res) => {
  const body = clientExportSchema.parse(req.body ?? {});
  res.locals.auditEntityId = body.table;
  res.locals.auditDetails = {
    table: body.table,
    rows: body.rows,
    columns: body.columns,
    format: body.format ?? 'csv',
  };
  ok(res, { logged: true });
});

// ── Retention, legal holds and archives ─────────────────────────────────

const retentionSchema = auditSettingsSchema.pick({ retentionMonths: true, hotMonths: true });

export const retention = wrap(async (_req, res) => {
  const s = await getAuditSettings(true);
  ok(res, { retentionMonths: s.retentionMonths, hotMonths: s.hotMonths });
});

export const updateRetention = wrap(async (req, res) => {
  const patch = retentionSchema.parse(req.body);
  const current = await getAuditSettings(true);
  const { before, after } = await saveAuditSettings({ ...current, ...patch }, req.user!.id);
  res.locals.auditChanges = diffChanges(
    { retentionMonths: before.retentionMonths, hotMonths: before.hotMonths },
    { retentionMonths: after.retentionMonths, hotMonths: after.hotMonths }
  );
  ok(res, { retentionMonths: after.retentionMonths, hotMonths: after.hotMonths });
});

const holdSchema = z.object({
  name: z.string().trim().min(1).max(200),
  reason: z.string().trim().min(5).max(2000),
  entity: z.string().trim().max(100).nullish(),
  entityId: z.string().trim().max(200).nullish(),
  actorId: z.string().trim().max(100).nullish(),
  from: z.string().trim().max(40).nullish(),
  to: z.string().trim().max(40).nullish(),
});

export const holds = wrap(async (_req, res) => ok(res, await listHolds()));

export const createLegalHold = wrap(async (req, res) => {
  const hold = await createHold(req.user!.id, holdSchema.parse(req.body));
  res.locals.auditEntityId = hold.id;
  ok(res, hold, 201);
});

export const releaseLegalHold = wrap(async (req, res) => {
  ok(res, await releaseHold(String(req.params.id), req.user!.id));
});

export const archives = wrap(async (_req, res) => {
  const { storageConfigured } = await import('../audit/storage');
  ok(res, { configured: await storageConfigured(), items: await listArchives() });
});

export const restore = wrap(async (req, res) => {
  const result = await restoreArchive(String(req.params.id));
  res.locals.auditDetails = result;
  ok(res, result);
});

// ── Integrity ───────────────────────────────────────────────────────────

export const integrity = wrap(async (_req, res) => {
  const [runs, chain, lock] = await Promise.all([
    prisma.auditIntegrityRun.findMany({ orderBy: { finishedAt: 'desc' }, take: 30 }),
    chainStatus(),
    lockState(),
  ]);
  const { sealKeyConfigured } = await import('../services/audit-seal');
  ok(res, { sealKey: sealKeyConfigured(), runs, chain, lock });
});

export const runIntegrity = wrap(async (_req, res) => {
  const { schedulerQueue } = await import('../jobs/scheduler.queue');
  const job = await schedulerQueue.add(
    'audit-integrity-run',
    {},
    { attempts: 1, removeOnComplete: true, removeOnFail: 20 }
  );
  ok(res, { queued: true, jobId: job.id }, 202);
});

// ── Alerts and streaming ────────────────────────────────────────────────

export const settings = wrap(async (_req, res) => {
  ok(res, {
    settings: await getAuditSettings(true),
    channels: {
      slack: Boolean(process.env.SLACK_ALERTS_WEBHOOK_URL),
      slackCritical: Boolean(process.env.SLACK_CRITICAL_WEBHOOK_URL),
      discord: Boolean(process.env.DISCORD_ALERTS_WEBHOOK_URL),
    },
    stream: streamTargets(),
  });
});

export const updateSettings = wrap(async (req, res) => {
  const next = auditSettingsSchema.parse(req.body);
  const { before, after } = await saveAuditSettings(next, req.user!.id);
  res.locals.auditChanges = diffChanges(
    before as unknown as Record<string, unknown>,
    after as unknown as Record<string, unknown>
  );
  ok(res, after);
});

const testSchema = z.object({ target: z.enum(['alert', 'stream']) });

export const test = wrap(async (req, res) => {
  const { target } = testSchema.parse(req.body ?? {});
  if (target === 'stream') {
    const result = await testStream();
    res.locals.auditDetails = { target, result };
    ok(res, result);
    return;
  }
  const { raiseAlert } = await import('../audit/alerts');
  const sent = await raiseAlert({
    rule: 'test',
    title: 'Test alert',
    summary: 'A test of the audit alert channels, sent from the audit log settings.',
    severity: 'INFO',
    facts: [{ label: 'Sent by', value: req.user!.email ?? req.user!.id }],
    key: `test:${Date.now()}`,
    windowSeconds: 60,
  });
  res.locals.auditDetails = { target, sent };
  ok(res, { sent });
});
