import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import {
  CompanyClaimStatus,
  CompanyOrigin,
  EmployerNoticeEventType,
  EmployerNoticeStatus,
  JobBoardStatus,
  OptOutRequestStatus,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error';
import {
  changeContactAndResend,
  changeNoticePeriod,
  consentBoard,
  noticeVars,
  optOutBoard,
  renderNotice,
} from '../notices/notices';
import { decideOptOutRequest } from '../notices/optout-requests';
import { normaliseCompanyName } from '../pipeline/dedupe-keys';
import { approveNoticeTemplate, noticeTemplateState, NOTICE_VARIABLES } from '../notices/template';
import { countsBy, csvList, pageArgs, paged, tableFile, tableSort } from './util';
import { listOrderBy } from '../../utils/list-sort';

/**
 * The Employer notices page (free-routes §3.7, task 1.29): every board's
 * notice, opt-out and consent status, the actions on each row, bulk resend
 * and export, the opt-out and takedown requests with their 24-hour SLA, and
 * the counsel-approved notice template.
 */

/** Boards that take part in notices: everything past the candidate review. */
const NOTICE_BOARD_STATUSES: JobBoardStatus[] = [
  JobBoardStatus.NOTICE_PERIOD,
  JobBoardStatus.ACTIVE,
  JobBoardStatus.PAUSED,
  JobBoardStatus.OPTED_OUT,
  JobBoardStatus.DEAD,
];

export const noticeFilterSchema = z.object({
  boardStatus: csvList(z.nativeEnum(JobBoardStatus)).optional(),
  noticeStatus: csvList(z.nativeEnum(EmployerNoticeStatus)).optional(),
  routeId: z.string().uuid().optional(),
  sourceId: z.string().uuid().optional(),
  companyId: z.string().uuid().optional(),
  boardId: z.string().uuid().optional(),
  consent: z.enum(['yes', 'no']).optional(),
  q: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

function noticeBoardWhere(f: z.infer<typeof noticeFilterSchema>): Prisma.JobSourceBoardWhereInput {
  const and: Prisma.JobSourceBoardWhereInput[] = [];
  const where: Prisma.JobSourceBoardWhereInput = {
    status: { in: f.boardStatus?.length ? f.boardStatus : NOTICE_BOARD_STATUSES },
  };
  if (f.boardId) where.id = f.boardId;
  if (f.sourceId) where.sourceId = f.sourceId;
  if (f.routeId) where.source = { routeId: f.routeId };
  if (f.companyId) where.companyId = f.companyId;
  if (f.consent === 'yes') where.consentAt = { not: null };
  if (f.consent === 'no') where.consentAt = null;
  if (f.noticeStatus?.length) and.push({ notices: { some: { status: { in: f.noticeStatus } } } });
  if (f.q) {
    and.push({
      OR: [
        { boardKey: { contains: f.q, mode: 'insensitive' } },
        { displayName: { contains: f.q, mode: 'insensitive' } },
        { primaryDomain: { contains: f.q.toLowerCase() } },
        { noticeContact: { contains: f.q.toLowerCase() } },
      ],
    });
  }
  if (and.length) where.AND = and;
  return where;
}

/** The latest bounce event of a notice: why it bounced. */
const WHY_IT_BOUNCED = {
  where: { type: EmployerNoticeEventType.BOUNCED },
  orderBy: { createdAt: 'desc' },
  take: 1,
  select: { reason: true },
} satisfies Prisma.EmployerNotice$eventsArgs;

export async function listNotices(f: z.infer<typeof noticeFilterSchema>) {
  const p = pageArgs(f);
  const where = noticeBoardWhere(f);
  const [boards, total, byBoardStatus, byNoticeStatus] = await Promise.all([
    prisma.jobSourceBoard.findMany({
      where,
      omit: { credentialsEnc: true },
      orderBy: listOrderBy<Prisma.JobSourceBoardOrderByWithRelationInput>(
        tableSort(f),
        {
          board: (o) => [{ displayName: { sort: o, nulls: 'last' } }, { boardKey: o }],
          status: (o) => ({ status: o }),
          noticeSentAt: (o) => ({ noticeSentAt: { sort: o, nulls: 'last' } }),
          recipient: (o) => ({ noticeContact: { sort: o, nulls: 'last' } }),
          noticePeriodEndsAt: (o) => ({ noticePeriodEndsAt: { sort: o, nulls: 'last' } }),
          updatedAt: (o) => ({ updatedAt: o }),
        },
        [{ noticePeriodEndsAt: { sort: 'asc', nulls: 'last' } }, { updatedAt: 'desc' }],
        (o) => ({ id: o })
      ),
      skip: p.skip,
      take: p.take,
      include: {
        source: { select: { id: true, key: true, displayName: true, routeId: true } },
        company: { select: { id: true, companyName: true, slug: true } },
        notices: {
          where: { status: { not: EmployerNoticeStatus.SUPERSEDED } },
          orderBy: { createdAt: 'desc' },
          take: 1,
          include: { events: WHY_IT_BOUNCED },
        },
      },
    }),
    prisma.jobSourceBoard.count({ where }),
    prisma.jobSourceBoard.groupBy({
      by: ['status'],
      where: { status: { in: NOTICE_BOARD_STATUSES } },
      _count: { _all: true },
    }),
    prisma.employerNotice.groupBy({
      by: ['status'],
      where: { status: { not: EmployerNoticeStatus.SUPERSEDED } },
      _count: { _all: true },
    }),
  ]);
  return {
    ...paged(
      boards.map(({ notices, ...b }) => {
        const [latest] = notices;
        if (!latest) return { ...b, notice: null };
        const { events, ...notice } = latest;
        return { ...b, notice: { ...notice, bounceReason: events[0]?.reason ?? null } };
      }),
      total,
      p
    ),
    boardStatusCounts: countsBy(byBoardStatus, 'status'),
    noticeStatusCounts: countsBy(byNoticeStatus, 'status'),
  };
}

/** A board's notices and its full event log. */
export async function noticeHistory(boardId: string) {
  const board = await prisma.jobSourceBoard.findUnique({
    where: { id: boardId },
    omit: { credentialsEnc: true },
    include: {
      source: { select: { id: true, key: true, displayName: true } },
      company: { select: { id: true, companyName: true, slug: true } },
      notices: { orderBy: { createdAt: 'desc' } },
      noticeEvents: { orderBy: { createdAt: 'desc' }, take: 200 },
    },
  });
  if (!board) throw new AppError('Board not found', 404);
  return board;
}

/** The email exactly as it was sent: the version the notice recorded. */
export async function previewSentNotice(noticeId: string) {
  const notice = await prisma.employerNotice.findUnique({ where: { id: noticeId } });
  if (!notice) throw new AppError('Notice not found', 404);
  if (notice.templateId && notice.templateVersion) {
    const version = await prisma.emailTemplateVersion.findUnique({
      where: {
        templateId_version: { templateId: notice.templateId, version: notice.templateVersion },
      },
    });
    if (version) {
      const { rendered } = await renderNotice(noticeId, {
        subject: version.subject,
        htmlBody: version.htmlBody,
        textBody: version.textBody,
      });
      return { rendered, version: version.version, sent: true };
    }
  }
  const { rendered, version } = await renderNotice(noticeId);
  return { rendered, version, sent: false };
}

/** The notice rendered for any board with the template's current version (before anything is sent). */
export async function previewForBoard(boardId: string) {
  const board = await prisma.jobSourceBoard.findUnique({
    where: { id: boardId },
    include: { source: { select: { displayName: true, kind: true } } },
  });
  if (!board) throw new AppError('Board not found', 404);
  const state = await noticeTemplateState();
  if (!state.templateId) throw new AppError('The notice template is missing', 409);
  const template = await prisma.emailTemplate.findUnique({ where: { id: state.templateId } });
  if (!template) throw new AppError('The notice template is missing', 409);
  const vars = await noticeVars(board, 'preview');
  const { previewTemplate } = await import('../../services/email-template.service');
  const rendered = await previewTemplate(
    { subject: template.subject, htmlBody: template.htmlBody, textBody: template.textBody },
    vars,
    { category: 'TRANSACTIONAL' }
  );
  return { rendered, version: template.version, approved: state.approvedIsCurrent };
}

export const resendSchema = z.object({
  contact: z.string().trim().toLowerCase().email().max(200).nullable().optional(),
});

export async function resendNotice(
  boardId: string,
  contact: string | null | undefined,
  actorId: string
) {
  const board = await prisma.jobSourceBoard.findUnique({ where: { id: boardId } });
  if (!board) throw new AppError('Board not found', 404);
  if (board.status === JobBoardStatus.OPTED_OUT) {
    throw new AppError('This board opted out: no notice is sent again', 409);
  }
  return { noticeId: await changeContactAndResend(boardId, contact ?? null, actorId) };
}

export const manualDecisionSchema = z.object({
  decision: z.enum(['opt-out', 'opt-in']),
  reason: z.string().trim().min(3).max(2000),
  /** e.g. a forwarded email, or the R2 URL of an attachment */
  evidence: z
    .object({
      forwardedEmail: z.string().max(20_000).optional(),
      attachmentUrl: z.string().url().max(1000).optional(),
      reference: z.string().max(500).optional(),
    })
    .optional(),
});

/** A manual opt-out or opt-in, with the reason and evidence. */
export async function recordManualDecision(
  boardId: string,
  input: z.infer<typeof manualDecisionSchema>,
  actorId: string
) {
  const latest = await prisma.employerNotice.findFirst({
    where: { boardId, status: { not: EmployerNoticeStatus.SUPERSEDED } },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
  const args = {
    boardId,
    channel: 'CONSOLE' as const,
    actorId,
    reason: input.reason,
    evidence: input.evidence ?? null,
    noticeId: latest?.id ?? null,
  };
  if (input.decision === 'opt-out') await optOutBoard(args);
  else await consentBoard(args);
  return { ok: true };
}

export const periodSchema = z.object({
  days: z
    .number()
    .int()
    .min(-30)
    .max(90)
    .refine((d) => d !== 0, 'Give a number of days'),
  reason: z.string().trim().max(500).optional(),
});

export async function changePeriod(
  boardId: string,
  input: z.infer<typeof periodSchema>,
  actorId: string
) {
  return {
    noticePeriodEndsAt: await changeNoticePeriod(boardId, input.days, actorId, input.reason),
  };
}

export const bulkResendSchema = z.object({ boardIds: z.array(z.string().uuid()).min(1).max(500) });

export async function bulkResend(boardIds: string[], actorId: string) {
  let succeeded = 0;
  const failures: Array<{ boardId: string; error: string }> = [];
  for (const boardId of boardIds) {
    try {
      await resendNotice(boardId, null, actorId);
      succeeded++;
    } catch (err) {
      failures.push({ boardId, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return { succeeded, failed: failures.length, failures: failures.slice(0, 50) };
}

const EXPORT_COLUMNS = [
  'board',
  'boardName',
  'source',
  'company',
  'boardStatus',
  'noticeStatus',
  'recipient',
  'recipientSource',
  'templateVersion',
  'sentAt',
  'deliveredAt',
  'bouncedAt',
  'bounceReason',
  'noticePeriodEndsAt',
  'optedOutAt',
  'consentedAt',
];

export async function exportNotices(f: z.infer<typeof noticeFilterSchema>, format: 'csv' | 'xlsx') {
  const boards = await prisma.jobSourceBoard.findMany({
    where: noticeBoardWhere(f),
    orderBy: { updatedAt: 'desc' },
    take: 20_000,
    include: {
      source: { select: { key: true } },
      company: { select: { companyName: true } },
      notices: {
        where: { status: { not: EmployerNoticeStatus.SUPERSEDED } },
        orderBy: { createdAt: 'desc' },
        take: 1,
        include: { events: WHY_IT_BOUNCED },
      },
    },
  });
  const iso = (d: Date | null | undefined) => (d ? d.toISOString() : '');
  const rows = boards.map((b) => {
    const n = b.notices[0];
    return {
      board: b.boardKey,
      boardName: b.displayName ?? '',
      source: b.source.key,
      company: b.company?.companyName ?? '',
      boardStatus: b.status,
      noticeStatus: n?.status ?? '',
      recipient: n?.recipient ?? b.noticeContact ?? '',
      recipientSource: n?.recipientSource ?? '',
      templateVersion: n?.templateVersion ?? '',
      sentAt: iso(n?.sentAt),
      deliveredAt: iso(n?.deliveredAt),
      bouncedAt: iso(n?.bouncedAt),
      bounceReason: n?.events[0]?.reason ?? '',
      noticePeriodEndsAt: iso(b.noticePeriodEndsAt),
      optedOutAt: iso(b.optedOutAt),
      consentedAt: iso(b.consentAt),
    };
  });
  return tableFile(EXPORT_COLUMNS, rows, format, 'Employer notices');
}

// ── Opt-out, consent and takedown requests (24-hour SLA) ───────────────

export const requestFilterSchema = z.object({
  status: csvList(z.nativeEnum(OptOutRequestStatus)).optional(),
  kind: z.enum(['OPT_OUT', 'CONSENT', 'TAKEDOWN']).optional(),
  channel: z.string().trim().max(40).optional(),
  overdue: z.enum(['yes']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export async function listRequests(f: z.infer<typeof requestFilterSchema>) {
  const p = pageArgs(f);
  const where: Prisma.EmployerOptOutRequestWhereInput = {
    status: { in: f.status?.length ? f.status : [OptOutRequestStatus.OPEN] },
    ...(f.kind ? { kind: f.kind } : {}),
    ...(f.channel ? { channel: f.channel } : {}),
    ...(f.overdue ? { dueAt: { lt: new Date() } } : {}),
  };
  const [items, total, byStatus] = await Promise.all([
    prisma.employerOptOutRequest.findMany({
      where,
      orderBy: listOrderBy<Prisma.EmployerOptOutRequestOrderByWithRelationInput>(
        tableSort(f),
        {
          from: (o) => ({ requesterEmail: o }),
          kind: (o) => ({ kind: o }),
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
    }),
    prisma.employerOptOutRequest.count({ where }),
    prisma.employerOptOutRequest.groupBy({ by: ['status'], _count: { _all: true } }),
  ]);
  // The boards each request most likely means: the domain's, else the board it names.
  const domains = [...new Set(items.map((i) => i.domain).filter((d): d is string => Boolean(d)))];
  const boards = domains.length
    ? await prisma.jobSourceBoard.findMany({
        where: { primaryDomain: { in: domains } },
        select: {
          id: true,
          boardKey: true,
          displayName: true,
          primaryDomain: true,
          status: true,
          source: { select: { key: true } },
        },
      })
    : [];
  // The unclaimed companies each request most likely means: listed ones it
  // names, on its domain, or with the name it gives (employers without a board).
  const nameKey = (name: string | null) => (name ? normaliseCompanyName(name) : '');
  const names = [...new Set(items.map((i) => nameKey(i.companyName)).filter(Boolean))];
  const named = [...new Set(items.map((i) => i.companyId).filter((c): c is string => Boolean(c)))];
  const companyMatch: Prisma.CompanyProfileWhereInput[] = [];
  if (named.length) companyMatch.push({ id: { in: named } });
  if (domains.length) {
    companyMatch.push({ primaryDomain: { in: domains } });
    companyMatch.push({ aliases: { some: { kind: 'DOMAIN', value: { in: domains } } } });
  }
  if (names.length) {
    companyMatch.push({ aliases: { some: { kind: 'NAME', value: { in: names } } } });
  }
  const companies = companyMatch.length
    ? await prisma.companyProfile.findMany({
        where: {
          origin: CompanyOrigin.EXTERNAL,
          claimStatus: CompanyClaimStatus.UNCLAIMED,
          userId: null,
          publicSearchable: true,
          OR: companyMatch,
        },
        select: {
          id: true,
          companyName: true,
          slug: true,
          primaryDomain: true,
          aliases: {
            where: { kind: { in: ['DOMAIN', 'NAME'] } },
            select: { kind: true, value: true },
          },
          _count: { select: { jobs: { where: { status: 'OPEN' } } } },
        },
        take: 500,
      })
    : [];
  const now = Date.now();
  return {
    ...paged(
      items.map((i) => ({
        ...i,
        overdue: i.status === OptOutRequestStatus.OPEN && i.dueAt.getTime() < now,
        msLeft: i.dueAt.getTime() - now,
        matchingBoards: boards.filter(
          (b) => (i.domain && b.primaryDomain === i.domain) || b.id === i.boardId
        ),
        matchingCompanies: companies
          .filter(
            (c) =>
              c.id === i.companyId ||
              (i.domain &&
                (c.primaryDomain === i.domain ||
                  c.aliases.some((a) => a.kind === 'DOMAIN' && a.value === i.domain))) ||
              (nameKey(i.companyName) &&
                c.aliases.some((a) => a.kind === 'NAME' && a.value === nameKey(i.companyName)))
          )
          .map((c) => ({
            id: c.id,
            companyName: c.companyName,
            slug: c.slug,
            primaryDomain: c.primaryDomain,
            openJobs: c._count.jobs,
          })),
      })),
      total,
      p
    ),
    statusCounts: countsBy(byStatus, 'status'),
  };
}

export const requestDecisionSchema = z.object({
  decision: z.enum(['ACTIONED', 'DISMISSED']),
  boardIds: z.array(z.string().uuid()).max(200).optional(),
  /** Unclaimed companies to remove (purged, page hidden, blocked) */
  companyIds: z.array(z.string().uuid()).max(200).optional(),
  /** An opt-out: block the request's domain across every source too */
  blockDomain: z.boolean().optional(),
  resolution: z.string().trim().min(3).max(2000),
});

export async function decideRequest(
  id: string,
  input: z.infer<typeof requestDecisionSchema>,
  actorId: string
) {
  await decideOptOutRequest({
    id,
    decision: input.decision,
    boardIds: input.boardIds,
    companyIds: input.companyIds,
    blockDomain: input.blockDomain,
    resolution: input.resolution,
    actorId,
  });
  return { ok: true };
}

// ── The notice template ────────────────────────────────────────────────

export async function templateState() {
  const state = await noticeTemplateState();
  const template = state.templateId
    ? await prisma.emailTemplate.findUnique({
        where: { id: state.templateId },
        select: {
          id: true,
          name: true,
          subject: true,
          htmlBody: true,
          textBody: true,
          version: true,
          status: true,
          updatedAt: true,
        },
      })
    : null;
  const versions = state.templateId
    ? await prisma.emailTemplateVersion.findMany({
        where: { templateId: state.templateId },
        orderBy: { version: 'desc' },
        select: { version: true, subject: true, createdAt: true, createdBy: true },
        take: 50,
      })
    : [];
  return { ...state, template, versions, variables: NOTICE_VARIABLES };
}

export const approveTemplateSchema = z.object({
  counselRef: z.string().trim().max(500).nullable().optional(),
});

export async function approveTemplate(actorId: string, counselRef: string | null) {
  return approveNoticeTemplate(actorId, counselRef);
}
