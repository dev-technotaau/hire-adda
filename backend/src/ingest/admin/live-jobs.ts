import { z } from 'zod';
import { ExternalJobState, IngestBlocklistType } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error';
import { ExternalCloseReason, closeRecord } from '../persist/lifecycle';
import { applyBlocklistEntry } from './rules';
import { listRecords, warehouseListSchema } from './warehouse';
import { SHARED_COUNT } from '../../services/job-share.service';

/**
 * Live jobs (master §9.12): the published external jobs, with their reach
 * (visits, apply clicks, saves, shares, reports). Hide, pin, lock and override,
 * re-check and bulk work through the warehouse's record actions; blocklist
 * is here (it blocks the employer or host for every source, then hides).
 */

export const liveJobsFilterSchema = warehouseListSchema.extend({
  sort: z.enum(['changed', 'seen', 'quality', 'posted', 'title', 'created']).default('posted'),
});

export async function listLiveJobs(f: z.infer<typeof liveJobsFilterSchema>) {
  const list = await listRecords({
    ...f,
    state: f.state?.length ? f.state : [ExternalJobState.ACTIVE, ExternalJobState.HIDDEN_TEMP],
  });
  const jobIds = list.items.map((r) => r.jobPostId).filter((id): id is string => Boolean(id));
  const since = new Date(Date.now() - 7 * 86_400_000);
  const [jobs, clicks] = await Promise.all([
    prisma.jobPost.findMany({
      where: { id: { in: jobIds } },
      select: {
        id: true,
        slug: true,
        status: true,
        seoMode: true,
        views: true,
        // Links people shared (job-share.service), beside its visits
        _count: { select: { savedBy: true, reports: true, shares: SHARED_COUNT } },
      },
    }),
    prisma.jobOutboundClick.groupBy({
      by: ['jobPostId'],
      where: { jobPostId: { in: jobIds }, outcome: 'REDIRECTED', createdAt: { gte: since } },
      _count: { _all: true },
    }),
  ]);
  const jobById = new Map(jobs.map((j) => [j.id, j]));
  const clicksById = new Map(clicks.map((c) => [c.jobPostId, c._count._all]));
  return {
    ...list,
    items: list.items.map((r) => {
      const job = r.jobPostId ? jobById.get(r.jobPostId) : undefined;
      return {
        ...r,
        job: job
          ? {
              slug: job.slug,
              status: job.status,
              seoMode: job.seoMode,
              views: job.views,
              saves: job._count.savedBy,
              reports: job._count.reports,
              shares: job._count.shares,
              clicks7d: clicksById.get(job.id) ?? 0,
            }
          : null,
      };
    }),
  };
}

export const liveBlocklistSchema = z.object({
  type: z.enum([
    IngestBlocklistType.COMPANY_DOMAIN,
    IngestBlocklistType.COMPANY_NAME,
    IngestBlocklistType.APPLY_HOST,
    IngestBlocklistType.EXTERNAL_ID,
  ]),
  reason: z.string().trim().min(3).max(500),
});

/** Blocklist what this job comes from (employer, host or the record itself), then hide it. */
export async function blocklistLiveJob(
  linkId: string,
  input: z.infer<typeof liveBlocklistSchema>,
  actorId: string
) {
  const link = await prisma.externalJobLink.findUnique({
    where: { id: linkId },
    include: { company: { select: { primaryDomain: true } } },
  });
  if (!link) throw new AppError('Record not found', 404);
  const value =
    input.type === IngestBlocklistType.COMPANY_DOMAIN
      ? link.company?.primaryDomain
      : input.type === IngestBlocklistType.COMPANY_NAME
        ? link.companyName
        : input.type === IngestBlocklistType.APPLY_HOST
          ? link.applyHost
          : link.externalId;
  if (!value) throw new AppError('This job has no value of that kind to blocklist', 409);
  const scope = input.type === IngestBlocklistType.EXTERNAL_ID ? link.sourceId : '*';
  const entry = await prisma.ingestBlocklist.upsert({
    where: { type_value_scope: { type: input.type, value: value.toLowerCase(), scope } },
    create: {
      type: input.type,
      value: value.toLowerCase(),
      scope,
      reason: input.reason,
      createdBy: actorId,
    },
    update: {},
  });
  const applied = await applyBlocklistEntry(entry, actorId);
  const fresh = await prisma.externalJobLink.findUniqueOrThrow({ where: { id: linkId } });
  if (fresh.state === ExternalJobState.ACTIVE || fresh.state === ExternalJobState.HIDDEN_TEMP) {
    await closeRecord({
      link: fresh,
      reason: ExternalCloseReason.BLOCKLISTED,
      state: ExternalJobState.SUPPRESSED,
      actorId,
      note: input.reason,
      feed: false,
    });
  }
  return { entryId: entry.id, applied };
}
