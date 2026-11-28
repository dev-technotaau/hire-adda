import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { ExternalJobState, IngestBulkJobStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error';
import { getSignedDownloadUrl } from '../../services/storage.service';
import {
  EDITABLE_FIELDS,
  READING_COLUMNS,
  applyEdits,
  contentFor,
  parseOverrides,
  readingOf,
} from '../persist/job-data';
import { REQUIREMENTS_RULES_VERSION } from '../pipeline/requirements';
import { ExternalCloseReason, closeRecord, purgeRecords } from '../persist/lifecycle';
import { fieldPolicyPatchSchema } from '../policy/field-policy';
import { queueLivenessCheck } from '../reconcile/liveness';
import { loadSource, policiesFor } from '../runner/context';
import {
  holdRecord,
  normalisedOf,
  publishExisting,
  rejectRecord,
  restoreRecord,
} from '../warehouse/actions';
import {
  editRecord,
  lockFields,
  moveCompany,
  pinRecord,
  reprocessRecords,
  unlockFields,
  unpinRecord,
} from '../warehouse/edit';
import { warehouseFilterSchema, warehouseWhere } from '../warehouse/filters';
import { countsBy, pageArgs, paged, serialiseLink } from './util';
import { withShownTitle } from '../pipeline/title';
import { SHARED_COUNT } from '../../services/job-share.service';

/**
 * The Warehouse page (free-routes §3.14): every fetched record with its
 * versions; publish, hold, reject, restore, edit and lock, choose fields,
 * and the bulk jobs started from it. Live jobs (master §9.12) are the same
 * records in ACTIVE or HIDDEN_TEMP, so the Live jobs page uses this too.
 */

export const warehouseListSchema = warehouseFilterSchema.extend({
  sort: z.enum(['changed', 'seen', 'quality', 'posted', 'title', 'created']).default('changed'),
  dir: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

const SORT: Record<
  z.infer<typeof warehouseListSchema>['sort'],
  keyof Prisma.ExternalJobLinkOrderByWithRelationInput
> = {
  changed: 'lastChangedAt',
  seen: 'lastSeenAt',
  quality: 'qualityScore',
  posted: 'sourcePostedAt',
  title: 'title',
  created: 'createdAt',
};

/** The list columns: everything but the payloads. */
const LIST_SELECT = {
  id: true,
  sourceId: true,
  boardId: true,
  externalId: true,
  jobPostId: true,
  companyId: true,
  state: true,
  changeType: true,
  version: true,
  title: true,
  companyName: true,
  locationText: true,
  city: true,
  functionalArea: true,
  isRemote: true,
  applyHost: true,
  clusterId: true,
  qualityScore: true,
  scamScore: true,
  flags: true,
  rejectCode: true,
  lockedFields: true,
  pendingRunId: true,
  pinned: true,
  pinWeight: true,
  sourcePostedAt: true,
  sourceExpiresAt: true,
  ttlExpiresAt: true,
  firstSeenAt: true,
  lastSeenAt: true,
  lastChangedAt: true,
  livenessStatus: true,
  publishedAt: true,
  hiddenReason: true,
  closedAt: true,
  closedReason: true,
  decisions: true,
  source: { select: { key: true, displayName: true } },
  board: { select: { boardKey: true, displayName: true } },
  company: { select: { companyName: true, slug: true, claimStatus: true } },
  // "Open job" links to the public page by its slug
  jobPost: { select: { slug: true } },
} satisfies Prisma.ExternalJobLinkSelect;

export async function listRecords(f: z.infer<typeof warehouseListSchema>) {
  const p = pageArgs(f);
  const where = warehouseWhere(f);
  const [items, total] = await Promise.all([
    prisma.externalJobLink.findMany({
      where,
      select: LIST_SELECT,
      orderBy: [
        { [SORT[f.sort]]: f.sort === 'posted' ? { sort: f.dir, nulls: 'last' } : f.dir },
        { id: 'asc' },
      ],
      skip: p.skip,
      take: p.take,
    }),
    prisma.externalJobLink.count({ where }),
  ]);
  // Each record's title as shown beside the source's, whatever its state.
  return paged(items.map(withShownTitle), total, p);
}

/** Counts by state and by change type for the filter (the tabs). */
export async function recordCounts(f: z.infer<typeof warehouseFilterSchema>) {
  const where = warehouseWhere({ ...f, state: undefined, changeType: undefined });
  const [byState, byChange, pending] = await Promise.all([
    prisma.externalJobLink.groupBy({ by: ['state'], where, _count: { _all: true } }),
    prisma.externalJobLink.groupBy({ by: ['changeType'], where, _count: { _all: true } }),
    prisma.externalJobLink.count({ where: { ...where, pendingRunId: { not: null } } }),
  ]);
  return {
    byState: countsBy(byState, 'state'),
    byChangeType: countsBy(byChange, 'changeType'),
    pending,
  };
}

/** A record with everything: raw item, normalised job, versions, decisions, live job. */
export async function recordDetail(id: string) {
  const link = await prisma.externalJobLink.findUnique({
    where: { id },
    include: {
      source: {
        select: {
          id: true,
          key: true,
          displayName: true,
          kind: true,
          routeId: true,
          legalBasis: true,
        },
      },
      board: { omit: { credentialsEnc: true } },
      company: {
        select: {
          id: true,
          companyName: true,
          slug: true,
          claimStatus: true,
          origin: true,
          logo: true,
        },
      },
      cluster: true,
      versions: { orderBy: { version: 'desc' }, take: 100 },
      changes: { orderBy: { createdAt: 'desc' }, take: 50 },
      jobPost: {
        select: {
          id: true,
          slug: true,
          title: true,
          status: true,
          seoMode: true,
          views: true,
          publishedAt: true,
          sourcePostedAt: true,
          expiresAt: true,
          closedAt: true,
          closedReason: true,
          externalApplyUrl: true,
          companyId: true,
          // What its description's reading wrote (pipeline/requirements.ts)
          ...Object.fromEntries(READING_COLUMNS.map((c) => [c, true])),
          // Links people shared (job-share.service), beside its views
          _count: {
            select: { outboundClicks: true, savedBy: true, reports: true, shares: SHARED_COUNT },
          },
        },
      },
    },
  });
  if (!link) throw new AppError('Record not found', 404);
  const source = await loadSource(link.sourceId);
  const { policy, fields } = await policiesFor(source!, link.board);
  const overrides = parseOverrides(link.overrides);
  const effectiveFields = { ...fields, ...(overrides.fields ?? {}) };
  const job = normalisedOf(link);
  const preview = job ? applyEdits(contentFor(job, effectiveFields), overrides) : null;
  // What its description says now, with the words each value came from
  const reading = job ? { rulesVersion: REQUIREMENTS_RULES_VERSION, ...readingOf(job) } : null;
  const [clusterMembers, duplicateOf] = await Promise.all([
    link.clusterId
      ? prisma.externalJobLink.findMany({
          where: { clusterId: link.clusterId },
          select: {
            id: true,
            state: true,
            title: true,
            companyName: true,
            source: { select: { key: true } },
            jobPostId: true,
          },
          take: 50,
        })
      : Promise.resolve([]),
    link.duplicateOfId
      ? prisma.jobPost.findUnique({
          where: { id: link.duplicateOfId },
          select: { id: true, slug: true, title: true, origin: true, status: true },
        })
      : Promise.resolve(null),
  ]);
  return {
    record: withShownTitle(serialiseLink(link)),
    effectivePolicy: {
      surfaces: policy.surfaces,
      seo: policy.seo,
      ranking: policy.ranking,
      apply: policy.apply,
    },
    effectiveFields,
    overrides,
    preview,
    reading,
    clusterMembers: clusterMembers.map(withShownTitle),
    duplicateOf,
    editableFields: EDITABLE_FIELDS,
  };
}

export const recordActionSchema = z.object({
  action: z.enum([
    'publish',
    'hold',
    'reject',
    'restore',
    'close',
    'purge',
    'recheck',
    'remoderate',
    'pin',
    'unpin',
    'lock',
    'unlock',
    'move-company',
    // Read its description again now (pipeline/requirements-walk.ts)
    'reread',
  ]),
  note: z.string().trim().max(1000).optional(),
  fields: z.array(z.string().max(40)).max(40).optional(),
  companyId: z.string().uuid().optional(),
  weight: z.number().min(0.1).max(5).optional(),
  until: z.string().datetime().optional(),
});

export async function recordAction(
  id: string,
  input: z.infer<typeof recordActionSchema>,
  actorId: string
) {
  switch (input.action) {
    case 'publish': {
      const result = await publishExisting(id, { actorId });
      if (!result.published) {
        throw new AppError(result.reason ?? 'Could not publish', 409, 'NOT_PUBLISHED');
      }
      return result;
    }
    case 'hold':
      await holdRecord(id, actorId, input.note);
      return { ok: true };
    case 'reject':
      await rejectRecord(id, actorId, input.note);
      return { ok: true };
    case 'restore':
      await restoreRecord(id, actorId);
      return { ok: true };
    case 'close': {
      const link = await prisma.externalJobLink.findUnique({ where: { id } });
      if (!link) throw new AppError('Record not found', 404);
      if (!link.jobPostId) throw new AppError('The record has no job to close', 409);
      await closeRecord({
        link,
        reason: ExternalCloseReason.ADMIN_HIDDEN,
        state: ExternalJobState.SUPPRESSED,
        actorId,
        note: input.note,
        feed: false,
      });
      return { ok: true };
    }
    case 'purge':
      return { purged: await purgeRecords({ id }, ExternalCloseReason.PURGED, actorId) };
    case 'recheck':
      await queueLivenessCheck(id, 'admin');
      return { queued: true };
    case 'remoderate':
      return reprocessRecords([id], actorId);
    case 'pin':
      await pinRecord(id, actorId, {
        weight: input.weight ?? null,
        until: input.until ? new Date(input.until) : null,
      });
      return { ok: true };
    case 'unpin':
      await unpinRecord(id, actorId);
      return { ok: true };
    case 'lock':
      if (!input.fields?.length) throw new AppError('Choose the fields to lock', 400);
      await lockFields(id, input.fields, actorId);
      return { ok: true };
    case 'unlock':
      if (!input.fields?.length) throw new AppError('Choose the fields to unlock', 400);
      await unlockFields(id, input.fields, actorId);
      return { ok: true };
    case 'move-company':
      if (!input.companyId) throw new AppError('Choose the company', 400);
      await moveCompany(id, input.companyId, actorId);
      return { ok: true };
    case 'reread': {
      const { rereadRecord } = await import('../pipeline/requirements-walk');
      return { written: Object.keys(await rereadRecord(id)) };
    }
  }
}

export const recordEditSchema = z.object({
  values: z.partialRecord(z.enum(EDITABLE_FIELDS), z.unknown()).default({}),
  /** A field publish policy override for this record only */
  fields: fieldPolicyPatchSchema.optional(),
});

export async function editRecordValues(
  id: string,
  input: z.infer<typeof recordEditSchema>,
  actorId: string
) {
  if (Object.keys(input.values).length === 0 && !input.fields) {
    throw new AppError('Nothing to change', 400);
  }
  return serialiseLink(await editRecord(id, input.values, actorId, { fields: input.fields }));
}

/** Version history with diffs (paged beyond the first 100 on the record view). */
export async function recordVersions(id: string, page: { page: number; limit: number }) {
  const p = pageArgs(page);
  const [items, total] = await Promise.all([
    prisma.externalJobLinkVersion.findMany({
      where: { linkId: id },
      orderBy: { version: 'desc' },
      skip: p.skip,
      take: p.take,
    }),
    prisma.externalJobLinkVersion.count({ where: { linkId: id } }),
  ]);
  return paged(items, total, p);
}

// ── Bulk jobs ──────────────────────────────────────────────────────────

export async function listBulkJobs(actorId: string, all: boolean) {
  return prisma.ingestBulkJob.findMany({
    where: all ? {} : { createdBy: actorId },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
}

export async function bulkJob(id: string) {
  const job = await prisma.ingestBulkJob.findUnique({ where: { id } });
  if (!job) throw new AppError('Bulk job not found', 404);
  return job;
}

export async function cancelBulkJob(id: string) {
  const res = await prisma.ingestBulkJob.updateMany({
    where: { id, status: { in: [IngestBulkJobStatus.QUEUED, IngestBulkJobStatus.RUNNING] } },
    data: { status: IngestBulkJobStatus.CANCELLED, finishedAt: new Date() },
  });
  if (res.count === 0) throw new AppError('The bulk job already finished', 409);
  return { cancelled: true };
}

/** A short-lived link to an export's file. */
export async function bulkDownloadUrl(id: string) {
  const job = await bulkJob(id);
  if (job.status !== IngestBulkJobStatus.DONE || !job.resultKey) {
    throw new AppError('The export is not ready', 409);
  }
  return { url: await getSignedDownloadUrl(job.resultKey, 600) };
}
