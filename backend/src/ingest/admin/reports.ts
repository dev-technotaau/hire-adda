import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import {
  ExternalJobState,
  IngestBlocklistType,
  JobOrigin,
  JobReportReason,
  JobReportStatus,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { AppError } from '../../middleware/error';
import { jobReportReplyEmail } from '../../templates/email/external-jobs';
import {
  ExternalCloseReason,
  SoftHideReason,
  closeRecord,
  restoreSoftHidden,
} from '../persist/lifecycle';
import { applyBlocklistEntry } from './rules';
import { countsBy, csvList, pageArgs, paged, tableSort } from './util';
import { listOrderBy } from '../../utils/list-sort';

/**
 * Reports and takedowns (master §9.13; free-routes §3.11): candidate reports
 * and rights-holder takedowns with their SLA timers; hide, blocklist,
 * restore (a wrong auto-hide), dismiss, or respond to the reporter.
 */

export const reportFilterSchema = z.object({
  status: csvList(z.nativeEnum(JobReportStatus)).optional(),
  reason: csvList(z.nativeEnum(JobReportReason)).optional(),
  origin: z.nativeEnum(JobOrigin).optional(),
  sourceId: z.string().uuid().optional(),
  jobPostId: z.string().uuid().optional(),
  verified: z.enum(['yes', 'no']).optional(),
  overdue: z.enum(['yes']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export async function listReports(f: z.infer<typeof reportFilterSchema>) {
  const p = pageArgs(f);
  const jobWhere: Prisma.JobPostWhereInput = {
    ...(f.origin ? { origin: f.origin } : {}),
    ...(f.sourceId ? { sourceId: f.sourceId } : {}),
  };
  const where: Prisma.JobReportWhereInput = {
    status: { in: f.status?.length ? f.status : [JobReportStatus.OPEN] },
    ...(f.reason?.length ? { reason: { in: f.reason } } : {}),
    ...(f.jobPostId ? { jobPostId: f.jobPostId } : {}),
    ...(f.verified ? { verifiedReporter: f.verified === 'yes' } : {}),
    ...(f.overdue ? { dueAt: { lt: new Date() } } : {}),
    ...(Object.keys(jobWhere).length ? { jobPost: jobWhere } : {}),
  };
  const [items, total, byReason] = await Promise.all([
    prisma.jobReport.findMany({
      where,
      orderBy: listOrderBy<Prisma.JobReportOrderByWithRelationInput>(
        tableSort(f),
        {
          job: (o) => ({ jobPost: { title: o } }),
          reason: (o) => ({ reason: o }),
          reporter: (o) => ({ reporterEmail: { sort: o, nulls: 'last' } }),
          status: (o) => ({ status: o }),
          dueAt: (o) => ({ dueAt: o }),
          createdAt: (o) => ({ createdAt: o }),
        },
        { dueAt: 'asc' },
        (o) => ({ id: o })
      ),
      skip: p.skip,
      take: p.take,
      omit: { ipHash: true },
      include: {
        jobPost: {
          select: {
            id: true,
            slug: true,
            title: true,
            status: true,
            origin: true,
            company: { select: { companyName: true } },
            source: { select: { key: true, displayName: true } },
            externalLink: { select: { id: true, state: true, hiddenReason: true, applyUrl: true } },
          },
        },
        user: { select: { id: true, email: true, firstName: true, lastName: true } },
      },
    }),
    prisma.jobReport.count({ where }),
    prisma.jobReport.groupBy({
      by: ['reason'],
      where: { status: JobReportStatus.OPEN },
      _count: { _all: true },
    }),
  ]);
  const now = Date.now();
  return {
    ...paged(
      items.map((r) => ({
        ...r,
        overdue: r.status === JobReportStatus.OPEN && r.dueAt.getTime() < now,
        msLeft: r.dueAt.getTime() - now,
      })),
      total,
      p
    ),
    reasonCounts: countsBy(byReason, 'reason'),
  };
}

export const reportResolveSchema = z.object({
  action: z.enum(['hide', 'blocklist', 'restore', 'dismiss', 'respond']),
  resolution: z.string().trim().min(3).max(2000),
  /** Resolve every open report on the job, not only this one */
  allForJob: z.boolean().default(true),
  blocklist: z
    .object({
      type: z.enum([
        IngestBlocklistType.COMPANY_DOMAIN,
        IngestBlocklistType.COMPANY_NAME,
        IngestBlocklistType.APPLY_HOST,
        IngestBlocklistType.EXTERNAL_ID,
      ]),
      reason: z.string().trim().min(3).max(500),
    })
    .optional(),
  /** The reply for "respond", emailed to the reporter */
  message: z.string().trim().min(3).max(5000).optional(),
});

export async function resolveReport(
  id: string,
  input: z.infer<typeof reportResolveSchema>,
  actorId: string
) {
  const report = await prisma.jobReport.findUnique({
    where: { id },
    include: {
      jobPost: {
        select: {
          id: true,
          origin: true,
          title: true,
          externalLink: true,
          company: { select: { primaryDomain: true } },
        },
      },
      user: { select: { email: true, firstName: true } },
    },
  });
  if (!report) throw new AppError('Report not found', 404);
  const link = report.jobPost.externalLink;
  const external = report.jobPost.origin === JobOrigin.EXTERNAL && link;
  let status: JobReportStatus = JobReportStatus.ACTIONED;

  switch (input.action) {
    case 'hide': {
      if (!external) throw new AppError('A native job is moderated from Jobs, not here', 409);
      if (link.state === ExternalJobState.ACTIVE || link.state === ExternalJobState.HIDDEN_TEMP) {
        await closeRecord({
          link,
          reason: ExternalCloseReason.ADMIN_HIDDEN,
          state: ExternalJobState.SUPPRESSED,
          actorId,
          note: input.resolution,
          feed: false,
        });
      }
      break;
    }
    case 'blocklist': {
      if (!external) throw new AppError('Blocklists apply to external jobs', 409);
      if (!input.blocklist) throw new AppError('Choose what to blocklist', 400);
      const value =
        input.blocklist.type === IngestBlocklistType.COMPANY_DOMAIN
          ? report.jobPost.company?.primaryDomain
          : input.blocklist.type === IngestBlocklistType.COMPANY_NAME
            ? link.companyName
            : input.blocklist.type === IngestBlocklistType.APPLY_HOST
              ? link.applyHost
              : link.externalId;
      if (!value) throw new AppError('This job has no value of that kind to blocklist', 409);
      const scope = input.blocklist.type === IngestBlocklistType.EXTERNAL_ID ? link.sourceId : '*';
      const entry = await prisma.ingestBlocklist.upsert({
        where: {
          type_value_scope: { type: input.blocklist.type, value: value.toLowerCase(), scope },
        },
        create: {
          type: input.blocklist.type,
          value: value.toLowerCase(),
          scope,
          reason: input.blocklist.reason,
          createdBy: actorId,
        },
        update: {},
      });
      await applyBlocklistEntry(entry, actorId);
      if (link.state === ExternalJobState.ACTIVE || link.state === ExternalJobState.HIDDEN_TEMP) {
        await closeRecord({
          link,
          reason: ExternalCloseReason.BLOCKLISTED,
          state: ExternalJobState.SUPPRESSED,
          actorId,
          note: input.resolution,
          feed: false,
        });
      }
      break;
    }
    case 'restore': {
      if (!external) throw new AppError('Only an external job is hidden by reports', 409);
      await restoreSoftHidden({ id: link.id }, [SoftHideReason.REPORTED]);
      status = JobReportStatus.DISMISSED;
      break;
    }
    case 'dismiss':
      status = JobReportStatus.DISMISSED;
      break;
    case 'respond': {
      if (!input.message) throw new AppError('Write the reply', 400);
      const to = report.user?.email ?? report.reporterEmail;
      if (!to) throw new AppError('The reporter left no address', 409);
      const { getDefaultSender } = await import('../../services/email-sender.service');
      const { sendRawEmail } = await import('../../services/email.service');
      const sender = await getDefaultSender();
      if (!sender) throw new AppError('No email sender is configured', 503);
      const mail = jobReportReplyEmail({
        name: report.user?.firstName ?? null,
        jobTitle: report.jobPost.title,
        message: input.message,
      });
      await sendRawEmail({
        fromName: sender.fromName,
        fromEmail: sender.fromEmail,
        replyTo: sender.replyTo || undefined,
        to,
        ...mail,
      });
      break;
    }
  }

  const where: Prisma.JobReportWhereInput = input.allForJob
    ? { jobPostId: report.jobPostId, status: JobReportStatus.OPEN }
    : { id: report.id };
  const res = await prisma.jobReport.updateMany({
    where,
    data: {
      status,
      resolution: `${input.action}: ${input.resolution}`.slice(0, 2000),
      handledBy: actorId,
      handledAt: new Date(),
    },
  });
  logger.info(`Job report ${id} resolved (${input.action}) by ${actorId}: ${res.count} report(s)`);
  return { resolved: res.count, status };
}
