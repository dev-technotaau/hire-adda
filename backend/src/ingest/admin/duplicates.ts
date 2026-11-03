import { z } from 'zod';
import {
  DuplicateClusterStatus,
  DuplicateMatchType,
  ExternalJobState,
  type Prisma,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error';
import { nativeKey, precedenceOf, recordKey } from '../dedupe/resolve';
import { ExternalCloseReason, closeRecord } from '../persist/lifecycle';
import { normalisedOf, promoteDuplicate, publishExisting } from '../warehouse/actions';
import { startBulk } from '../warehouse/bulk';
import { csvList, pageArgs, paged, tableSort } from './util';
import { listOrderBy } from '../../utils/list-sort';
import { withShownTitle } from '../pipeline/title';

/**
 * The Duplicates page (free-routes §3.16, task 1.30): clusters with their
 * canonical copy, members and the check that matched; swap the canonical
 * copy, split a cluster, merge two clusters, or mark a pair "not a
 * duplicate" (remembered by key, so the pair is never clustered again).
 */

const PUBLIC_STATES: ExternalJobState[] = [ExternalJobState.ACTIVE, ExternalJobState.HIDDEN_TEMP];

export const clusterFilterSchema = z.object({
  status: csvList(z.nativeEnum(DuplicateClusterStatus)).optional(),
  matchType: csvList(z.nativeEnum(DuplicateMatchType)).optional(),
  sourceId: z.string().uuid().optional(),
  native: z.enum(['yes', 'no']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export async function listClusters(f: z.infer<typeof clusterFilterSchema>) {
  const p = pageArgs(f);
  const where: Prisma.JobDuplicateClusterWhereInput = {
    status: f.status?.length ? { in: f.status } : { not: DuplicateClusterStatus.DISSOLVED },
    ...(f.matchType?.length ? { matchType: { in: f.matchType } } : {}),
    ...(f.sourceId ? { members: { some: { sourceId: f.sourceId } } } : {}),
    ...(f.native === 'yes' ? { canonicalJobPostId: { not: null }, canonicalLinkId: null } : {}),
    ...(f.native === 'no' ? { canonicalLinkId: { not: null } } : {}),
  };
  const [clusters, total, byStatus] = await Promise.all([
    prisma.jobDuplicateCluster.findMany({
      where,
      orderBy: listOrderBy<Prisma.JobDuplicateClusterOrderByWithRelationInput>(
        tableSort(f),
        {
          matchType: (o) => [{ matchType: o }, { confidence: o }],
          confidence: (o) => ({ confidence: o }),
          status: (o) => ({ status: o }),
          memberCount: (o) => ({ memberCount: o }),
          updatedAt: (o) => ({ updatedAt: o }),
          createdAt: (o) => ({ createdAt: o }),
        },
        [{ status: 'asc' }, { updatedAt: 'desc' }],
        (o) => ({ id: o })
      ),
      skip: p.skip,
      take: p.take,
      include: {
        members: {
          select: {
            id: true,
            state: true,
            title: true,
            companyName: true,
            city: true,
            jobPostId: true,
            source: { select: { key: true, displayName: true } },
          },
          take: 10,
        },
      },
    }),
    prisma.jobDuplicateCluster.count({ where }),
    prisma.jobDuplicateCluster.groupBy({ by: ['status'], _count: { _all: true } }),
  ]);
  const natives = await prisma.jobPost.findMany({
    where: {
      id: {
        in: clusters.map((c) => c.canonicalJobPostId).filter((id): id is string => Boolean(id)),
      },
      origin: 'NATIVE',
    },
    select: { id: true, title: true, slug: true, status: true },
  });
  const nativeById = new Map(natives.map((n) => [n.id, n]));
  return {
    ...paged(
      clusters.map((c) => ({
        ...c,
        members: c.members.map(withShownTitle),
        nativeCanonical: c.canonicalJobPostId
          ? (nativeById.get(c.canonicalJobPostId) ?? null)
          : null,
      })),
      total,
      p
    ),
    statusCounts: Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])),
  };
}

export async function clusterDetail(id: string) {
  const cluster = await prisma.jobDuplicateCluster.findUnique({
    where: { id },
    include: {
      members: {
        include: {
          source: {
            select: { id: true, key: true, displayName: true, category: true, legalBasis: true },
          },
          board: { select: { boardKey: true, legalBasis: true } },
          jobPost: { select: { id: true, slug: true, status: true } },
        },
      },
    },
  });
  if (!cluster) throw new AppError('Cluster not found', 404);
  const native = cluster.canonicalJobPostId
    ? await prisma.jobPost.findUnique({
        where: { id: cluster.canonicalJobPostId },
        select: { id: true, title: true, slug: true, status: true, origin: true, companyId: true },
      })
    : null;
  return {
    ...cluster,
    native: native?.origin === 'NATIVE' ? native : null,
    members: cluster.members.map((m) => ({
      id: m.id,
      state: m.state,
      title: m.title,
      displayTitle: withShownTitle(m).displayTitle,
      companyName: m.companyName,
      city: m.city,
      applyUrl: m.applyUrl,
      atsIdentity: m.atsIdentity,
      fingerprint: m.fingerprint,
      firstSeenAt: m.firstSeenAt,
      qualityScore: m.qualityScore,
      source: m.source,
      jobPost: m.jobPost,
      canonical: m.id === cluster.canonicalLinkId,
      precedence: precedenceOf({
        category: m.source.category,
        legalBasis: m.source.legalBasis,
        boardLegalBasis: m.board?.legalBasis,
      }),
      descriptionLength: normalisedOf(m)?.descriptionText.length ?? 0,
    })),
  };
}

/**
 * Save a person's decision on a cluster. A cluster with nothing left to be a
 * copy of dissolves: under two records, or one record and no native job.
 */
async function markReviewed(
  id: string,
  actorId: string,
  data: {
    canonicalLinkId?: string | null;
    canonicalJobPostId?: string | null;
    matchType?: DuplicateMatchType;
    confidence?: number;
  } = {}
) {
  const [memberCount, current] = await Promise.all([
    prisma.externalJobLink.count({ where: { clusterId: id } }),
    prisma.jobDuplicateCluster.findUniqueOrThrow({
      where: { id },
      select: { canonicalLinkId: true, canonicalJobPostId: true },
    }),
  ]);
  const linkId =
    data.canonicalLinkId !== undefined ? data.canonicalLinkId : current.canonicalLinkId;
  const jobPostId =
    data.canonicalJobPostId !== undefined ? data.canonicalJobPostId : current.canonicalJobPostId;
  const nativeCanonical = Boolean(jobPostId && !linkId);
  const dissolved = nativeCanonical ? memberCount < 1 : memberCount < 2;
  if (dissolved) {
    await prisma.externalJobLink.updateMany({
      where: { clusterId: id },
      data: { clusterId: null },
    });
  }
  return prisma.jobDuplicateCluster.update({
    where: { id },
    data: {
      ...data,
      memberCount: dissolved ? 0 : memberCount,
      status: dissolved ? DuplicateClusterStatus.DISSOLVED : DuplicateClusterStatus.REVIEWED,
      reviewedBy: actorId,
      reviewedAt: new Date(),
    },
  });
}

/** Make another member the public copy. A native canonical always stays. */
export async function swapCanonical(clusterId: string, linkId: string, actorId: string) {
  const cluster = await prisma.jobDuplicateCluster.findUnique({ where: { id: clusterId } });
  if (!cluster) throw new AppError('Cluster not found', 404);
  if (cluster.canonicalJobPostId && !cluster.canonicalLinkId) {
    throw new AppError(
      'A native job is the public copy: native jobs always win',
      409,
      'NATIVE_WINS'
    );
  }
  const target = await prisma.externalJobLink.findFirst({ where: { id: linkId, clusterId } });
  if (!target) throw new AppError('That record is not in this cluster', 404);
  if (target.id === cluster.canonicalLinkId) return { canonicalLinkId: target.id };
  const result = await publishExisting(target.id, { actorId });
  if (!result.published) {
    throw new AppError(result.reason ?? 'The record could not be published', 409, 'NOT_PUBLISHED');
  }
  // Every other public copy steps down.
  const others = await prisma.externalJobLink.findMany({
    where: { clusterId, id: { not: target.id }, state: { in: PUBLIC_STATES } },
  });
  for (const other of others) {
    await closeRecord({
      link: other,
      reason: ExternalCloseReason.DUPLICATE,
      state: ExternalJobState.DUPLICATE,
      actorId,
      note: 'Another copy was made the public one',
      feed: false,
    });
    await prisma.externalJobLink.update({
      where: { id: other.id },
      data: { duplicateOfId: result.jobPostId ?? null },
    });
  }
  await prisma.externalJobLink.update({ where: { id: target.id }, data: { duplicateOfId: null } });
  await markReviewed(clusterId, actorId, {
    canonicalLinkId: target.id,
    canonicalJobPostId: result.jobPostId ?? null,
  });
  return { canonicalLinkId: target.id, jobPostId: result.jobPostId };
}

/** Keys of everything a member must never be clustered with again. */
async function clusterKeys(clusterId: string, excludeIds: string[]): Promise<string[]> {
  const [members, cluster] = await Promise.all([
    prisma.externalJobLink.findMany({
      where: { clusterId, id: { notIn: excludeIds } },
      select: { sourceId: true, externalId: true },
    }),
    prisma.jobDuplicateCluster.findUnique({
      where: { id: clusterId },
      select: { canonicalJobPostId: true, canonicalLinkId: true },
    }),
  ]);
  const keys = members.map((m) => recordKey(m.sourceId, m.externalId));
  if (cluster?.canonicalJobPostId && !cluster.canonicalLinkId) {
    keys.push(nativeKey(cluster.canonicalJobPostId));
  }
  return keys;
}

async function rememberNotDuplicate(keyA: string, keyB: string, actorId: string, note?: string) {
  const [a, b] = [keyA, keyB].sort();
  if (a === b) return;
  await prisma.jobDuplicateDecision.upsert({
    where: { keyA_keyB: { keyA: a, keyB: b } },
    create: { keyA: a, keyB: b, decidedBy: actorId, note: note ?? null },
    update: {},
  });
}

/**
 * A record taken out of a cluster stands alone: back to the warehouse. True when
 * it should go live now, because its source publishes on its own.
 */
async function release(linkId: string): Promise<boolean> {
  const link = await prisma.externalJobLink.update({
    where: { id: linkId },
    data: { clusterId: null, duplicateOfId: null },
    include: { source: { include: { route: true } } },
  });
  if (link.state !== ExternalJobState.DUPLICATE) return false;
  await prisma.externalJobLink.update({
    where: { id: linkId },
    data: { state: ExternalJobState.STAGED },
  });
  const mode = link.source.publishMode ?? link.source.route.publishMode;
  return mode === 'AUTO_PUBLISH' && link.source.status === 'ACTIVE';
}

export const splitSchema = z.object({
  linkIds: z.array(z.string().uuid()).min(1).max(200),
  note: z.string().max(500).optional(),
});

/** Split records out of a cluster; each is remembered as "not a duplicate" of what stays. */
export async function splitCluster(
  clusterId: string,
  input: z.infer<typeof splitSchema>,
  actorId: string
) {
  const members = await prisma.externalJobLink.findMany({
    where: { clusterId, id: { in: input.linkIds } },
    select: { id: true, sourceId: true, externalId: true },
  });
  if (members.length === 0) throw new AppError('None of those records is in this cluster', 404);
  const remaining = await clusterKeys(
    clusterId,
    members.map((m) => m.id)
  );
  for (const m of members) {
    for (const key of remaining) {
      await rememberNotDuplicate(recordKey(m.sourceId, m.externalId), key, actorId, input.note);
    }
  }
  const cluster = await prisma.jobDuplicateCluster.findUnique({ where: { id: clusterId } });
  const removingCanonical = members.some((m) => m.id === cluster?.canonicalLinkId);
  const toPublish: string[] = [];
  for (const m of members) {
    if (await release(m.id)) toPublish.push(m.id);
  }
  if (removingCanonical) {
    // The public copy left: the best remaining copy takes its place.
    const promoted = await promoteDuplicate(clusterId);
    // promoteDuplicate records the new canonical copy itself.
    await markReviewed(
      clusterId,
      actorId,
      promoted ? {} : { canonicalLinkId: null, canonicalJobPostId: null }
    );
  } else {
    await markReviewed(clusterId, actorId);
  }
  // A cluster can hold over a hundred copies: those that go live do it in the background.
  const { jobId } = toPublish.length
    ? await startBulk(
        { action: 'publish', selection: { ids: toPublish }, params: { respectCaps: true } },
        actorId
      )
    : { jobId: undefined };
  return { split: members.length, jobId };
}

export const mergeSchema = z.object({ otherClusterId: z.string().uuid() });

/** Merge another cluster into this one; this cluster's canonical copy wins unless the other's is native. */
export async function mergeClusters(clusterId: string, otherClusterId: string, actorId: string) {
  if (clusterId === otherClusterId) throw new AppError('Pick a different cluster', 400);
  const [a, b] = await Promise.all([
    prisma.jobDuplicateCluster.findUnique({ where: { id: clusterId } }),
    prisma.jobDuplicateCluster.findUnique({ where: { id: otherClusterId } }),
  ]);
  if (!a || !b) throw new AppError('Cluster not found', 404);
  const bNative = Boolean(b.canonicalJobPostId && !b.canonicalLinkId);
  const aNative = Boolean(a.canonicalJobPostId && !a.canonicalLinkId);
  if (aNative && bNative && a.canonicalJobPostId !== b.canonicalJobPostId) {
    throw new AppError(
      'Both clusters have a native job as the public copy: they are different jobs',
      409
    );
  }
  await prisma.externalJobLink.updateMany({
    where: { clusterId: otherClusterId },
    data: { clusterId },
  });
  const canonical = bNative
    ? { canonicalLinkId: null, canonicalJobPostId: b.canonicalJobPostId }
    : { canonicalLinkId: a.canonicalLinkId, canonicalJobPostId: a.canonicalJobPostId };
  await prisma.jobDuplicateCluster.update({
    where: { id: otherClusterId },
    data: {
      status: DuplicateClusterStatus.DISSOLVED,
      memberCount: 0,
      reviewedBy: actorId,
      reviewedAt: new Date(),
    },
  });
  // Only the canonical copy stays public.
  const publicJobId = canonical.canonicalJobPostId;
  const others = await prisma.externalJobLink.findMany({
    where: {
      clusterId,
      state: { in: PUBLIC_STATES },
      ...(canonical.canonicalLinkId ? { id: { not: canonical.canonicalLinkId } } : {}),
    },
  });
  for (const other of others) {
    await closeRecord({
      link: other,
      reason: ExternalCloseReason.DUPLICATE,
      state: ExternalJobState.DUPLICATE,
      actorId,
      note: 'Clusters merged',
      feed: false,
    });
    await prisma.externalJobLink.update({
      where: { id: other.id },
      data: { duplicateOfId: publicJobId ?? null },
    });
  }
  await markReviewed(clusterId, actorId, {
    ...canonical,
    matchType: DuplicateMatchType.MANUAL,
    confidence: 100,
  });
  return { merged: true };
}

export const notDuplicateSchema = z.object({
  linkId: z.string().uuid(),
  note: z.string().max(500).optional(),
});

/** Mark one member "not a duplicate" of the rest of its cluster: split it out and remember. */
export async function markNotDuplicate(
  clusterId: string,
  input: z.infer<typeof notDuplicateSchema>,
  actorId: string
) {
  return splitCluster(
    clusterId,
    { linkIds: [input.linkId], note: input.note ?? 'Not a duplicate' },
    actorId
  );
}

/** Confirm a cluster as it is (it leaves the review list). */
export async function confirmCluster(clusterId: string, actorId: string) {
  return markReviewed(clusterId, actorId);
}
