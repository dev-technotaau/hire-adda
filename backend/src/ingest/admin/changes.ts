import { z } from 'zod';
import { ExternalJobState, IngestChangeStatus, type Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error';
import { ExternalCloseReason, closeRecord } from '../persist/lifecycle';
import { lockChange, revertChange } from '../warehouse/edit';
import { csvList, pageArgs, paged } from './util';

/**
 * The change feed (free-routes §3.15): every automatic change to a live
 * external job, newest first; revert (restore and lock the old values),
 * lock (keep the new values for good), hide, open the job.
 */

export const changeFilterSchema = z.object({
  routeId: z.string().uuid().optional(),
  sourceId: z.string().uuid().optional(),
  companyId: z.string().uuid().optional(),
  jobPostId: z.string().uuid().optional(),
  kind: csvList(z.string().max(30)).optional(),
  status: csvList(z.nativeEnum(IngestChangeStatus)).optional(),
  notable: z.enum(['yes', 'no']).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export async function listChanges(f: z.infer<typeof changeFilterSchema>) {
  const p = pageArgs(f);
  const where: Prisma.IngestChangeEventWhereInput = {
    ...(f.sourceId ? { sourceId: f.sourceId } : {}),
    ...(f.jobPostId ? { jobPostId: f.jobPostId } : {}),
    ...(f.kind?.length ? { kinds: { hasSome: f.kind } } : {}),
    ...(f.status?.length ? { status: { in: f.status } } : {}),
    ...(f.notable ? { notable: f.notable === 'yes' } : {}),
    ...(f.from || f.to
      ? {
          createdAt: {
            ...(f.from ? { gte: new Date(f.from) } : {}),
            ...(f.to ? { lte: new Date(f.to) } : {}),
          },
        }
      : {}),
    ...(f.companyId ? { jobPost: { companyId: f.companyId } } : {}),
    ...(f.routeId ? { link: { source: { routeId: f.routeId } } } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.ingestChangeEvent.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: p.skip,
      take: p.take,
      include: {
        jobPost: {
          select: {
            id: true,
            slug: true,
            title: true,
            status: true,
            company: { select: { companyName: true } },
          },
        },
        link: {
          select: {
            id: true,
            state: true,
            lockedFields: true,
            source: { select: { key: true, displayName: true } },
          },
        },
      },
    }),
    prisma.ingestChangeEvent.count({ where }),
  ]);
  return paged(items, total, p);
}

export const changeActionSchema = z.object({
  action: z.enum(['revert', 'lock', 'hide']),
  note: z.string().trim().max(1000).optional(),
});

export async function changeAction(
  id: string,
  input: z.infer<typeof changeActionSchema>,
  actorId: string
) {
  if (input.action === 'revert') {
    await revertChange(id, actorId);
    return { status: IngestChangeStatus.REVERTED };
  }
  if (input.action === 'lock') {
    await lockChange(id, actorId);
    return { status: IngestChangeStatus.LOCKED };
  }
  const change = await prisma.ingestChangeEvent.findUnique({
    where: { id },
    include: { link: true },
  });
  if (!change) throw new AppError('Change not found', 404);
  const link = change.link;
  if (link.state !== ExternalJobState.ACTIVE && link.state !== ExternalJobState.HIDDEN_TEMP) {
    throw new AppError('The job is not live', 409);
  }
  await closeRecord({
    link,
    reason: ExternalCloseReason.ADMIN_HIDDEN,
    state: ExternalJobState.SUPPRESSED,
    actorId,
    note: input.note ?? 'Hidden from the change feed',
    feed: false,
  });
  return { hidden: true };
}
