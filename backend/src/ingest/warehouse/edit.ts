import {
  ExternalJobAction,
  ExternalJobChangeType,
  ExternalJobState,
  IngestChangeStatus,
  IngestTrigger,
  Prisma,
  type ExternalJobLink,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error';
import {
  EDITABLE_FIELDS,
  parseOverrides,
  type EditableField,
  type RecordOverrides,
} from '../persist/job-data';
import { addVersion, applyToLiveJob } from '../persist/lifecycle';
import { fieldPolicySchema } from '../policy/field-policy';
import { loadSource, policiesFor } from '../runner/context';
import { normalisedOf } from './actions';
import { resyncJobs } from '../search-resync';
import { cleanBenefitItems } from '../../services/benefits-catalog';
import type { RawJob, RawJobFields } from '../types';

/**
 * A person's edits to warehouse records and live external jobs (free-routes
 * §3.14, §3.15; master §9.12): edited fields are locked so syncs never
 * overwrite them; a record can carry its own field publish policy; a change
 * from the change feed can be reverted (restoring and locking the old
 * values) or locked as it is; records can be moved to another company,
 * pinned past the caps, and processed again under the current rules.
 */

const LIVE: ExternalJobState[] = [ExternalJobState.ACTIVE, ExternalJobState.HIDDEN_TEMP];

async function fieldsFor(link: ExternalJobLink) {
  const source = await loadSource(link.sourceId);
  if (!source) throw new AppError('Source not found', 404);
  const board = link.boardId
    ? await prisma.jobSourceBoard.findUnique({ where: { id: link.boardId } })
    : null;
  return (await policiesFor(source, board)).fields;
}

/** Re-apply a live record's content after its overrides changed. */
async function refreshLive(link: ExternalJobLink, actorId: string): Promise<void> {
  if (!LIVE.includes(link.state) || !link.jobPostId) return;
  const job = normalisedOf(link);
  if (!job) return;
  await applyToLiveJob({ link, job, fields: await fieldsFor(link), actorId });
}

/** Edit fields on a record (and its live job): each edited field is locked. */
export async function editRecord(
  linkId: string,
  values: Partial<Record<EditableField, unknown>>,
  actorId: string,
  opts: { fields?: Record<string, unknown> } = {}
): Promise<ExternalJobLink> {
  const link = await prisma.externalJobLink.findUnique({ where: { id: linkId } });
  if (!link) throw new AppError('Record not found', 404);
  const unknownFields = Object.keys(values).filter(
    (k) => !(EDITABLE_FIELDS as readonly string[]).includes(k)
  );
  if (unknownFields.length) throw new AppError(`Not editable: ${unknownFields.join(', ')}`, 400);
  const overrides: RecordOverrides = parseOverrides(link.overrides);
  overrides.values = { ...(overrides.values ?? {}), ...values };
  if (opts.fields) {
    const parsed = fieldPolicySchema.partial().safeParse(opts.fields);
    if (!parsed.success) throw new AppError('Invalid field policy', 400);
    overrides.fields = { ...(overrides.fields ?? {}), ...parsed.data };
  }
  const locked = [...new Set([...link.lockedFields, ...Object.keys(values)])];
  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.externalJobLink.update({
      where: { id: linkId },
      data: { overrides: overrides as unknown as Prisma.InputJsonValue, lockedFields: locked },
    });
    await addVersion(tx, row, {
      changeType: ExternalJobChangeType.EDITED,
      action: ExternalJobAction.NONE,
      actorId,
      diff: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { after: v }])),
      note: 'Edited and locked',
    });
    return row;
  });
  // The edited values go straight onto the live job (locked fields are not
  // diffed against the source, so set them directly).
  if (LIVE.includes(updated.state) && updated.jobPostId) {
    const data: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(values)) {
      data[k] = k === 'expiresAt' && v ? new Date(String(v)) : v;
      // What the job offers, as the catalogue keeps it (none: a database NULL)
      if (k === 'benefitItems') {
        const items = cleanBenefitItems(v, { forJob: true });
        data[k] = items.length ? (items as unknown as Prisma.InputJsonValue) : Prisma.DbNull;
      }
    }
    if ('type' in values) data.jobTypeKnown = true;
    if ('experienceMin' in values) data.experienceKnown = true;
    await prisma.jobPost.update({
      where: { id: updated.jobPostId },
      data: data as Prisma.JobPostUncheckedUpdateInput,
    });
    if (opts.fields) await refreshLive(updated, actorId);
  }
  return updated;
}

/** Lock fields as they are (they stop following the source). */
export async function lockFields(linkId: string, fields: string[], actorId: string): Promise<void> {
  const link = await prisma.externalJobLink.findUnique({ where: { id: linkId } });
  if (!link) throw new AppError('Record not found', 404);
  await prisma.externalJobLink.update({
    where: { id: linkId },
    data: { lockedFields: [...new Set([...link.lockedFields, ...fields])] },
  });
  await prisma.$transaction(async (tx) => {
    const row = await tx.externalJobLink.findUniqueOrThrow({
      where: { id: linkId },
      select: { id: true, version: true },
    });
    await addVersion(tx, row, {
      changeType: ExternalJobChangeType.EDITED,
      action: ExternalJobAction.NONE,
      actorId,
      note: `Locked: ${fields.join(', ')}`,
    });
  });
}

/** Unlock fields: the next sync brings the source's values back. */
export async function unlockFields(
  linkId: string,
  fields: string[],
  actorId: string
): Promise<void> {
  const link = await prisma.externalJobLink.findUnique({ where: { id: linkId } });
  if (!link) throw new AppError('Record not found', 404);
  const overrides = parseOverrides(link.overrides);
  for (const f of fields) delete (overrides.values ?? {})[f as EditableField];
  const updated = await prisma.externalJobLink.update({
    where: { id: linkId },
    data: {
      lockedFields: link.lockedFields.filter((f) => !fields.includes(f)),
      overrides: overrides as unknown as Prisma.InputJsonValue,
    },
  });
  await refreshLive(updated, actorId);
}

/** Revert an automatic change: restore the previous values and lock them. */
export async function revertChange(changeId: string, actorId: string): Promise<void> {
  const change = await prisma.ingestChangeEvent.findUnique({ where: { id: changeId } });
  if (!change) throw new AppError('Change not found', 404);
  if (change.status !== IngestChangeStatus.APPLIED) {
    throw new AppError('This change was already reverted or locked', 409);
  }
  const diff = (change.changes ?? {}) as Record<string, { before?: unknown; after?: unknown }>;
  if (change.kinds.includes('CLOSED') || change.kinds.includes('REOPENED')) {
    throw new AppError(
      'A closure or reopening is undone from the job itself (hide or publish)',
      409
    );
  }
  const values: Record<string, unknown> = {};
  for (const [field, d] of Object.entries(diff)) {
    if (field === 'description' || field === 'requirements' || field === 'benefits') continue;
    if ((EDITABLE_FIELDS as readonly string[]).includes(field)) values[field] = d.before ?? null;
  }
  if ('companyId' in diff) {
    await moveCompany(change.linkId, String(diff.companyId.before), actorId);
  }
  if (Object.keys(values).length) {
    await editRecord(change.linkId, values as Partial<Record<EditableField, unknown>>, actorId);
  }
  await prisma.ingestChangeEvent.update({
    where: { id: changeId },
    data: { status: IngestChangeStatus.REVERTED, actedBy: actorId, actedAt: new Date() },
  });
}

/** Keep a change's new values and stop future syncs changing those fields. */
export async function lockChange(changeId: string, actorId: string): Promise<void> {
  const change = await prisma.ingestChangeEvent.findUnique({ where: { id: changeId } });
  if (!change) throw new AppError('Change not found', 404);
  const fields = Object.keys((change.changes ?? {}) as object).filter(
    (f) => f !== 'reason' && f !== 'status'
  );
  await lockFields(change.linkId, fields, actorId);
  await prisma.ingestChangeEvent.update({
    where: { id: changeId },
    data: { status: IngestChangeStatus.LOCKED, actedBy: actorId, actedAt: new Date() },
  });
}

/** Move a record (and its live job) to another company; the move is locked. */
export async function moveCompany(
  linkId: string,
  companyId: string,
  actorId: string
): Promise<void> {
  const [link, company] = await Promise.all([
    prisma.externalJobLink.findUnique({ where: { id: linkId } }),
    prisma.companyProfile.findUnique({ where: { id: companyId }, select: { id: true } }),
  ]);
  if (!link) throw new AppError('Record not found', 404);
  if (!company) throw new AppError('Company not found', 404);
  await prisma.$transaction(async (tx) => {
    const row = await tx.externalJobLink.update({
      where: { id: linkId },
      data: { companyId, lockedFields: [...new Set([...link.lockedFields, 'companyId'])] },
    });
    if (link.jobPostId) {
      await tx.jobPost.update({ where: { id: link.jobPostId }, data: { companyId } });
    }
    await addVersion(tx, row, {
      changeType: ExternalJobChangeType.EDITED,
      action: ExternalJobAction.NONE,
      actorId,
      diff: { companyId: { before: link.companyId, after: companyId } },
      note: 'Moved to another company',
    });
  });
}

/** Pin a record: admitted past the caps, ranked with a multiplier, until a date. */
export async function pinRecord(
  linkId: string,
  actorId: string,
  opts: { weight?: number | null; until?: Date | null } = {}
): Promise<void> {
  const row = await prisma.$transaction(async (tx) => {
    const updated = await tx.externalJobLink.update({
      where: { id: linkId },
      data: { pinned: true, pinWeight: opts.weight ?? null, pinExpiresAt: opts.until ?? null },
    });
    await addVersion(tx, updated, {
      changeType: ExternalJobChangeType.EDITED,
      action: ExternalJobAction.NONE,
      actorId,
      note: 'Pinned',
    });
    return updated;
  });
  // The pin's weight is in the job's search document.
  if (row.jobPostId) await resyncJobs([row.jobPostId]);
}

export async function unpinRecord(linkId: string, actorId: string): Promise<void> {
  const row = await prisma.$transaction(async (tx) => {
    const updated = await tx.externalJobLink.update({
      where: { id: linkId },
      data: { pinned: false, pinWeight: null, pinExpiresAt: null },
    });
    await addVersion(tx, updated, {
      changeType: ExternalJobChangeType.EDITED,
      action: ExternalJobAction.NONE,
      actorId,
      note: 'Unpinned',
    });
    return updated;
  });
  if (row.jobPostId) await resyncJobs([row.jobPostId]);
}

/** Expired pins come off (hourly). */
export async function expirePins(): Promise<number> {
  const due = await prisma.externalJobLink.findMany({
    where: { pinned: true, pinExpiresAt: { lte: new Date() } },
    select: { id: true, jobPostId: true },
  });
  if (due.length === 0) return 0;
  await prisma.externalJobLink.updateMany({
    where: { id: { in: due.map((d) => d.id) } },
    data: { pinned: false, pinWeight: null, pinExpiresAt: null },
  });
  await resyncJobs(due.map((d) => d.jobPostId).filter((id): id is string => Boolean(id)));
  return due.length;
}

/**
 * Process records again from their stored raw items under the current
 * rules (after a mapping rule, a blocklist or a filter changed): a run of
 * their source with trigger EVENT, one for each board, with the board's
 * context (items.ts processInbound `boardId`).
 */
export async function reprocessRecords(
  linkIds: string[],
  actorId: string | null
): Promise<{ runIds: string[] }> {
  const links = await prisma.externalJobLink.findMany({
    where: { id: { in: linkIds }, rawPayload: { not: Prisma.DbNull } },
    select: {
      sourceId: true,
      boardId: true,
      externalId: true,
      rawPayload: true,
      contentHash: true,
      id: true,
    },
  });
  // A run per source and board: each record read as its board's runs read it.
  const groups = new Map<string, typeof links>();
  for (const l of links) {
    const key = `${l.sourceId}|${l.boardId ?? ''}`;
    const group = groups.get(key);
    if (group) group.push(l);
    else groups.set(key, [l]);
  }
  const runIds: string[] = [];
  const { processInbound } = await import('../items');
  for (const group of groups.values()) {
    const { sourceId, boardId } = group[0];
    // Force re-evaluation: the stored hash would otherwise mark them unchanged.
    await prisma.externalJobLink.updateMany({
      where: { id: { in: group.map((g) => g.id) } },
      data: { contentHash: 'reprocess' },
    });
    const jobs = group.map((l) => {
      const payload = l.rawPayload as { item?: unknown; fields?: RawJobFields } | null;
      return {
        externalId: l.externalId,
        raw: payload?.item ?? payload,
        fields: payload?.fields ?? ({} as RawJobFields),
      };
    });
    const result = await processInbound({
      sourceId,
      mode: 'upsert',
      jobs: jobs as Array<{ externalId: string; raw: RawJob['raw']; fields: RawJobFields }>,
      trigger: IngestTrigger.EVENT,
      actorId,
      boardId,
    });
    runIds.push(result.runId);
  }
  return { runIds };
}
